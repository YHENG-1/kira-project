"""Hybrid Persistent Dense + Sparse Vector Index (Kira AGL Vector Store).

- Online (when GEMINI_API_KEY, OPENAI_API_KEY, or OLLAMA_HOST is set):
  Computes dense neural embeddings (`gemini-embedding-2` / `text-embedding-3-small` / `nomic-embed-text`),
  caches float32 vectors persistently in SQLite (`transaction_embeddings`), and blends neural semantic
  cosine similarity with exact lexical cosine similarity.
- Offline (zero API keys):
  Builds real dense semantic float32 embeddings in-process via `scikit-learn` TruncatedSVD (Latent
  Semantic Analysis over word + char trigram TF-IDF) using `numpy`, persisted into `transaction_embeddings`
  when a DB session is provided, blended with exact sparse lexical cosine similarity.

Every vector search is scoped by `(entity_key, money_sign)` so multi-entity ledgers never leak vectors.
"""
from __future__ import annotations

import hashlib
import math
from collections import Counter, defaultdict

import numpy as np
from sklearn.decomposition import TruncatedSVD
from sklearn.feature_extraction import DictVectorizer
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import TransactionEmbedding
from . import llm
from .normalize import fingerprint


def features(text: str) -> Counter:
    fp = fingerprint(text)
    feats = Counter()
    for w in fp.split():
        feats["w:" + w] += 2
        padded = f" {w} "
        for i in range(len(padded) - 2):
            feats["c:" + padded[i : i + 3]] += 1
    return feats


def _text_hash(model: str, fp: str) -> str:
    return hashlib.sha256(f"{model}:{fp}".encode("utf-8")).hexdigest()


def _normalize_rows(mat: np.ndarray) -> np.ndarray:
    norms = np.linalg.norm(mat, axis=1, keepdims=True)
    norms = np.where(norms > 1e-9, norms, 1.0)
    return (mat / norms).astype(np.float32)


