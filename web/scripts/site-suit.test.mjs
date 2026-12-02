// Газрын тохиромжийн шинжилгээ (lib/siteSuit.ts): зохиомол DEM дээр жалга, налуу, хориглолтыг шалгана
import test from "node:test";
import assert from "node:assert/strict";
import { analyseSite, CHANNEL_HA, GULLY_HA } from "../lib/siteSuit.ts";

// 1.5 × 1 км, 15 м нүд: урагш 2% налуу; x = 400 м руу хоёр талаас 1% хажуу налуу (тэнд бүх урсац цуглана) ба 6 м гүн хөндий (жалга)
const cell = 15, nx = 101, ny = 68, z = new Float64Array(nx * ny);
for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const x = i * cell, y = j * cell; z[j * nx + i] = 1000 + y * 0.02 + Math.abs(x - 400) * 0.01 - 6 * Math.exp(-(((x - 400) / 40) ** 2)); }
const dem = { x0: 0, y0: 0, cell, nx, ny, z };
const sq = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]];
const res = analyseSite({ dem, road: [[1400, 0], [1400, 1000]], parcels: [sq(1100, 100, 100, 100)], versions: [{ n: 1, ring: sq(250, 300, 300, 270) }, { n: 2, ring: sq(900, 300, 300, 270) }] });

test("жалга урсацын суваг болж илэрнэ", () => {
  assert.ok(res.channels.length > 10);
  assert.ok(res.channels.every((c) => c.ha >= CHANNEL_HA));
  assert.ok(res.channels.filter((c) => c.ha >= GULLY_HA && Math.abs((c.a[0] + c.b[0]) / 2 - 400) < 30).length > 0, "gully follows the valley");
  assert.ok(res.channels.filter((c) => c.ha >= GULLY_HA).every((c) => Math.abs((c.a[0] + c.b[0]) / 2 - 400) < 60), "only the valley is a gully");
});
test("жалга дайрсан хувилбар «Анхаарах», цэвэр газар тийм биш", () => {
  const [v1, v2] = res.versions;
  assert.ok(v1.channelM > 50 && v1.reasons["Урсацын суваг, жалга"] > 0);
  assert.equal(v1.verdict, "Анхаарах");
  assert.equal(v2.channelM, 0);
  assert.notEqual(v2.verdict, "Анхаарах");
  assert.ok(v2.mean > v1.mean - 1e-9);
  assert.ok(Math.abs(v2.slopeMean - Math.hypot(2, 1)) < 0.5, `≈2.2% налуу: ${v2.slopeMean}`);
});
test("одоо байгаа нэгж талбар хориглогдоно, ангиллын хувь 100 хүртэл", () => {
  assert.ok(res.cells.some((c) => c.excluded === "Одоо байгаа нэгж талбар"));
  for (const v of res.versions) assert.ok(Math.abs(v.classes.reduce((s, x) => s + x, 0) + v.excludedPct - 100) < 0.01);
});

test("санал болгох 8 га жалгаас хол, хориглосон нүдгүй", async () => {
  const { suggestSites, inRing } = await import("../lib/siteSuit.ts");
  const s = suggestSites(res, { angles: [0], dims: [[400, 200]], top: 2 });
  assert.ok(s.length >= 1);
  for (const q of s) {
    assert.ok(!res.channels.some((c) => c.ha >= GULLY_HA && inRing([(c.a[0] + c.b[0]) / 2, (c.a[1] + c.b[1]) / 2], q.ring)), "no gully inside");
    assert.ok(q.settleM >= 10);
  }
  assert.ok(s[0].mean >= s.at(-1).mean);
});
