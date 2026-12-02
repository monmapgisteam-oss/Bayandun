// Хотхоны нийтийн хэсэг (02 «Айл бүрт»): нэг орц (хаалга, харуул), орцны талбай (эргэх тойрог, зогсоол, техникийн
// байгууламж, тоглоомын талбай, ногоон), хотхоны хүрээ хашаа, эсрэг захын яаралтай гарц, гудамжны мод, шороон зам руу холбох зам.
// Хашаануудыг (plan.ts · alignX) шороон замаас холын зах руу шахаж, орцны тал дахь чөлөөт зурвасыг ашиглана.
// ТААМАГЛАЛ: хэмжээ (харуул 4×4, трансформатор 4×4, худаг/усан сан 6×6, хог 4×6, зогсоол 2.5×5) — концепт шат, ШАЛГАХ.
import { inter, inside, type Multi, type Plan, type XY } from "./plan.ts";

export type CxSurface = { k: "plaza" | "parking" | "play" | "green" | "utility" | "road"; color: string; r: XY[] };
export type CxBuilding = { k: "guard" | "transformer" | "water" | "waste"; label: string; r: XY[]; h: number; color: string };
export type Complex = {
  gate: XY; emergency: XY | null; surfaces: CxSurface[]; buildings: CxBuilding[]; cars: XY[][]; trees: XY[];
  lines: { k: "fence" | "gate" | "bay" | "curb"; color: string; width: number; r: XY[] }[];
  labels: { p: XY; text: string }[]; plazaM2: number; parkingBays: number; connectorM: number;
};

const segDist = (p: XY, a: XY, b: XY) => { const ex = b[0] - a[0], ey = b[1] - a[1], l2 = ex * ex + ey * ey, t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * ex + (p[1] - a[1]) * ey) / l2)) : 0; return [Math.hypot(a[0] + ex * t - p[0], a[1] + ey * t - p[1]), t] as const; };
const nearestOn = (l: XY[], p: XY): XY => { let best: XY = l[0], bd = Infinity; for (let i = 1; i < l.length; i++) { const [d, t] = segDist(p, l[i - 1], l[i]); if (d < bd) { bd = d; best = [l[i - 1][0] + (l[i][0] - l[i - 1][0]) * t, l[i - 1][1] + (l[i][1] - l[i - 1][1]) * t]; } } return best; };

