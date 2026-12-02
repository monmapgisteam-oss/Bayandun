// Газрын тохиромжийн шинжилгээ (DEM): хилийн хувилбаруудыг налуу, урсац (жалга), нам хотгор, налуугийн зүг,
// шороон зам ба одоогийн суурьшлаас зайгаар үнэлнэ. Цэвэр функц — DEM-ийг lib/dem.ts (Terrain3D) ачаална.
// ТААМАГЛАЛ: жин, босго нь концепт шатны санал (БНбД 30-01-04, Бөөрөлжүүт-ын urbanSuit-тай ойролцоо) — ШАЛГАХ.
import type { Dem } from "./dem";
import type { XY } from "./plan";

export const SUIT_FACTORS = [
  { key: "slope", label: "Налуу", weight: 30, note: "0.5–5% тохиромжтой, 8%-иас дээш муу, >15% хориглоно" },
  { key: "drain", label: "Урсац, жалгаас зай", weight: 25, note: "Жалга (≥20 га урсац): ≤15 м хориглоно, 60 м хүртэл буурна; жижиг хотгор (3–20 га): ≤15 м-т оноо 0.6" },
  { key: "tpi", label: "Нам хотгор биш", weight: 10, note: "Орчноосоо (100 м) ≥1 м нам бол ус тогтох эрсдэл" },
  { key: "aspect", label: "Налуугийн зүг", weight: 10, note: "Урагш харсан давуу; >3% хойш харсан налуу сул" },
  { key: "road", label: "Шороон замд ойр", weight: 15, note: "≤200 м сайн, ≥1,000 м муу" },
  { key: "settle", label: "Одоогийн суурьшилд ойр", weight: 10, note: "≤150 м сайн (шугам сүлжээ сунгах), ≥800 м муу" },
] as const;
export type SuitKey = (typeof SUIT_FACTORS)[number]["key"];
export const CHANNEL_HA = 3, GULLY_HA = 20, CHANNEL_BUFFER = 15, MAX_SLOPE = 15, ROAD_SETBACK = 35; // замын тэнхлэгээс (хэрэглэгчийн нооргууд шиг ≈35 м)

export type SuitCell = { x: number; y: number; z: number; slope: number; flowHa: number; tpi: number; aspect: number; dRoad: number; dSettle: number; dChan: number; dSwale: number;
  f: Record<SuitKey, number>; score: number; excluded: string | null };
export type VersionSuit = { n: number; cells: number; mean: number; classes: number[]; excludedPct: number; reasons: Record<string, number>;
  slopeMean: number; slopeMax: number; zMin: number; zMax: number; channelM: number; roadM: number; verdict: "Тохиромжтой" | "Дунд" | "Анхаарах" };
export type SuitGrid = { x0: number; y0: number; cell: number; nx: number; ny: number; score: Float32Array; bad: Uint8Array; dSettle: Float32Array; slope: Float32Array };
export type SiteSuit = { cells: SuitCell[]; cell: number; channels: { a: XY; b: XY; ha: number }[]; versions: VersionSuit[]; grid: SuitGrid };

// 5 анги: SUIT_CLASSES (lib/modmap.ts)-тэй ижил босго
export const CLASS_MIN = [0.8, 0.6, 0.4, 0.2, 0];
export const classIndex = (s: number) => CLASS_MIN.findIndex((m) => s >= m);

const lerp = (pts: [number, number][], v: number) => {
  if (v <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) if (v <= pts[i][0]) { const [x0, y0] = pts[i - 1], [x1, y1] = pts[i]; return y0 + (y1 - y0) * (v - x0) / (x1 - x0); }
  return pts[pts.length - 1][1];
};
const segDist = (p: XY, a: XY, b: XY) => { const ex = b[0] - a[0], ey = b[1] - a[1], l2 = ex * ex + ey * ey, t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * ex + (p[1] - a[1]) * ey) / l2)) : 0; return Math.hypot(a[0] + ex * t - p[0], a[1] + ey * t - p[1]); };
const lineDist = (p: XY, l: XY[]) => { let d = Infinity; for (let i = 1; i < l.length; i++) d = Math.min(d, segDist(p, l[i - 1], l[i])); return d; };
export const inRing = ([x, y]: XY, r: XY[]) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, yi] = r[i], [xj, yj] = r[j]; if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };

