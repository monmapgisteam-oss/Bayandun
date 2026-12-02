"use client";
// 01 · Газрын тохиромж: хилийн хувилбаруудыг DEM (Terrain3D) дээр налуу, урсац (жалга), нам хотгор, зүг, замаас зайгаар харьцуулна.
import { useEffect, useState } from "react";
import type * as GeoJSON from "geojson";
import { loadDem } from "@/lib/dem";
import { analyseSite, CHANNEL_HA, CLASS_MIN, classIndex, GULLY_HA, MAX_SLOPE, ROAD_SETBACK, suggestSites, SUIT_FACTORS, type SiteSuggestion, type SiteSuit } from "@/lib/siteSuit";
import { dropLayer, EXCLUDED, modId, MOD_TIPS, putLayer, SUIT_CLASSES, utmLayer } from "@/lib/modmap";
import { toUtm } from "@/lib/proj";
import type { XY } from "@/lib/plan";
import siteData from "@/lib/siteData.json";
import { useMapCtx } from "./MapCtx";

// м — Terrain3D энд ≈19 м нарийвчлалтай. Урсацыг 1.5 км-ийн хүрээнд (жалганы ус хураах талбай бүтэн), оноог хувилбараас 300 м-т
const CELL = 20, PAD = 600, FLOW_PAD = 1500;
// 8 га, 50 м гүнтэй эгнээний бүхэл тоогоор (3/4/5 эгнээ): өргөн × өндөр, м
const DIMS: [number, number][] = [[435, 184], [323, 248], [256, 312]];
const L = { cells: modId(1, "suit-cells"), chan: modId(1, "suit-chan"), ver: modId(1, "suit-ver"), sug: modId(1, "suit-sug") };
const VERDICT_COLOR = { "Тохиромжтой": "#1a9850", "Дунд": "#d9a21b", "Анхаарах": "#d73027" } as const;
const f0 = (v: number) => Math.round(v).toLocaleString("en-US"), f1 = (v: number) => v.toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export default function SiteSuitability({ versions, current, angles }: { versions: { n: number; ring: XY[] }[]; current: number | null; angles: number[] }) {
  const { map } = useMapCtx();
  const [res, setRes] = useState<SiteSuit | null>(null);
  const [sug, setSug] = useState<SiteSuggestion[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [show, setShow] = useState(true);
  const [cellsOn, setCellsOn] = useState(true);

  const run = async () => {
    if (!versions.length) return;
    setBusy(true); setErr("");
    try {
      const pts = versions.flatMap((v) => v.ring), xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
      const b = { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
      const dem = await loadDem({ x0: b.x0 - FLOW_PAD, y0: b.y0 - FLOW_PAD, x1: b.x1 + FLOW_PAD, y1: b.y1 + FLOW_PAD }, CELL);
      const gj = await fetch("/data/egazar_parcels.geojson").then((r) => r.json() as Promise<GeoJSON.FeatureCollection>);
      const parcels = gj.features.map((f) => ((f.geometry as GeoJSON.Polygon).coordinates[0] as XY[]).map(toUtm));
      const r = analyseSite({ dem, road: siteData.road as XY[], parcels, versions, focus: { x0: b.x0 - PAD, y0: b.y0 - PAD, x1: b.x1 + PAD, y1: b.y1 + PAD } });
      const s = suggestSites(r, { angles: angles.length ? angles : [0], dims: DIMS, top: 3 });
      setRes(r); setSug(s);
      if (process.env.NODE_ENV !== "production") Object.assign(window, { __siteSuggest: s, __siteChannels: r.channels });
      setShow(true);
    } catch (e) { setErr(`DEM уншиж чадсангүй: ${(e as Error).message}`); }
    setBusy(false);
  };

  useEffect(() => {
    if (!map) return;
    const ids = Object.values(L);
    if (!res || !show) { ids.forEach((id) => dropLayer(map, id)); return; }
    const h = res.cell / 2, sq = (x: number, y: number): XY[] => [[x - h, y - h], [x + h, y - h], [x + h, y + h], [x - h, y + h], [x - h, y - h]];
    const colors = [...SUIT_CLASSES.map((c) => c.color), EXCLUDED.color];
    if (!cellsOn) dropLayer(map, L.cells);
    else putLayer(map, utmLayer({ id: L.cells, title: "Газрын тохиромж (DEM)", geom: "polygon", opacity: 0.55,
      fields: [{ name: "cls", type: "integer" }, { name: "score", type: "double" }, { name: "slope", type: "double" }, { name: "flow", type: "double" }, { name: "tpi", type: "double" }, { name: "road", type: "double" }, { name: "z", type: "double" }, { name: "why", type: "string" }],
      rows: res.cells.map((q) => ({ g: sq(q.x, q.y), a: { cls: q.excluded ? 5 : classIndex(q.score), score: q.score, slope: q.slope, flow: q.flowHa, tpi: q.tpi, road: q.dRoad, z: q.z, why: q.excluded ?? "" } })),
      renderer: { type: "unique-value", field: "cls", uniqueValueInfos: colors.map((c, i) => ({ value: i, symbol: { type: "simple-fill", color: c, outline: { color: [0, 0, 0, 0], width: 0 } } })) } }));
    putLayer(map, utmLayer({ id: L.chan, title: "Урсацын суваг, жалга (D8)", geom: "polyline", fields: [{ name: "ha", type: "double" }],
      rows: res.channels.map((c) => ({ g: [c.a, c.b], a: { ha: c.ha } })),
      renderer: { type: "class-breaks", field: "ha", classBreakInfos: [
        { minValue: CHANNEL_HA, maxValue: GULLY_HA, symbol: { type: "simple-line", color: [125, 178, 232, 0.9], width: 1, style: "short-dash" } },
        { minValue: GULLY_HA, maxValue: 1e9, symbol: { type: "simple-line", color: "#1f4fd1", width: 3 } }] } }));
    putLayer(map, utmLayer({ id: L.ver, title: "Хилийн хувилбарууд", geom: "polygon", fields: [{ name: "n", type: "integer" }],
      rows: versions.map((v) => ({ g: v.ring, a: { n: v.n } })), renderer: { type: "simple", symbol: { type: "simple-fill", color: [0, 0, 0, 0], outline: { color: "#111827", width: 2, style: "dash" } } },
      labelingInfo: [{ labelPlacement: "always-horizontal", labelExpressionInfo: { expression: "'Хувилбар ' + $feature.n" }, symbol: { type: "text", color: "#111827", haloColor: "#ffffff", haloSize: 1.5, font: { size: 10, weight: "bold" } } }] }));
    putLayer(map, utmLayer({ id: L.sug, title: "Санал болгох 8 га", geom: "polygon", fields: [{ name: "n", type: "integer" }, { name: "score", type: "double" }],
      rows: sug.map((q, i) => ({ g: q.ring, a: { n: i + 1, score: q.mean } })), renderer: { type: "simple", symbol: { type: "simple-fill", color: [26, 152, 80, 0.12], outline: { color: "#0f7a3d", width: 3 } } },
      labelingInfo: [{ labelPlacement: "always-horizontal", labelExpressionInfo: { expression: "'Санал ' + $feature.n + ' · ' + Round($feature.score * 100)" }, symbol: { type: "text", color: "#0f5a2d", haloColor: "#ffffff", haloSize: 1.5, font: { size: 11, weight: "bold" } } }] }));
    MOD_TIPS.set(L.sug, (a) => ({ title: `Санал ${a.n} · 8 га`, hue: "#0f7a3d", rows: [["Оноо", f1(Number(a.score) * 100)]] }));
    MOD_TIPS.set(L.cells, (a) => {
      const cls = Number(a.cls), title = cls === 5 ? `${EXCLUDED.label}: ${a.why}` : SUIT_CLASSES[cls].label;
      return { title, hue: colors[cls], rows: [["Оноо", f1(Number(a.score) * 100)], ["Налуу", `${f1(Number(a.slope))}%`], ["Урсац (дээд талын)", `${f1(Number(a.flow))} га`], ["Орчноосоо", `${Number(a.tpi) >= 0 ? "+" : ""}${f1(Number(a.tpi))} м`], ["Өндөр", `${f0(Number(a.z))} м`], ["Шороон замаас", `${f0(Number(a.road))} м`]] };
    });
    MOD_TIPS.set(L.chan, (a) => ({ title: Number(a.ha) >= GULLY_HA ? "Жалга, урсацын суваг" : "Жижиг хотгор (урсац)", hue: "#1f6fd1", rows: [["Дээд талын талбай", `${f1(Number(a.ha))} га`]] }));
    return () => ids.forEach((id) => dropLayer(map, id));
  }, [map, res, sug, show, cellsOn, versions]);

  return <>
    <p className="muted">Хилийн хувилбар бүрийг DEM (Esri Terrain3D, энд ≈19 м нарийвчлал) дээр {CELL} м-ийн тороор үнэлнэ (урсацыг {FLOW_PAD / 1000} км-ийн хүрээнд): налуу, урсацын суваг (жалга), нам хотгор, налуугийн зүг, шороон зам ба суурьшлаас зай.</p>
    <div className="btnRow">
      <button className="btn" disabled={busy || !versions.length} onClick={run}>{busy ? "DEM уншиж байна…" : res ? "Дахин тооцох" : "DEM-ээр шинжлэх"}</button>
      {res && <label className="check"><input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} />Газрын зураг дээр</label>}
      {res && show && <label className="check"><input type="checkbox" checked={cellsOn} onChange={(e) => setCellsOn(e.target.checked)} />Тохиромжийн нүд</label>}
    </div>
    {err && <p className="statusErr">{err}</p>}
    {res && <>
      <div style={{ overflowX: "auto" }}>
        <table className="tbl suitTbl">
          <thead><tr><th>Хувилбар</th><th>Дүгнэлт</th><th className="tnum">Оноо</th><th className="tnum">Тохиромжтой %</th><th className="tnum">Хориглосон %</th><th className="tnum">Налуу дунд / их</th><th className="tnum">Өндрийн зөрүү</th><th className="tnum">Жалга</th><th className="tnum">Замаас</th></tr></thead>
          <tbody>{res.versions.map((v) => (
            <tr key={v.n} className={v.n === current ? "rowOn" : ""}>
              <td>{v.n}</td>
              <td><b style={{ color: VERDICT_COLOR[v.verdict] }}>{v.verdict}</b>{Object.keys(v.reasons).length > 0 && <small>{Object.entries(v.reasons).map(([k, n]) => `${k}: ${f0(n * res.cell * res.cell)} м²`).join("; ")}</small>}</td>
              <td className="tnum">{f0(v.mean * 100)}</td>
              <td className="tnum">{f0(v.classes[0] + v.classes[1])}</td>
              <td className="tnum">{f1(v.excludedPct)}</td>
              <td className="tnum">{f1(v.slopeMean)} / {f1(v.slopeMax)}%</td>
              <td className="tnum">{f1(v.zMax - v.zMin)} м</td>
              <td className="tnum">{f0(v.channelM)} м</td>
              <td className="tnum">{f0(v.roadM)} м</td>
            </tr>))}</tbody>
        </table>
      </div>
      {sug.length > 0 && <>
        <h4 className="subHead">Санал болгох 8 га (жалга, эгц налуу, нэгж талбаргүй; хамгийн өндөр оноо)</h4>
        <table className="tbl suitTbl">
          <thead><tr><th>Санал</th><th className="tnum">Оноо</th><th className="tnum">Хэмжээ</th><th className="tnum">Чиглэл</th><th className="tnum">Налуу дунд / их</th><th className="tnum">Суурьшлаас</th></tr></thead>
          <tbody>{sug.map((q, i) => <tr key={i}><td><b style={{ color: "#0f7a3d" }}>Санал {i + 1}</b></td><td className="tnum">{f0(q.mean * 100)}</td><td className="tnum">{q.w} × {q.h} м</td><td className="tnum">{f1(q.angle)}°</td><td className="tnum">{f1(q.slopeMean)} / {f1(q.slopeMax)}%</td><td className="tnum">{f0(q.settleM)} м</td></tr>)}</tbody>
        </table>
      </>}
      <div className="legend">
        {SUIT_CLASSES.map((c, i) => <span key={c.label}><i style={{ background: c.color }} />{c.label} (≥{CLASS_MIN[i] * 100})</span>)}
        <span><i style={{ background: EXCLUDED.color }} />{EXCLUDED.label}</span>
        <span><i style={{ background: "#1f4fd1", height: 4 }} />Жалга ≥{GULLY_HA} га</span>
        <span><i style={{ background: "#7db2e8", height: 2 }} />Жижиг хотгор {CHANNEL_HA}–{GULLY_HA} га</span>
      </div>
      <details className="grp"><summary>Шалгуур ба жин (ТААМАГЛАЛ — ШАЛГАХ)</summary>
        <ul className="muted">{SUIT_FACTORS.map((q) => <li key={q.key}><b>{q.label} · {q.weight}%</b> — {q.note}</li>)}</ul>
        <p className="muted">Хориглох: одоо байгаа нэгж талбар, шороон замын тэнхлэгээс &lt;{ROAD_SETBACK} м, налуу &gt;{MAX_SLOPE}%, жалгаас (≥{GULLY_HA} га) ≤15 м. Дүгнэлт: хориглосон &gt;10%, жалга &gt;50 м, эсвэл оноо &lt;55 бол «Анхаарах»; ≥70 бол «Тохиромжтой».
          DEM-ийн нарийвчлал (≈19 м) жижиг жалга, хөрс, гүний ус, үерийн түүхийг харуулахгүй — газар дээр нь болон геологийн судалгаагаар баталгаажуулна.</p>
      </details>
    </>}
  </>;
}
