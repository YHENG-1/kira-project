// Kira' client logo step (Firm Settings → Clients → Edit → Upload Logo, captured 2026-11-19): the picked image is
// trimmed of its plain margins and fitted, with padding, onto a square of the chosen background; the "Logo Background"
// picker offers White, Black, the logo's own colours, Light Gray, Gray, Navy and a custom colour.

export interface LogoSource {
  image: HTMLImageElement;
  /** The part of the image that isn't plain margin. */
  box: { x: number; y: number; w: number; h: number };
  /** The logo's main colours (#RRGGBB), most used first. */
  palette: string[];
}

export const LOGO_SIZE = 256;
/** Padded fit: the logo fills the square less this share of padding on every side (75px preview → ~5.6px). */
const PADDING = 0.075;

const hex = (r: number, g: number, b: number) => `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("").toUpperCase()}`;

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith("image/")) return reject(new Error("Choose an image file (PNG, JPG or SVG)."));
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("We couldn’t read that image."));
    img.src = url;
  });
}

/** Read the picked file: where its content is, and its main colours. */
export async function readLogoSource(file: File): Promise<LogoSource> {
  const image = await loadImage(file);
  const w = image.naturalWidth || 256;
  const h = image.naturalHeight || 256;
  const scale = Math.min(1, 400 / Math.max(w, h));
  const cw = Math.max(1, Math.round(w * scale));
  const ch = Math.max(1, Math.round(h * scale));
  const canvas = document.createElement("canvas");
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(image, 0, 0, cw, ch);
  const data = ctx.getImageData(0, 0, cw, ch).data;
  const at = (x: number, y: number) => (y * cw + x) * 4;
  // The margin colour is the top-left corner's (or transparency).
  const c0 = at(0, 0);
  const bg = [data[c0], data[c0 + 1], data[c0 + 2], data[c0 + 3]];
  const plain = (i: number) =>
    data[i + 3] < 16 || (bg[3] > 16 && Math.abs(data[i] - bg[0]) + Math.abs(data[i + 1] - bg[1]) + Math.abs(data[i + 2] - bg[2]) < 24);
  let x0 = cw, y0 = ch, x1 = -1, y1 = -1;
  const counts = new Map<string, { n: number; r: number; g: number; b: number }>();
  for (let y = 0; y < ch; y++) {
    for (let x = 0; x < cw; x++) {
      const i = at(x, y);
      if (plain(i)) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      const r = data[i], g = data[i + 1], b = data[i + 2];
      // Near-white / near-black aren't "logo colours" (Kira offers White and Black anyway).
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      if (lum > 240 || lum < 15) continue;
      const key = `${r >> 4},${g >> 4},${b >> 4}`;
      const c = counts.get(key);
      if (c) {
        c.n++;
        c.r += r;
        c.g += g;
        c.b += b;
      } else counts.set(key, { n: 1, r, g, b });
    }
  }
  const box = x1 < 0 ? { x: 0, y: 0, w, h } : { x: x0 / scale, y: y0 / scale, w: (x1 - x0 + 1) / scale, h: (y1 - y0 + 1) / scale };
  const ranked = [...counts.values()].sort((a, b) => b.n - a.n);
  const palette: string[] = [];
  for (const c of ranked) {
    const r = Math.round(c.r / c.n), g = Math.round(c.g / c.n), b = Math.round(c.b / c.n);
    const near = palette.some((p) => {
      const pr = parseInt(p.slice(1, 3), 16), pg = parseInt(p.slice(3, 5), 16), pb = parseInt(p.slice(5, 7), 16);
      return Math.abs(pr - r) + Math.abs(pg - g) + Math.abs(pb - b) < 60;
    });
    if (!near) palette.push(hex(r, g, b));
    if (palette.length === 2 || c.n < (ranked[0]?.n || 1) * 0.05) break;
  }
  return { image, box, palette };
}

/** Padded fit on a square of `background`, as a PNG data: URL. */
export function renderLogo(src: LogoSource, background: string, size = LOGO_SIZE): string {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, size, size);
  const room = size * (1 - 2 * PADDING);
  const s = Math.min(room / src.box.w, room / src.box.h);
  const dw = src.box.w * s, dh = src.box.h * s;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(src.image, src.box.x, src.box.y, src.box.w, src.box.h, (size - dw) / 2, (size - dh) / 2, dw, dh);
  return canvas.toDataURL("image/png");
}

/** Kira' Logo Background options, in its order. */
export const logoBackgrounds = (palette: string[]): { label: string; color: string }[] => [
  { label: "White", color: "#FFFFFF" },
  { label: "Black", color: "#000000" },
  ...palette.map((c) => ({ label: `Logo color ${c}`, color: c })),
  { label: "Light Gray", color: "#EAEDF2" },
  { label: "Gray", color: "#606060" },
  { label: "Navy", color: "#223358" },
];