/**
 * focus = үнэлэх хүрээ (хувилбарууд + зай). Урсацыг DEM-ийн бүх хүрээгээр (дээд талын ус хураах талбай бүтэн) тооцож,
 * нүдний оноо ба сувгийг зөвхөн focus-д гаргана — жижиг цонхонд жалганы ус хураах талбай дутуу тоологдохоос сэргийлнэ.
 */
export function analyseSite(o: { dem: Dem; road: XY[]; parcels: XY[][]; versions: { n: number; ring: XY[] }[]; focus?: { x0: number; y0: number; x1: number; y1: number } }): SiteSuit {
  const { dem: d, road, parcels, versions } = o, N = d.nx * d.ny, c = d.cell;
  const fb = o.focus ?? { x0: -Infinity, y0: -Infinity, x1: Infinity, y1: Infinity };
  const inFocus = (p: XY, m = 0) => p[0] >= fb.x0 - m && p[0] <= fb.x1 + m && p[1] >= fb.y0 - m && p[1] <= fb.y1 + m;
  const at = (i: number, j: number) => d.z[Math.max(0, Math.min(d.ny - 1, j)) * d.nx + Math.max(0, Math.min(d.nx - 1, i))];
  // D8 урсац
  const to = new Int32Array(N).fill(-1), acc = new Float64Array(N);
  for (let k = 0; k < N; k++) {
    const i = k % d.nx, j = Math.floor(k / d.nx);
    let best = 0;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const a = i + di, b = j + dj;
      if (a < 0 || b < 0 || a >= d.nx || b >= d.ny) continue;
      const g = (d.z[k] - d.z[b * d.nx + a]) / (Math.hypot(di, dj) * c);
      if (g > best) { best = g; to[k] = b * d.nx + a; }
    }
  }
  for (const k of Array.from({ length: N }, (_, k) => k).sort((a, b) => d.z[b] - d.z[a])) { acc[k] += 1; if (to[k] >= 0) acc[to[k]] += acc[k]; }
  const xy = (k: number): XY => [d.x0 + (k % d.nx) * c, d.y0 + Math.floor(k / d.nx) * c];
  const ha = (k: number) => acc[k] * c * c / 1e4;
  const channels: SiteSuit["channels"] = [];
  // DEM-ийн хүрээний мөр/баганад урсац гарах газаргүй тул хиймэл суваг үүснэ — хасна (шинжилгээний хүрээ хилээс 300 м)
  const edge = (k: number) => { const i = k % d.nx, j = Math.floor(k / d.nx); return i < 2 || j < 2 || i >= d.nx - 2 || j >= d.ny - 2; };
  for (let k = 0; k < N; k++) if (ha(k) >= CHANNEL_HA && to[k] >= 0 && !edge(k) && !edge(to[k]) && inFocus(xy(k), 100)) channels.push({ a: xy(k), b: xy(to[k]), ha: ha(k) });
  const pVerts = parcels.flat();
  const grid: SuitGrid = { x0: d.x0, y0: d.y0, cell: c, nx: d.nx, ny: d.ny, score: new Float32Array(N).fill(NaN), bad: new Uint8Array(N), dSettle: new Float32Array(N).fill(NaN), slope: new Float32Array(N).fill(NaN) };
  const R = Math.max(1, Math.round(100 / c));
  const cells: SuitCell[] = [];
  for (let j = 1; j < d.ny - 1; j++) for (let i = 1; i < d.nx - 1; i++) {
    const k = j * d.nx + i, p = xy(k), z = d.z[k];
    if (!inFocus(p)) continue;
    const gx = (at(i + 1, j) - at(i - 1, j)) / (2 * c), gy = (at(i, j + 1) - at(i, j - 1)) / (2 * c);
    const slope = Math.hypot(gx, gy) * 100, aspect = (Math.atan2(-gx, -gy) * 180 / Math.PI + 360) % 360; // уруудах зүг, 0 = хойд
    let sum = 0, n = 0;
    for (let dj = -R; dj <= R; dj += 2) for (let di = -R; di <= R; di += 2) if (di * di + dj * dj <= R * R) { sum += at(i + di, j + dj); n++; }
    const tpi = z - sum / n;
    // dChan = жалга (≥GULLY_HA), dSwale = жижиг хотгор (CHANNEL_HA–GULLY_HA)
    let dChan = Infinity, dSwale = Infinity;
    for (const ch of channels) { const dd = segDist(p, ch.a, ch.b); if (ch.ha >= GULLY_HA) { if (dd < dChan) dChan = dd; } else if (dd < dSwale) dSwale = dd; }
    const dRoad = road.length > 1 ? lineDist(p, road) : Infinity;
    let dSettle = Infinity;
    for (const v of pVerts) { const dd = Math.hypot(v[0] - p[0], v[1] - p[1]); if (dd < dSettle) dSettle = dd; }
    const occupied = parcels.some((r) => inRing(p, r));
    const southness = Math.cos(((aspect - 180) * Math.PI) / 180); // 1 = урагш, −1 = хойш
    const f: Record<SuitKey, number> = {
      slope: lerp([[0, .75], [0.5, 1], [5, 1], [8, .7], [15, .2], [20, 0]], slope),
      drain: Math.min(lerp([[CHANNEL_BUFFER, 0], [60, 1]], dChan), lerp([[CHANNEL_BUFFER, .6], [30, 1]], dSwale)),
      tpi: lerp([[-2, 0], [-1, .4], [-0.3, 1]], tpi),
      aspect: slope < 3 ? 1 : lerp([[-1, .3], [0, .75], [1, 1]], southness),
      road: lerp([[200, 1], [1000, .2]], dRoad),
      settle: lerp([[150, 1], [800, .2]], dSettle),
    };
    const excluded = occupied ? "Одоо байгаа нэгж талбар" : dRoad < ROAD_SETBACK ? `Шороон замын зурвас (<${ROAD_SETBACK} м)` : slope > MAX_SLOPE ? `Налуу >${MAX_SLOPE}%` : dChan <= CHANNEL_BUFFER ? "Урсацын суваг, жалга" : null;
    const score = SUIT_FACTORS.reduce((s, q) => s + f[q.key] * q.weight, 0) / SUIT_FACTORS.reduce((s, q) => s + q.weight, 0);
    cells.push({ x: p[0], y: p[1], z, slope, flowHa: ha(k), tpi, aspect, dRoad, dSettle, dChan, dSwale, f, score, excluded });
    grid.score[k] = score; grid.bad[k] = excluded ? 1 : 0; grid.dSettle[k] = dSettle; grid.slope[k] = slope;
  }
  const versionsOut: VersionSuit[] = versions.map(({ n, ring }) => {
    const ins = cells.filter((q) => inRing([q.x, q.y], ring)), ok = ins.filter((q) => !q.excluded);
    const classes = [0, 0, 0, 0, 0];
    for (const q of ok) classes[classIndex(q.score)]++;
    const reasons: Record<string, number> = {};
    for (const q of ins) if (q.excluded) reasons[q.excluded] = (reasons[q.excluded] ?? 0) + 1;
    const channelM = channels.filter((ch) => ch.ha >= GULLY_HA && inRing([(ch.a[0] + ch.b[0]) / 2, (ch.a[1] + ch.b[1]) / 2], ring)).reduce((s, ch) => s + Math.hypot(ch.b[0] - ch.a[0], ch.b[1] - ch.a[1]), 0);
    const mean = ok.length ? ok.reduce((s, q) => s + q.score, 0) / ok.length : 0, excludedPct = ins.length ? (ins.length - ok.length) / ins.length * 100 : 0;
    const roadM = road.length > 1 ? Math.min(...ring.map((p) => lineDist(p, road))) : Infinity;
    const verdict = excludedPct > 10 || channelM > 50 || mean < 0.55 ? "Анхаарах" : mean >= 0.7 ? "Тохиромжтой" : "Дунд";
    return { n, cells: ins.length, mean, classes: classes.map((v) => ok.length ? v / ins.length * 100 : 0), excludedPct, reasons,
      slopeMean: ins.length ? ins.reduce((s, q) => s + q.slope, 0) / ins.length : 0, slopeMax: ins.length ? Math.max(...ins.map((q) => q.slope)) : 0,
      zMin: ins.length ? Math.min(...ins.map((q) => q.z)) : 0, zMax: ins.length ? Math.max(...ins.map((q) => q.z)) : 0, channelM, roadM, verdict };
  });
  return { cells, cell: c, channels, versions: versionsOut, grid };
}

