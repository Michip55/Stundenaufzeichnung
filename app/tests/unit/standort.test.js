'use strict';
/** 15.30: Standort beim Stempeln – Lage zur Baustelle, Entfernungstext, Karten-Link (public/js/standort.js) */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const laden = () => import(pathToFileURL(path.join(__dirname, '..', '..', 'public', 'js', 'standort.js')).href);
// Baustelle Pitten (Testdaten-ähnlich) und Punkte in bekanntem Abstand: 1° Breite ≈ 111,195 km (Erdradius 6 371 km)
const BS = { lat: 47.7333, lng: 16.1833 };
const nord = (m) => ({ lat: BS.lat + m / 111195, lng: BS.lng });

test('15.30: Entfernung (Haversine) – bekannte Abstände, symmetrisch, ungültig → null', async () => {
  const { entfernungM: e } = await laden();
  assert.equal(e(BS, BS), 0);
  assert.ok(Math.abs(e(BS, nord(1000)) - 1000) < 1, `1 km nach Norden: ${e(BS, nord(1000))}`);
  assert.ok(Math.abs(e(BS, nord(250)) - 250) < 0.5);
  // Wien Stephansplatz → Graz Hauptplatz ≈ 145 km Luftlinie
  const wien = { lat: 48.2085, lng: 16.3731 }, graz = { lat: 47.0707, lng: 15.4395 };
  assert.ok(Math.abs(e(wien, graz) - 145000) < 2000, `Wien–Graz ${e(wien, graz)}`);
  assert.equal(Math.round(e(wien, graz)), Math.round(e(graz, wien)));
  for (const [a, b] of [[null, BS], [BS, null], [{ lat: null, lng: 16 }, BS], [{ lat: '47', lng: '16' }, BS], [{ lat: 91, lng: 0 }, BS], [{ lat: NaN, lng: 1 }, BS], [BS, { lat: 1, lng: 181 }]]) assert.equal(e(a, b), null);
});

test('15.30/15.40: „bei der Baustelle“ bis 300 m, sonst Entfernung, grobe Messung „ungenau“; Baustelle ohne Koordinaten → „Standort“', async () => {
  const { standortLage: lage } = await laden();
  assert.deepEqual(lage({ ...nord(0), genauigkeit: 10 }, BS), { art: 'bei', meter: 0, text: 'bei der Baustelle' });
  assert.equal(lage({ ...nord(299), genauigkeit: 5 }, BS).art, 'bei');
  assert.equal(lage({ ...nord(301), genauigkeit: 5 }, BS).art, 'weg');
  assert.equal(lage({ ...nord(301) }, BS).art, 'weg'); // ohne Genauigkeit gelten 300 m
  // 15.40: eine schlechte Genauigkeit erweitert den Kreis nicht mehr – die Messung gilt als ungenau, solange die Person bei der
  // Baustelle gewesen sein könnte (Abstand ≤ 300 m + Genauigkeit)
  for (const m of [0, 100, 700, 1099]) assert.equal(lage({ ...nord(m), genauigkeit: 800 }, BS).art, 'ungenau', `${m} m ±800`);
  assert.equal(lage({ ...nord(1102), genauigkeit: 800 }, BS).art, 'weg');
  assert.equal(lage({ ...nord(2000), genauigkeit: 2500 }, BS).art, 'ungenau');
  assert.equal(lage({ ...nord(100), genauigkeit: 300 }, BS).art, 'bei');
  // knapp über der Grenze nie „300 m von der Baustelle“ neben „bei der Baustelle“ für 300 m
  assert.equal(lage({ ...nord(301), genauigkeit: 20 }, BS).text, '310 m von der Baustelle');
  assert.deepEqual(lage({ ...nord(3200), genauigkeit: 20 }, BS), { art: 'weg', meter: 3200, text: '3,2 km von der Baustelle' });
  assert.equal(lage({ ...nord(850), genauigkeit: 20 }, BS).text, '850 m von der Baustelle');
  assert.equal(lage({ ...nord(25400), genauigkeit: 20 }, BS).text, '25 km von der Baustelle');
  // Baustelle ohne (oder mit halben) Koordinaten bzw. unbekannt: nur „Standort“
  for (const b of [{ lat: null, lng: null }, { lat: 47.7, lng: null }, {}, null, undefined]) assert.deepEqual(lage({ ...nord(10), genauigkeit: 5 }, b), { art: 'ohne', meter: null, text: 'Standort' });
  // Koordinaten als Zahl-Text (z. B. aus einem Formular) an der Baustelle gelten
  assert.equal(lage({ ...nord(10) }, { lat: '47.7333', lng: '16.1833' }).art, 'bei');
  // kein oder ungültiger Standort → null (nichts anzeigen)
  for (const s of [null, undefined, {}, { lat: 47 }, { lat: 'x', lng: 16 }, { lat: 100, lng: 16 }]) assert.equal(lage(s, BS), null);
});

