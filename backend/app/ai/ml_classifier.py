"""Supervised Multi-Feature ML Categorizer + Cross-Ledger Federated Signals (Kira AGL Stage 1).

Trains a real calibrated multinomial classifier (`scikit-learn` LogisticRegression over word n-grams,
character subwords, log-amount, money sign, round-dollar indicator, credit-card channel, and day-of-month)
combining:
  1. This legal entity's confirmed transaction history (full weight 1.0)
  2. Anonymized cross-ledger patterns from other legal entities in Kira (weight 0.35), mapped by
     Chart-of-Accounts `(type, subtype, detail)` so no private entity names leak across companies.
"""
from __future__ import annotations

import math
from collections import Counter
from datetime import date

import numpy as np
from scipy.sparse import csr_matrix, hstack
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..models import Account, Transaction
from .normalize import merchant_core as fingerprint  # place names stripped (see normalize.merchant_core)


def _numeric_features(amount_cents: int, is_card: bool, when: date | None) -> list[float]:
    amt = abs(amount_cents) / 100.0
    sign = 1.0 if amount_cents > 0 else -1.0
    log_amt = math.log1p(amt) / 12.0
    is_round_100 = 1.0 if (amt >= 100 and abs(amt % 100) < 0.01) else 0.0
    is_small = 1.0 if amt < 50.0 else 0.0
    is_large = 1.0 if amt >= 2500.0 else 0.0
    dom = (when.day / 31.0) if when else 0.5
    card_f = 1.0 if is_card else 0.0
    return [sign, log_amt, is_round_100, is_small, is_large, dom, card_f]


def _cross_ledger_samples(db: Session, current_accounts: dict[int, Account]) -> list[tuple[str, int, int, bool, date | None, float]]:
    """Collect anonymized `(fingerprint, amount_cents, local_acct_id, is_card, date, weight)` from sibling legal entities."""
    try:
        from .. import db as books
        from .. import platform
    except Exception:
        return []

    # Map `(type, subtype, detail)` and `(type, subtype)` onto this entity's active Chart of Accounts
    by_detail: dict[tuple[str, str, str], int] = {}
    by_subtype: dict[tuple[str, str], int] = {}
    for a in current_accounts.values():
        if a.active is False or a.subtype in ("bank", "credit_card", "suspense"):
            continue
        if a.detail:
            by_detail.setdefault((a.type, a.subtype, a.detail), a.id)
        by_subtype.setdefault((a.type, a.subtype), a.id)

    current_url = str(db.bind.url) if db.bind is not None else ""
    out: list[tuple[str, int, int, bool, date | None, float]] = []
    try:
        with platform.PlatformSessionLocal() as pdb:
            entities = pdb.scalars(
                select(platform.LegalEntity).where(platform.LegalEntity.archived_at.is_(None))
            ).all()
    except Exception:
        return []

    for le in entities:
        if not le.db_url or le.db_url == current_url:
            continue
        try:
            with books.session_for(le.slug) as other_db:
                other_accts = {a.id: a for a in other_db.scalars(select(Account)).all()}
                rows = other_db.execute(
                    select(
                        Transaction.raw_description,
                        Transaction.amount_cents,
                        Transaction.category_account_id,
                        Transaction.source_account_id,
                        Transaction.date,
                    )
                    .where(Transaction.status == "confirmed", Transaction.category_account_id.is_not(None))
                    .limit(400)
                ).all()
                for raw, amt, cat_id, src_id, when in rows:
                    oa = other_accts.get(cat_id)
                    if not oa:
                        continue
                    mapped = by_detail.get((oa.type, oa.subtype, oa.detail or "")) or by_subtype.get((oa.type, oa.subtype))
                    if not mapped:
                        continue
                    fp = fingerprint(raw)
                    if not fp:
                        continue
                    src = other_accts.get(src_id)
                    out.append((fp, int(amt), mapped, bool(src and src.subtype == "credit_card"), when, 0.35))
        except Exception:
            continue
    return out