/** Хотхоны төлөвлөлтөөс (гол гудамжны тэнхлэгээр) нийтийн хэсгийг гаргана. road = шороон замын тэнхлэг (UTM). */
export function complexOf(plan: Plan, road: XY[], yardCars: XY[] = []): Complex | null {
  const ring = plan.site[0]?.[0];
  if (!ring || !plan.lots.length) return null;
  const th = plan.params.angle * Math.PI / 180, U: XY = [Math.cos(th), Math.sin(th)], V: XY = [-Math.sin(th), Math.cos(th)];
  const pts = ring.slice(0, -1), c: XY = [pts.reduce((s, q) => s + q[0], 0) / pts.length, pts.reduce((s, q) => s + q[1], 0) / pts.length];
  const loc = (p: XY): XY => [(p[0] - c[0]) * U[0] + (p[1] - c[1]) * U[1], (p[0] - c[0]) * V[0] + (p[1] - c[1]) * V[1]];
  const W = (u: number, v: number): XY => [c[0] + U[0] * u + V[0] * v, c[1] + U[1] * u + V[1] * v];
  const rect = (u0: number, v0: number, u1: number, v1: number): XY[] => [W(u0, v0), W(u1, v0), W(u1, v1), W(u0, v1), W(u0, v0)];
  const circle = (u: number, v: number, r: number, n = 32): XY[] => Array.from({ length: n + 1 }, (_, i) => W(u + r * Math.cos(i * 2 * Math.PI / n), v + r * Math.sin(i * 2 * Math.PI / n)));
  // Гол гудамжны тэнхлэг (v) ба өргөн
  const mainPts = plan.main.flatMap((p) => p[0]).map(loc);
  if (!mainPts.length) return null;
  const vs = mainPts.map((q) => q[1]), vAx = (Math.min(...vs) + Math.max(...vs)) / 2, half = (Math.max(...vs) - Math.min(...vs)) / 2;
  // Тэнхлэгийн шугамаар хилийн хоёр зах (u)
  const cuts: number[] = [];
  const L = pts.map(loc);
  for (let i = 0; i < L.length; i++) { const a = L[i], b = L[(i + 1) % L.length]; if ((a[1] - vAx) * (b[1] - vAx) <= 0 && a[1] !== b[1]) cuts.push(a[0] + (b[0] - a[0]) * (vAx - a[1]) / (b[1] - a[1])); }
  if (cuts.length < 2) return null;
  const uMin = Math.min(...cuts), uMax = Math.max(...cuts);
  const lotU = plan.lots.flatMap((l) => l.poly[0][0]).map((q) => loc(q)[0]), lotMin = Math.min(...lotU), lotMax = Math.max(...lotU);
  // Орц: шороон зам руу харсан зах
  const roadU = road.length ? loc(nearestOn(road, W(0, vAx)))[0] : 1;
  const sign = roadU >= 0 ? 1 : -1, gateU = sign > 0 ? uMax : uMin, otherU = sign > 0 ? uMin : uMax, lotEnd = sign > 0 ? lotMax : lotMin;
  const gate = W(gateU, vAx), out: Complex = { gate, emergency: W(otherU, vAx), surfaces: [], buildings: [], cars: [], trees: [], lines: [], labels: [], plazaM2: 0, parkingBays: 0, connectorM: 0 };
  const vs2 = L.map((q) => q[1]), vMin = Math.min(...vs2), vMax = Math.max(...vs2);
  const inSite = (r: XY[]) => r.slice(0, -1).every((p) => inside(p, plan.site));
  const U0 = (a: number, b: number) => [Math.min(lotEnd + sign * a, lotEnd + sign * b), Math.max(lotEnd + sign * a, lotEnd + sign * b)] as const; // орцны талбайн u (lotEnd-ээс)
  const plazaLen = Math.abs(gateU - lotEnd);
  if (plazaLen >= 15) {
    const [pu0, pu1] = U0(0, plazaLen), plazaPoly: Multi = inter([[rect(pu0, vMin - 1, pu1, vMax + 1)]], plan.site);
    out.plazaM2 = plazaPoly.reduce((s, p) => s + Math.abs(p[0].slice(0, -1).reduce((t, a, i, r) => { const b = r[(i + 1) % r.length]; return t + a[0] * b[1] - b[0] * a[1]; }, 0) / 2), 0);
    for (const p of plazaPoly) out.surfaces.push({ k: "green", color: "#6f9a4a", r: p[0] });
    // Эргэх тойрог: хаалганаас 14 м дотогш
    const rC = Math.min(11, plazaLen / 2 - 2), uc = gateU - sign * (rC + 3);
    out.surfaces.push({ k: "road", color: "#555b5d", r: circle(uc, vAx, rC) });
    out.surfaces.push({ k: "plaza", color: "#6f9a4a", r: circle(uc, vAx, Math.max(2, rC - 6.5)) });
    out.trees.push(W(uc, vAx));
    out.surfaces.push({ k: "road", color: "#555b5d", r: rect(Math.min(uc, gateU), vAx - half, Math.max(uc, gateU), vAx + half) });
    // Харуулын байр (хаалганы хойд талд)
    const gr = rect(gateU - sign * 7, vAx + half + 2, gateU - sign * 3, vAx + half + 6);
    out.buildings.push({ k: "guard", label: "Харуулын байр", r: gr, h: 3, color: "#8a6a48" });
    // Зогсоол (хойд тал): 2 эгнээ, дундаа 6 м зорчих зам
    const bu0 = Math.min(...U0(2, plazaLen - 2)), bu1 = Math.max(...U0(2, plazaLen - 2)), pv0 = vAx + half + 10;
    out.surfaces.push({ k: "parking", color: "#9a9a92", r: rect(bu0, pv0, bu1, pv0 + 16) });
    out.surfaces.push({ k: "road", color: "#6b7071", r: rect(Math.min(uc, bu1) - 2, vAx + half, Math.min(uc, bu1) + 4, pv0) });
    let bays = 0;
    for (const [v0, v1] of [[pv0, pv0 + 5], [pv0 + 11, pv0 + 16]]) for (let u = bu0 + .5; u + 2.5 <= bu1 - .5; u += 2.5) {
      const bay = rect(u, v0, u + 2.5, v1);
      if (!inSite(bay)) continue;
      out.lines.push({ k: "bay", color: "#eeeadd", width: .6, r: [W(u, v0), W(u, v1)] }); bays++;
      if (bays % 3 === 1) out.cars.push(rect(u + .35, v0 + .25, u + 2.15, v0 + 4.75));
    }
    out.parkingBays = bays;
    // Тоглоомын талбай, ногоон (хойд, зогсоолын цаана)
    const play = rect(bu0 + 2, pv0 + 22, bu1 - 2, Math.min(vMax - 6, pv0 + 46));
    if (inSite(play)) out.surfaces.push({ k: "play", color: "#d9c58f", r: play });
    // Техникийн байгууламж (урд тал)
    const tv = vAx - half - 8, mid = (bu0 + bu1) / 2;
    const tech: [CxBuilding["k"], string, number, number, number, string][] = [
      ["transformer", "Трансформатор 10/0.4 кВ", 4, 4, 3, "#6d6875"], ["water", "Худаг, усан сан", 6, 6, 4.5, "#4a7fa8"], ["waste", "Хог цуглуулах цэг", 6, 4, 2.4, "#7a7a6a"]];
    let v = tv;
    for (const [k, label, w, d, h, color] of tech) {
      const r = rect(mid - w / 2, v - d, mid + w / 2, v);
      if (inSite(r)) { out.buildings.push({ k, label, r, h, color }); out.surfaces.push({ k: "utility", color: "#b9b2a0", r: rect(mid - w / 2 - 1, v - d - 1, mid + w / 2 + 1, v + 1) }); }
      v -= d + 4;
    }
    for (let x = bu0 + 2; x <= bu1 - 2; x += 6) for (const vv of [vMin + 4, vMax - 4]) { const p = W(x, vv); if (inside(p, plan.site)) out.trees.push(p); }
    out.labels.push({ p: W((pu0 + pu1) / 2, pv0 + 8), text: `Зогсоол · ${bays}` }, { p: W(uc, vAx + rC + 2), text: "Орц, эргэх тойрог" });
  }
  // Хотхоны хүрээ хашаа (хаалга ба яаралтай гарцанд нээлхий)
  out.lines.push({ k: "fence", color: "#7a6a52", width: 1.6, r: ring });
  for (const [u, col] of [[gateU, "#2f3a33"], [otherU, "#b23a2a"]] as const) out.lines.push({ k: "gate", color: col, width: 2.6, r: [W(u, vAx - half), W(u, vAx + half)] });
  out.labels.push({ p: W(otherU - sign * 6, vAx + half + 3), text: "Яаралтай гарц" });
  // Гудамжны мод: гол гудамжны хоёр захын ногоон зурваст 8 м тутам, айлын машины гарцаас 5 м зайтай
  const carsLoc = yardCars.map(loc);
  for (let u = Math.min(lotMin, lotMax) + 4; u <= Math.max(lotMin, lotMax) - 4; u += 8) for (const s of [-1, 1]) {
    const vv = vAx + s * (half - .9);
    if (carsLoc.some((q) => Math.abs(q[0] - u) < 5 && Math.abs(q[1] - vv) < 12)) continue;
    out.trees.push(W(u, vv));
  }
  // Шороон зам руу холбох зам (7 м)
  if (road.length > 1) {
    const q = nearestOn(road, gate), len = Math.hypot(q[0] - gate[0], q[1] - gate[1]);
    if (len > 1) {
      const nx = -(q[1] - gate[1]) / len * 3.5, ny = (q[0] - gate[0]) / len * 3.5;
      out.surfaces.push({ k: "road", color: "#6b7071", r: [[gate[0] + nx, gate[1] + ny], [q[0] + nx, q[1] + ny], [q[0] - nx, q[1] - ny], [gate[0] - nx, gate[1] - ny], [gate[0] + nx, gate[1] + ny]] });
      out.connectorM = len;
    }
  }
  return out;
}