test('15.30: Texte für Entfernung und Genauigkeit, Karten-Link OpenStreetMap', async () => {
  const { entfernungText: t, genauText: g, kartenLink: k } = await laden();
  assert.equal(t(0), '10 m');
  assert.equal(t(304), '300 m');
  assert.equal(t(994), '990 m');
  assert.equal(t(995), '1,0 km'); // nie „1000 m“
  assert.equal(t(1000), '1,0 km');
  assert.equal(t(3249), '3,2 km');
  assert.equal(t(9949), '9,9 km');
  assert.equal(t(12345), '12 km');
  for (const x of [null, undefined, NaN, -1, '5']) assert.equal(t(x), '');
  assert.equal(g(24.6), '±25 m');
  assert.equal(g(0), '±0 m');
  assert.equal(g(999), '±999 m'); assert.equal(g(2500), '±2,5 km');
  for (const x of [null, undefined, NaN, -3, '12']) assert.equal(g(x), '');
  assert.equal(k({ lat: 47.7333123456, lng: 16.1833987654 }), 'https://www.openstreetmap.org/?mlat=47.733312&mlon=16.183399#map=17/47.733312/16.183399');
  assert.equal(k({ lat: 48.2, lng: 16.37 }), 'https://www.openstreetmap.org/?mlat=48.2&mlon=16.37#map=17/48.2/16.37');
  for (const x of [null, {}, { lat: 'a', lng: 1 }]) assert.equal(k(x), '');
});

test('15.30: Ortung – ohne Browser-Ortung „fehlt“, Erlaubnis unbekannt (kein Abruf beim Laden des Moduls)', async () => {
  const { ortHolen, ortErlaubnis } = await laden();
  assert.deepEqual(await ortHolen(), { fehler: 'fehlt' });
  assert.equal(await ortErlaubnis(), null);
});

test('15.40: Texte – Stempeluhr nennt Abstand und „Messgenauigkeit“, Büro immer Abstand und Genauigkeit', async () => {
  const { lageBeimStempeln: uhr, lageImBuero: buero } = await laden();
  // Fall des Inhabers: 1 km entfernt eingestempelt, das Handy misst auf 29 m genau
  assert.deepEqual(uhr({ ...nord(1000), genauigkeit: 29 }, BS), { art: 'weg', text: 'Standort erfasst · ca. 1,0 km von der Baustelle (Messgenauigkeit ±29 m)' });
  assert.deepEqual(uhr({ ...nord(120), genauigkeit: 25 }, BS), { art: 'bei', text: 'Standort erfasst · bei der Baustelle (Messgenauigkeit ±25 m)' });
  assert.deepEqual(uhr({ ...nord(120), genauigkeit: 2500 }, BS), { art: 'ungenau', text: 'Standort nur ungenau erfasst (Messgenauigkeit ±2,5 km)' });
  assert.deepEqual(uhr({ ...nord(1), genauigkeit: 9 }, { lat: null, lng: null }), { art: 'ohne', text: 'Standort erfasst (Messgenauigkeit ±9 m) · Abstand unbekannt, Lage der Baustelle nicht eingetragen' });
  assert.deepEqual(uhr({ ...nord(1), genauigkeit: 9 }, null), { art: 'ohne', text: 'Standort erfasst (Messgenauigkeit ±9 m)' });
  assert.deepEqual(buero({ ...nord(120), genauigkeit: 25 }, BS), { art: 'bei', text: 'bei der Baustelle (120 m entfernt, Genauigkeit ±25 m)' });
  assert.deepEqual(buero({ ...nord(120), genauigkeit: null }, BS), { art: 'bei', text: 'bei der Baustelle (120 m entfernt)' });
  assert.deepEqual(buero({ ...nord(3200), genauigkeit: 15 }, BS), { art: 'weg', text: '3,2 km von der Baustelle (Genauigkeit ±15 m)' });
  assert.deepEqual(buero({ ...nord(700), genauigkeit: 800 }, BS), { art: 'ungenau', text: 'Messung ungenau (±800 m) – etwa 700 m von der Baustelle' });
  assert.deepEqual(buero({ ...nord(1), genauigkeit: 30 }, { lat: null, lng: null }), { art: 'ohne', text: 'Standort (Genauigkeit ±30 m) – Lage der Baustelle nicht eingetragen' });
  assert.equal(buero(null, BS), null);
});