class TransactionMLClassifier:
    """Calibrated multi-feature transaction classifier cached per `(entity_url, ledger_version)`."""

    def __init__(self):
        self.version = None
        self.word_vec: TfidfVectorizer | None = None
        self.char_vec: TfidfVectorizer | None = None
        self.clf: LogisticRegression | None = None
        self.class_counts: Counter = Counter()
        self.local_samples: int = 0
        self.cross_ledger_samples: int = 0
        self.ready: bool = False

    def stats(self) -> dict:
        return {
            "ready": self.ready,
            "model": "sklearn:LogisticRegression(word+char-tfidf+amount+channel)",
            "local_samples": self.local_samples,
            "cross_ledger_samples": self.cross_ledger_samples,
            "classes": len(self.class_counts),
        }

    def ensure_trained(self, db: Session) -> None:
        entity_key = str(db.bind.url) if db.bind is not None else "default"
        ver_row = db.execute(
            select(
                func.count(Transaction.id),
                func.max(Transaction.id),
                func.sum(Transaction.category_account_id),
            ).where(Transaction.status == "confirmed")
        ).one()
        version = (entity_key, tuple(ver_row))
        if self.version == version:
            return

        self.ready = False
        self.clf = None
        self.class_counts = Counter()
        self.local_samples = 0
        self.cross_ledger_samples = 0

        accts = {a.id: a for a in db.scalars(select(Account)).all()}
        rows = db.execute(
            select(
                Transaction.raw_description,
                Transaction.amount_cents,
                Transaction.category_account_id,
                Transaction.source_account_id,
                Transaction.date,
            ).where(Transaction.status == "confirmed", Transaction.category_account_id.is_not(None))
        ).all()

        texts: list[str] = []
        nums: list[list[float]] = []
        labels: list[int] = []
        weights: list[float] = []

        for raw, amt, cat_id, src_id, when in rows:
            fp = fingerprint(raw)
            if not fp:
                continue
            src = accts.get(src_id)
            texts.append(fp)
            nums.append(_numeric_features(int(amt), bool(src and src.subtype == "credit_card"), when))
            labels.append(int(cat_id))
            weights.append(1.0)
            self.class_counts[int(cat_id)] += 1
        self.local_samples = len(texts)

        # Augment with anonymized cross-ledger training examples
        cross = _cross_ledger_samples(db, accts)
        for fp, amt, mapped_id, is_card, when, w in cross:
            texts.append(fp)
            nums.append(_numeric_features(amt, is_card, when))
            labels.append(mapped_id)
            weights.append(w)
            self.class_counts[mapped_id] += 1
        self.cross_ledger_samples = len(cross)

        if len(texts) < 6 or len(set(labels)) < 2:
            self.version = version
            return

        try:
            word_vec = TfidfVectorizer(ngram_range=(1, 2), sublinear_tf=True, min_df=1, max_features=4000)
            char_vec = TfidfVectorizer(analyzer="char_wb", ngram_range=(3, 5), sublinear_tf=True, min_df=1, max_features=6000)
            Xw = word_vec.fit_transform(texts)
            Xc = char_vec.fit_transform(texts)
            Xn = csr_matrix(np.asarray(nums, dtype=np.float32))
            X = hstack([Xw, Xc, Xn], format="csr")
            clf = LogisticRegression(C=2.5, max_iter=300)
            clf.fit(X, np.asarray(labels), sample_weight=np.asarray(weights, dtype=np.float32))
            self.word_vec = word_vec
            self.char_vec = char_vec
            self.clf = clf
            self.ready = True
        except Exception:
            self.ready = False
        self.version = version

    def predict_topk(
        self,
        raw: str,
        amount_cents: int,
        *,
        is_card: bool = False,
        when: date | None = None,
        top_n: int = 3,
        min_class_samples: int = 2,
    ) -> list[tuple[int, float]]:
        """Return calibrated `[(account_id, probability), ...]` for well-supported classes."""
        if not self.ready or self.clf is None or self.word_vec is None or self.char_vec is None:
            return []
        fp = fingerprint(raw)
        if not fp:
            return []
        try:
            tokens = [t.lower() for t in fp.split() if len(t) >= 2]
            if not tokens:
                return []
            vocab = self.word_vec.vocabulary_
            known = sum(1 for t in tokens if t in vocab)
            # Require meaningful text grounding (>=40% known tokens) so unrecognized merchants
            # aren't forced into a dominant class solely by money sign/amount priors.
            if (known / len(tokens)) < 0.40:
                return []
            Xw = self.word_vec.transform([fp])
            if Xw.nnz == 0:
                return []
            Xc = self.char_vec.transform([fp])
            Xn = csr_matrix(np.asarray([_numeric_features(amount_cents, is_card, when)], dtype=np.float32))
            X = hstack([Xw, Xc, Xn], format="csr")
            probs = self.clf.predict_proba(X)[0]
            classes = self.clf.classes_
            ranked = sorted(
                ((int(c), float(p)) for c, p in zip(classes, probs) if self.class_counts.get(int(c), 0) >= min_class_samples),
                key=lambda kv: kv[1],
                reverse=True,
            )
            return ranked[:top_n]
        except Exception:
            return []


CLASSIFIER = TransactionMLClassifier()