export type SiteSuggestion = { ring: XY[]; angle: number; w: number; h: number; mean: number; slopeMean: number; slopeMax: number; settleM: number };
/**
 * Хамгийн тохиромжтой 8 га-ийн тэгш өнцөгт: өгсөн чиглэл, хэмжээгээр focus-ийн дотор 20 м алхамаар хайна.
 * Шаардлага: дотор нь хориглосон нүдгүй (жалга, налуу >15%, нэгж талбар), одоо байгаа нэгж талбараас ≥gap м.
 * Зорилго: нүдний дундаж оноо (налуу, урсац, зам, суурьшил г.м. бүгд багтсан). Давхцалгүй шилдэг `top`-ыг буцаана.
 */
export function suggestSites(res: SiteSuit, o: { angles: number[]; dims: [number, number][]; step?: number; gap?: number; top?: number }): SiteSuggestion[] {
  const g = res.grid, step = o.step ?? 20, gap = o.gap ?? 10, xsC = res.cells.map((q) => q.x), ysC = res.cells.map((q) => q.y);
  const fx0 = Math.min(...xsC), fx1 = Math.max(...xsC), fy0 = Math.min(...ysC), fy1 = Math.max(...ysC);
  const idx = (x: number, y: number) => { const i = Math.round((x - g.x0) / g.cell), j = Math.round((y - g.y0) / g.cell); return i < 0 || j < 0 || i >= g.nx || j >= g.ny ? -1 : j * g.nx + i; };
  const all: SiteSuggestion[] = [];
  for (const angle of o.angles) {
    const th = angle * Math.PI / 180, U: XY = [Math.cos(th), Math.sin(th)], V: XY = [-Math.sin(th), Math.cos(th)];
    for (const [w, h] of o.dims) {
      const a = w / 2, b = h / 2, rad = Math.hypot(a, b);
      // тэгш өнцөгтийн дотор 20 м тутам цэг (захаас 5 м)
      const samples: XY[] = [];
      for (let u = -a + 5; u <= a - 5 + 1e-6; u += Math.min(20, (2 * a - 10) / Math.ceil((2 * a - 10) / 20))) for (let v = -b + 5; v <= b - 5 + 1e-6; v += Math.min(20, (2 * b - 10) / Math.ceil((2 * b - 10) / 20))) samples.push([u, v]);
      for (let cx = fx0 + rad; cx <= fx1 - rad; cx += step) for (let cy = fy0 + rad * 0.6; cy <= fy1 - rad * 0.6; cy += step) {
        let sum = 0, n = 0, ok = true, sMax = 0, sSum = 0, settle = Infinity;
        for (const [u, v] of samples) {
          const k = idx(cx + U[0] * u + V[0] * v, cy + U[1] * u + V[1] * v);
          if (k < 0 || Number.isNaN(g.score[k]) || g.bad[k] || g.dSettle[k] < gap) { ok = false; break; }
          sum += g.score[k]; n++; sSum += g.slope[k]; sMax = Math.max(sMax, g.slope[k]); settle = Math.min(settle, g.dSettle[k]);
        }
        if (!ok || !n) continue;
        const ring: XY[] = [[-a, -b], [a, -b], [a, b], [-a, b], [-a, -b]].map(([u, v]) => [cx + U[0] * u + V[0] * v, cy + U[1] * u + V[1] * v]);
        all.push({ ring, angle, w, h, mean: sum / n, slopeMean: sSum / n, slopeMax: sMax, settleM: settle });
      }
    }
  }
  all.sort((p, q) => q.mean - p.mean);
  const out: SiteSuggestion[] = [], ctr = (r: XY[]): XY => [r.slice(0, 4).reduce((s, p) => s + p[0], 0) / 4, r.slice(0, 4).reduce((s, p) => s + p[1], 0) / 4];
  for (const cand of all) {
    if (out.some((q) => Math.hypot(ctr(q.ring)[0] - ctr(cand.ring)[0], ctr(q.ring)[1] - ctr(cand.ring)[1]) < 250)) continue;
    out.push(cand);
    if (out.length >= (o.top ?? 3)) break;
  }
  return out;
}