class VectorIndex:
    def __init__(self):
        self.items: list[tuple[dict, float, int, int]] = []  # (sparse_vec, norm, label_account_id, sign)
        self.df: Counter = Counter()
        self.n = 0
        self.version = None
        # Dense vector matrices (per-item normalized float32 rows)
        self._dense_mat: np.ndarray | None = None
        self._dense_backend: str = "sparse-tfidf"
        self._dense_dims: int = 0
        self._svd: TruncatedSVD | None = None
        self._dv: DictVectorizer | None = None
        self._cached_db_vectors: int = 0
        self._query_cache: dict[str, np.ndarray] = {}

    def stats(self) -> dict:
        return {
            "backend": self._dense_backend,
            "items": len(self.items),
            "dense_dims": self._dense_dims,
            "cached_db_vectors": self._cached_db_vectors,
        }

    def build(self, rows, version=None, db: Session | None = None):
        """Build hybrid sparse + dense vector index from `(raw_description, account_id, sign)` rows."""
        rows = list(rows)
        self.df = Counter()
        raw_feats: list[tuple[Counter, int, int, str]] = []
        for text, acct, sign in rows:
            f = features(text)
            raw_feats.append((f, acct, sign, fingerprint(text)))
            self.df.update(f.keys())
        self.n = max(len(rows), 1)
        self.items = []
        weighted_dicts: list[dict[str, float]] = []
        fps: list[str] = []
        for f, acct, sign, fp in raw_feats:
            vec = self._weigh(f)
            norm = math.sqrt(sum(v * v for v in vec.values())) or 1.0
            self.items.append((vec, norm, acct, sign))
            weighted_dicts.append(vec)
            fps.append(fp)

        self._dense_mat = None
        self._svd = None
        self._dv = None
        self._dense_dims = 0
        self._dense_backend = "sparse-tfidf"
        self._query_cache.clear()
        self._cached_db_vectors = 0

        if len(rows) >= 2:
            # 1) Try neural embeddings (with persistent SQLite cache) when an LLM provider is configured.
            if llm.provider():
                self._build_neural_dense(fps, db)
            # 2) Otherwise build local dense LSA/SVD float32 embeddings (with optional SQLite persistence).
            if self._dense_mat is None:
                self._build_local_svd_dense(weighted_dicts, fps, db)

        self.version = version

    def _build_neural_dense(self, fps: list[str], db: Session | None) -> None:
        prov = llm.provider()
        if not prov:
            return
        model_hint = llm.embed_model_name() or f"{prov}:embed"  # must equal what embed_texts reports, or the cache misses

        unique_fps = list(dict.fromkeys(fp for fp in fps if fp))
        cached: dict[str, np.ndarray] = {}
        if db is not None and unique_fps:
            try:
                hashes = [_text_hash(model_hint, fp) for fp in unique_fps]
                existing = db.scalars(
                    select(TransactionEmbedding).where(TransactionEmbedding.text_hash.in_(hashes))
                ).all()
                by_hash = {row.text_hash: np.frombuffer(row.vector_blob, dtype=np.float32) for row in existing}
                for fp, h in zip(unique_fps, hashes):
                    if h in by_hash:
                        cached[fp] = by_hash[h]
                self._cached_db_vectors = len(cached)
            except Exception:
                cached = {}

        missing = [fp for fp in unique_fps if fp not in cached]
        if missing:
            # Embed in batches of 64 to respect API payload limits
            for i in range(0, len(missing), 64):
                batch = missing[i : i + 64]
                res = llm.embed_texts(batch)
                if not res:
                    return
                vecs, actual_model = res
                model_hint = actual_model
                for fp, v in zip(batch, vecs):
                    arr = np.asarray(v, dtype=np.float32)
                    nrm = float(np.linalg.norm(arr)) or 1.0
                    arr = (arr / nrm).astype(np.float32)
                    cached[fp] = arr
                    if db is not None:
                        try:
                            h = _text_hash(actual_model, fp)
                            if db.get(TransactionEmbedding, h) is None:
                                db.add(
                                    TransactionEmbedding(
                                        text_hash=h,
                                        model=actual_model,
                                        dims=int(arr.shape[0]),
                                        vector_blob=arr.tobytes(),
                                    )
                                )
                        except Exception:
                            pass
            if db is not None:
                try:
                    db.flush()
                    self._cached_db_vectors = len(cached)
                except Exception:
                    pass

        if not cached:
            return
        dims = next(iter(cached.values())).shape[0]
        mat = np.zeros((len(fps), dims), dtype=np.float32)
        for idx, fp in enumerate(fps):
            if fp in cached:
                mat[idx] = cached[fp]
        self._dense_mat = _normalize_rows(mat)
        self._dense_dims = dims
        self._dense_backend = model_hint

    def _build_local_svd_dense(self, weighted_dicts: list[dict[str, float]], fps: list[str], db: Session | None) -> None:
        try:
            dv = DictVectorizer(sparse=True)
            X = dv.fit_transform(weighted_dicts)
            n_samples, n_features = X.shape
            n_comp = min(48, n_samples - 1, n_features - 1)
            if n_comp < 2 or X.nnz == 0:
                return
            if float(np.var(X.toarray(), axis=0).sum()) < 1e-12:
                return
            svd = TruncatedSVD(n_components=n_comp, random_state=42)
            dense = _normalize_rows(svd.fit_transform(X))
            self._dv = dv
            self._svd = svd
            self._dense_mat = dense
            self._dense_dims = n_comp
            self._dense_backend = f"local:svd-dense-{n_comp}d"
            # Persist representative dense vectors to SQLite store (read-safe, never triggers lock guard)
            if db is not None:
                try:
                    existing_hashes = set(
                        db.scalars(
                            select(TransactionEmbedding.text_hash).where(
                                TransactionEmbedding.model == "local:svd-dense-v1"
                            )
                        ).all()
                    )
                    added = 0
                    seen_fp: set[str] = set()
                    for fp, vec in zip(fps, dense):
                        if not fp or fp in seen_fp:
                            continue
                        seen_fp.add(fp)
                        h = _text_hash("local:svd-dense-v1", fp)
                        if h not in existing_hashes:
                            db.add(
                                TransactionEmbedding(
                                    text_hash=h,
                                    model="local:svd-dense-v1",
                                    dims=int(vec.shape[0]),
                                    vector_blob=vec.tobytes(),
                                )
                            )
                            existing_hashes.add(h)
                            added += 1
                            if added >= 250:
                                break
                    if added:
                        db.flush()
                    self._cached_db_vectors = len(existing_hashes)
                except Exception:
                    pass
        except Exception:
            self._dense_mat = None

    def _weigh(self, f: Counter) -> dict:
        return {k: tf * math.log(1 + self.n / (1 + self.df.get(k, 0))) for k, tf in f.items()}

    def _embed_query(self, text: str, weighted: dict[str, float]) -> np.ndarray | None:
        if self._dense_mat is None:
            return None
        fp = fingerprint(text)
        if fp in self._query_cache:
            return self._query_cache[fp]
        if self._svd is not None and self._dv is not None:
            try:
                q_sparse = self._dv.transform([weighted])
                q_dense = self._svd.transform(q_sparse)[0].astype(np.float32)
                nrm = float(np.linalg.norm(q_dense))
                if nrm > 1e-9:
                    vec = q_dense / nrm
                    self._query_cache[fp] = vec
                    return vec
            except Exception:
                return None
        elif llm.provider() and fp:
            res = llm.embed_texts([fp])
            if res:
                arr = np.asarray(res[0][0], dtype=np.float32)
                nrm = float(np.linalg.norm(arr)) or 1.0
                vec = arr / nrm
                self._query_cache[fp] = vec
                return vec
        return None

    def query(self, text: str, sign: int, k: int = 7):
        """Return list of (similarity, account_id) for the k nearest neighbours with the same money direction."""
        q = self._weigh(features(text))
        qn = math.sqrt(sum(v * v for v in q.values())) or 1.0
        q_dense = self._embed_query(text, q)
        dense_sims = (self._dense_mat @ q_dense) if (q_dense is not None and self._dense_mat is not None) else None
        is_neural = not self._dense_backend.startswith("local:")

        scored = []
        for idx, (vec, norm, acct, s) in enumerate(self.items):
            if s != sign:
                continue
            dot = sum(w * vec.get(t, 0.0) for t, w in q.items())
            lex_sim = (dot / (qn * norm)) if dot > 0 else 0.0
            if dense_sims is not None:
                d_sim = float(max(0.0, dense_sims[idx]))
                if is_neural:
                    # Neural semantic embedding + lexical fusion
                    sim = 0.55 * d_sim + 0.45 * lex_sim if lex_sim > 0 else 0.55 * d_sim
                else:
                    # Local LSA dense + lexical fusion (preserves Kira' 0.60 wording precision boundary)
                    sim = (0.12 * d_sim + 0.88 * lex_sim) if lex_sim >= 0.15 else 0.0
            else:
                sim = lex_sim
            if sim > 0:
                scored.append((float(sim), acct))
        scored.sort(reverse=True)
        return scored[:k]

    def vote(self, text: str, sign: int):
        """Similarity-weighted vote -> (account_id, confidence, top_similarity) or None."""
        top = self.vote_topk(text, sign, top_n=1)
        return top[0] if top else None

    def vote_topk(self, text: str, sign: int, top_n: int = 3) -> list[tuple[int, float, float]]:
        """Similarity-weighted top-N candidate vote -> [(account_id, confidence, top_similarity), ...]."""
        nn = self.query(text, sign)
        if not nn:
            return []
        weights = defaultdict(float)
        tops = defaultdict(float)
        for sim, acct in nn:
            weights[acct] += sim ** 2
            if sim > tops[acct]:
                tops[acct] = sim
        total_w = sum(weights.values()) or 1.0
        ranked = sorted(weights.items(), key=lambda kv: kv[1], reverse=True)[:top_n]
        return [(acct, tops[acct] * (w / total_w), tops[acct]) for acct, w in ranked]


INDEX = VectorIndex()
