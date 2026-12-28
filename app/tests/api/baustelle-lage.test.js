'use strict';
/** API.md 15.40 – PUT /baustellen/:id/lage: Lage vor Ort eintragen (Recht stammdaten oder Polier der Baustelle), nur lat/lng */
const test = require('node:test');
const assert = require('node:assert/strict');
const { starte, U, BS } = require('./hilfe');

test('15.40 Lage der Baustelle eintragen', async (t) => {
  const s = await starte();
  t.after(() => s.stop());
  const bs = (id) => s.db.eins('SELECT * FROM baustelle WHERE id = ?', id);
  const ma = await s.login(U.mitarbeiter), pol = await s.login(U.polier), pol2 = await s.login(U.polier2), buero = await s.login(U.buero), bl = await s.login(U.bauleiter), gf = await s.login(U.gf);
  const eigene = s.db.eins("SELECT id FROM baustelle WHERE polier_id = ? AND intern = 0 AND status = 'aktiv'", U.polier).id;
  const fremde = s.db.eins("SELECT b.id FROM baustelle b WHERE b.polier_id IS NOT ? AND b.status = 'aktiv' AND b.id IS NOT (SELECT baustelle_id FROM benutzer WHERE id = ?)", U.polier, U.polier).id;
  const P = { lat: 47.73412345, lng: 16.18298765 };

  // Polier der Baustelle: nur Koordinaten, sonst bleibt alles gleich; gerundet auf 6 Stellen; Version steigt, die Antwort verrät sie nicht
  const vor = bs(eigene);
  const r = await pol.put(`/baustellen/${eigene}/lage`, { ...P, name: 'Gekapert', auftragssumme: 1 });
  assert.equal(r.status, 200, JSON.stringify(r.daten));
  assert.deepEqual(r.daten, { ok: true, lat: 47.734123, lng: 16.182988 });
  assert.deepEqual({ ...bs(eigene) }, { ...vor, lat: 47.734123, lng: 16.182988, version: vor.version + 1 });
  const p = s.db.eins('SELECT * FROM protokoll WHERE objekt = ? ORDER BY id DESC LIMIT 1', `baustelle:${eigene}`);
  assert.match(p.text, /Lage der Baustelle .* eingetragen/); assert.equal(p.benutzer_id, U.polier);

  // offener Stammdaten-Dialog im Büro mit altem Stand überschreibt die neue Lage nicht
  assert.equal((await buero.put(`/baustellen/${eigene}`, { lat: 47.1, lng: 16.1, version: vor.version })).status, 409);
  assert.equal(bs(eigene).lat, 47.734123);

  // fremde Baustelle, Mitarbeiter, unbekannte ID
  const f = { ...bs(fremde) };
  assert.equal((await pol.put(`/baustellen/${fremde}/lage`, P)).status, 403);
  for (const c of [ma]) { assert.equal((await c.put(`/baustellen/${eigene}/lage`, P)).status, 403); assert.equal((await c.put('/baustellen/99999/lage', P)).status, 403); }
  assert.equal((await pol.put('/baustellen/99999/lage', P)).status, 404);
  assert.deepEqual({ ...bs(fremde) }, f);
  assert.equal((await pol2.put(`/baustellen/${eigene}/lage`, P)).status, 403);
  // Büro, Bauleiter und GF: jede Baustelle
  for (const c of [buero, bl, gf]) assert.equal((await c.put(`/baustellen/${fremde}/lage`, P)).status, 200);
  // ungültig → 400, nichts geändert
  const v = bs(eigene).version;
  for (const b of [{}, { lat: 47.7 }, { lng: 16 }, { lat: null, lng: null }, { lat: '47.7', lng: 16 }, { lat: 51, lng: 16 }, { lat: 47, lng: 19 }]) assert.equal((await pol.put(`/baustellen/${eigene}/lage`, b)).status, 400, JSON.stringify(b));
  assert.equal(bs(eigene).version, v);
  assert.ok(BS.pitten);
});
