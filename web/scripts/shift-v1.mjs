// 8 га · хувилбар 1-ийг одоогийн байрлалаас нь зүүн (дорнод) тийш dx м, хойш dy м шилжүүлнэ (хэрэглэгчийн хүсэлт, 2026-10-27).
// Түүх: 1) dx = 200 — жалганаас холдуулах; 2) dy = 50 — «жаахан дээшлүүл» (жалгаас 108 м, нэгж талбараас 71 м, замаас 162 м);
// 3) dy = 50 — «дахиад» (нийт хойш 100 м: жалгаас ≈146 м, нэгж талбараас ≈103 м, замаас ≈159 м);
// 4) dx = −80 — зүүн хойд хэсгийг дайрсан жижиг жалга (≤16.5 га, 233 м) гаргах: дотор 0 м, том жалгаас 91 м, нэгж талбараас 54 м, замаас 238 м.
// dx = 200 м: DEM-ийн шинжилгээгээр (01 · 6) жалгаас (≥20 га) ≥60 м, нэгж талбараас ≥10 м, шороон замаас ≥35 м
// (баруун талд) байх цонх нь 165–240 м; 200 м-т жалгаас 69 м, нэгж талбараас 39 м, замаас 166 м.
// Ажиллуулах: node scripts/shift-v1.mjs <dx> [dy=0] && node scripts/build-site-data.mjs  (шилжилт хуримтлагдана)
import { readFileSync, writeFileSync } from "node:fs";
import proj4 from "proj4";

const DX = Number(process.argv[2] ?? 0), DY = Number(process.argv[3] ?? 0);
const P = proj4("EPSG:4326", "+proj=utm +zone=49 +datum=WGS84 +units=m +no_defs");
const root = new URL("../../", import.meta.url);
const r2 = (v) => Math.round(v * 100) / 100, mv = ([x, y]) => [r2(x + DX), r2(y + DY)];
const what = [DX && `зүүн тийш ${DX} м`, DY && `хойш ${DY} м`].filter(Boolean).join(", ");
for (const p of [new URL("data/site_boundary.geojson", root), new URL("web/public/data/site_boundary.geojson", root)]) {
  const fc = JSON.parse(readFileSync(p, "utf8"));
  const f = fc.features.find((q) => q.properties.name === "8 га · хувилбар 1");
  const pr = f.properties;
  pr.utm49 = pr.utm49.map(mv);
  if (pr.anchor?.p) pr.anchor = { ...pr.anchor, p: mv(pr.anchor.p) };
  pr.layout = `${pr.layout}; ${what} шилжүүлсэн`;
  pr.source = `${pr.source} ${what} шилжүүлсэн (scripts/shift-v1.mjs).`;
  f.geometry = { type: "Polygon", coordinates: [pr.utm49.map((q) => P.inverse(q).map((v) => Math.round(v * 1e8) / 1e8))] };
  writeFileSync(p, JSON.stringify(fc, null, 1));
  console.log(p.pathname.split("/").slice(-2).join("/"), "v1 ring0", pr.utm49[0]);
}