test('15.40: immer eine frische Position – alte wird nicht genommen', async (t) => {
  const { ortHolen } = await laden();
  const alt = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  t.after(() => { if (alt) Object.defineProperty(globalThis, 'navigator', alt); else delete globalThis.navigator; });
  const optionen = [];
  let rufe = 0, wachen = 0, aus = 0;
  const geraet = (f) => { rufe = 0; wachen = 0; aus = 0; optionen.length = 0; Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { geolocation: {
    getCurrentPosition(ok, nein, o) { rufe++; optionen.push(o); const r = f(rufe); setTimeout(() => (r.code ? nein(r) : ok(r)), 1); },
    // wie ein Gerät: weitere Antworten von selbst, bis clearWatch
    watchPosition(ok, nein) { wachen++; return setInterval(() => { rufe++; const r = f(rufe); if (r.code) nein(r); else ok(r); }, 10); },
    clearWatch(id) { aus++; clearInterval(id); },
  } } }); };
  const pos = (lat, alterMs) => ({ coords: { latitude: lat, longitude: 16, accuracy: 20.4 }, ...(alterMs === undefined ? {} : { timestamp: Date.now() - alterMs }) });
  const kurz = { timeout: 200 };

  geraet(() => pos(47.1, 500));
  assert.deepEqual(await ortHolen(kurz), { standort: { lat: 47.1, lng: 16, genauigkeit: 20 } });
  assert.equal(rufe, 1); assert.equal(wachen, 0);
  assert.equal(optionen[0].maximumAge, 0); assert.equal(optionen[0].enableHighAccuracy, true);
  // zuerst die gemerkte alte Position, dann eine neue → die neue
  const T = Date.now();
  geraet((n) => (n < 3 ? { ...pos(47.1), timestamp: T - 55000 } : pos(47.2, 0)));
  assert.equal((await ortHolen(kurz)).standort.lat, 47.2);
  assert.equal(rufe, 3); assert.deepEqual([wachen, aus], [1, 1]); // Ortung danach sofort beendet – keine laufende Ortung
  // nur immer dieselbe alte → kein Standort statt eines falschen, und es endet
  geraet(() => ({ ...pos(47.1), timestamp: T - 55000 }));
  assert.deepEqual(await ortHolen(kurz), { fehler: 'zeit' });
  assert.ok(rufe > 1); assert.deepEqual([wachen, aus], [1, 1]);
  // Uhr des Geräts geht falsch: der Zeitstempel ist „alt“, wird aber neuer → gilt
  geraet((n) => ({ ...pos(47.3), timestamp: T - 3600000 + n * 1000 }));
  assert.equal((await ortHolen(kurz)).standort.lat, 47.3);
  assert.equal(rufe, 2);
  // ohne Zeitstempel oder in der Zukunft → gilt; entzogene Erlaubnis wird gemeldet; „Mehr“ prüft das Alter nicht
  geraet(() => pos(47.4)); assert.equal((await ortHolen(kurz)).standort.lat, 47.4);
  geraet(() => pos(47.4, -90000)); assert.equal((await ortHolen(kurz)).standort.lat, 47.4);
  geraet((n) => (n === 1 ? pos(47.1, 55000) : { code: 1 })); assert.deepEqual(await ortHolen(kurz), { fehler: 'verweigert' });
  // vorübergehend kein Empfang beim Warten → weiter warten
  geraet((n) => (n === 1 ? { ...pos(47.1), timestamp: T - 55000 } : n < 4 ? { code: 2 } : pos(47.6, 0))); assert.equal((await ortHolen(kurz)).standort.lat, 47.6);
  geraet(() => pos(47.1, 55000)); assert.equal((await ortHolen({ ...kurz, maxAlter: Infinity })).standort.lat, 47.1);
  geraet(() => ({ code: 1 })); assert.deepEqual(await ortHolen(kurz), { fehler: 'verweigert' });
});
