'use strict';
/**
 * Standort: Abstand statt nur „±… m“, frische Position, Lage der Baustelle vor Ort eintragen (API.md 15.40) in der Oberfläche.
 *   node tests/e2e/standort-lage.js   (im Ordner app; E2E_NUR=handy|tablet|pc; Exit-Code 1 bei Befunden)
 * Wird auch von run.js je Bildschirmgröße aufgerufen (abschaltbar mit E2E_OHNE_STANDORT=1).
 *  1. Mitarbeiter stempelt 1 km entfernt bei ±29 m (Fall des Inhabers) → „ca. 1,0 km von der Baustelle (Messgenauigkeit ±29 m)“;
 *     nahe, grob (±800 m), Baustelle ohne Lage und ohne Netz; das Büro sieht dieselbe Lage mit Genauigkeit.
 *  2. Das Gerät liefert zuerst eine gemerkte alte Position → gespeichert wird die neue; nur alte → kein Standort.
 *  3. Baustelle: Polier trägt die Lage seiner Baustelle mit einem Tipp ein (Abbrechen speichert nichts, zu ungenau wird abgelehnt),
 *     auf fremden kein Knopf; das Büro übernimmt im Dialog „Bearbeiten“, auch bei der internen Kostenstelle.
 */
const { chromium } = require('playwright');
const { starte, U, BS } = require('../api/hilfe');

const GROESSEN = [
  { name: 'handy', width: 390, height: 844, mobil: true },
  { name: 'tablet', width: 1180, height: 820, mobil: true },
  { name: 'pc', width: 1440, height: 900, mobil: false }
];
const PITTEN = { lat: 47.7333, lng: 16.1833 };
const nord = (m) => PITTEN.lat + m / 111195;

async function laufe(browser, g) {
  const fehler = [];
  let schritte = 0;
  const pruef = (ok, text) => { schritte++; if (!ok) { fehler.push(`Standort-Lage/${g.name}: ${text}`); console.log(`    ✗ Standort-Lage/${g.name}: ${text}`); } };
  const s = await starte({ test: true });
  try {
    s.db.lauf('UPDATE baustelle SET lat = ?, lng = ? WHERE id = ?', PITTEN.lat, PITTEN.lng, BS.pitten);
    s.db.lauf('UPDATE baustelle SET lat = NULL, lng = NULL WHERE id = ?', BS.kogler);
    const bs = (id) => s.db.eins('SELECT id, lat, lng, name FROM baustelle WHERE id = ?', id);
    const letzte = (id) => s.db.eins('SELECT id, typ, lat, lng, genauigkeit FROM buchung WHERE benutzer_id = ? ORDER BY id DESC LIMIT 1', id);

    /** eigener Browser je Person; window.__pos steuert die Antworten der Ortung ({lat,lng,acc,alter?}, die letzte gilt weiter) */
    async function kontext(id) {
      const name = s.db.eins('SELECT name FROM benutzer WHERE id = ?', id).name;
      const ctx = await browser.newContext({ viewport: { width: g.width, height: g.height }, deviceScaleFactor: process.env.BAUTAG_SHOTS ? 2 : 1, locale: 'de-AT', timezoneId: 'Europe/Vienna', hasTouch: g.mobil, serviceWorkers: 'block' });
      await ctx.clock.install({ time: s.uhr() });
      await ctx.addInitScript(() => {
        window.__pos = []; window.__opt = [];
        const start = Date.now();
        window.__wachen = 0;
        const antwort = (ok, nein) => { const p = window.__pos.length > 1 ? window.__pos.shift() : window.__pos[0]; if (p) ok({ coords: { latitude: p.lat, longitude: p.lng, accuracy: p.acc }, timestamp: p.alter ? start - p.alter : Date.now() }); else nein({ code: 2 }); };
        const geo = {
          getCurrentPosition(ok, nein, o) { window.__opt.push(o); setTimeout(() => antwort(ok, nein), 20); },
          watchPosition(ok, nein) { window.__wachen++; return setInterval(() => antwort(ok, nein), 500); }, // meldet weiter, bis clearWatch
          clearWatch(id) { window.__wachen--; clearInterval(id); },
        };
        Object.defineProperty(Navigator.prototype, 'geolocation', { configurable: true, get: () => geo });
      });
      const page = await ctx.newPage();
      page.setDefaultTimeout(10000);
      const konsole = [];
      page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|net::ERR_/.test(m.text())) konsole.push(m.text().slice(0, 160)); });
      page.on('pageerror', (e) => konsole.push(String(e.message).slice(0, 160)));
      const bereit = () => page.waitForFunction(() => !document.querySelector('#view .view-box > .state .spinner, #root > .state .spinner'));
      const geh = async (h) => { await page.evaluate((x) => { location.hash = x; }, h); await page.waitForFunction((x) => location.hash === x, h); await bereit(); await page.waitForTimeout(250); };
      const pos = (...l) => page.evaluate((x) => { window.__pos = x; window.__opt = []; }, l);
      const text = async (sel) => (await page.locator(sel).first().innerText()).replace(/\s+/g, ' ').trim();
      const layout = async (was) => {
        const r = await page.evaluate(() => { const d = document.documentElement, v = document.getElementById('view'); return [d.scrollWidth - window.innerWidth, v ? v.scrollWidth - v.clientWidth : 0]; });
        pruef(r.every((x) => x <= 1), `${was}: horizontaler Überlauf (${r})`);
      };
      const foto = async (n) => { if (process.env.BAUTAG_SHOTS) await page.screenshot({ path: require('node:path').join(process.env.BAUTAG_SHOTS, `lage-${g.name}-${n}.png`) }); };
      const zeile = async (soll, lage, was) => {
        try { await page.waitForFunction((t) => { const e = document.querySelector('#cc-standort'); return e && !e.hidden && e.textContent.trim() === t; }, soll); } catch (e) { /* unten geprüft */ }
        const e = page.locator('#cc-standort');
        const ist = (await e.textContent()).trim();
        pruef(ist === soll, `${was}: Anzeige „${ist}“ statt „${soll}“`);
        pruef(await e.getAttribute('data-lage') === lage, `${was}: data-lage ${await e.getAttribute('data-lage')} statt ${lage}`);
      };
      await page.goto(s.basis + '/#/login');
      await page.waitForSelector('.login-user');
      await page.fill('#login-suche', name.split(' ')[1]);
      await page.click(`.login-user:has-text("${name}")`);
      await page.waitForSelector('.pin-pad');
      for (const z of '1234') await page.click(`.pin-pad [data-z="${z}"]`);
      await page.click('.pin-pad [data-ok]');
      await page.waitForSelector('#view'); await bereit();
      const zu = async () => { pruef(konsole.length === 0, `${name}: Konsolenfehler: ${konsole.slice(0, 3).join(' | ')}`); await ctx.close(); };
      return { ctx, page, geh, pos, text, layout, foto, zeile, zu };
    }
    const einschalten = (id) => s.db.lauf('UPDATE benutzer SET standort_einwilligung = ? WHERE id = ?', s.uhr().toISOString(), id);
    const punkt = (m, acc, alter) => ({ lat: nord(m), lng: PITTEN.lng, acc, ...(alter ? { alter } : {}) });

    /* ---- 1) Stempeluhr ---- */
    einschalten(U.mitarbeiter);
    s.db.lauf('DELETE FROM buchung WHERE benutzer_id = ? AND zeit >= ?', U.mitarbeiter, '2026-11-11');
    const m = await kontext(U.mitarbeiter);
    const p = m.page;
    await m.geh('#/stempeln');
    const stempel = async (typ, warte) => { await p.click(`[data-stempel="${typ}"]`); if (typ === 'pause_start') await p.click('dialog[open] [data-pause-min="offen"]'); await p.waitForSelector(`.clock-card[data-status="${warte}"]`); s.uhr.plus(1); };
    await p.evaluate((id) => localStorage.setItem('bt_baustelle', id), BS.pitten);
    await p.reload(); await p.waitForSelector('[data-stempel="kommen"]');
    await m.pos(punkt(1000, 29));
    await stempel('kommen', 'arbeit');
    await m.zeile('Standort erfasst · ca. 1,0 km von der Baustelle (Messgenauigkeit ±29 m)', 'weg', 'Kommen 1 km entfernt');
    pruef((await p.evaluate(() => window.__opt[0])).maximumAge === 0, 'Ortung beim Stempeln: maximumAge nicht 0');
    await m.layout('Stempeluhr 1 km'); await m.foto('1km');
    const b1 = letzte(U.mitarbeiter);
    await m.pos(punkt(80, 12));
    await stempel('pause_start', 'pause');
    await m.zeile('Standort erfasst · bei der Baustelle (Messgenauigkeit ±12 m)', 'bei', 'Pause bei der Baustelle');
    await m.foto('bei');
    const b2 = letzte(U.mitarbeiter);
    await m.pos(punkt(500, 800));
    await stempel('pause_ende', 'arbeit');
    await m.zeile('Standort nur ungenau erfasst (Messgenauigkeit ±800 m)', 'ungenau', 'grobe Messung');
    const b3 = letzte(U.mitarbeiter);

    // Stempeluhr bleibt offen, der Polier bucht inzwischen über die Kolonne auf eine andere Baustelle: der Abstand gilt der
    // Baustelle der Buchung (Antwort des Servers), nicht der zuletzt geladenen
    const pol = await s.login(U.polier);
    const kolonne = async (bsId) => { const r = await pol.post('/zeit/kolonne', { typ: 'wechsel', baustelleId: bsId, benutzerIds: [U.mitarbeiter] }); pruef(r.status === 200 && r.daten.ergebnisse[0].ok, `Vorbedingung Kolonne: ${JSON.stringify(r.daten)}`); s.uhr.plus(1); };
    const vorher = s.db.eins('SELECT polier_id FROM baustelle WHERE id = ?', BS.ternitz).polier_id;
    s.db.lauf('UPDATE baustelle SET lat = ?, lng = ?, polier_id = ? WHERE id = ?', nord(11000), PITTEN.lng, U.polier, BS.ternitz); // beide Baustellen gehören zu seiner Partie
    await kolonne(BS.ternitz);
    await m.pos(punkt(11030, 12));
    await stempel('pause_start', 'pause');
    await m.zeile('Standort erfasst · bei der Baustelle (Messgenauigkeit ±12 m)', 'bei', 'Polier hat inzwischen gewechselt');
    await stempel('pause_ende', 'arbeit');
    await m.zeile('Standort erfasst · bei der Baustelle (Messgenauigkeit ±12 m)', 'bei', 'Pause Ende auf der neuen Baustelle');
    await kolonne(BS.pitten);
    s.db.lauf('UPDATE baustelle SET polier_id = ? WHERE id = ?', vorher, BS.ternitz);

    /* ---- 2) alte Position des Geräts ---- */
    await m.pos(punkt(9000, 15, 55000), punkt(9000, 15, 55000), punkt(40, 18));
    await stempel('pause_start', 'pause');
    await m.zeile('Standort erfasst · bei der Baustelle (Messgenauigkeit ±18 m)', 'bei', 'zuerst alte, dann neue Position');
    pruef(Math.abs(letzte(U.mitarbeiter).lat - nord(40)) < 1e-6, `alte Position gespeichert (${JSON.stringify(letzte(U.mitarbeiter))})`);
    await m.pos(punkt(9000, 15, 55000));
    pruef(await p.evaluate(() => window.__wachen) === 0, 'Ortung läuft nach der frischen Position weiter');
    await stempel('pause_ende', 'arbeit');
    pruef((await p.locator('#cc-standort').getAttribute('data-zustand')) === 'laeuft', 'nur alte Position: Anzeige nicht „wird ermittelt“');
    await p.clock.runFor(17000);
    try { await p.waitForSelector('#cc-standort[data-zustand="fehlt"]'); } catch (e) { /* unten geprüft */ }
    pruef(await m.text('#cc-standort') === 'Standort nicht verfügbar', `nur alte Position: Anzeige „${await m.text('#cc-standort')}“`);
    pruef(letzte(U.mitarbeiter).typ === 'pause_ende' && letzte(U.mitarbeiter).lat === null, 'nur alte Position: trotzdem gespeichert');
    pruef(await p.evaluate(() => window.__wachen) === 0, 'Ortung läuft nach dem Zeitlimit weiter');
    // ohne Netz: der Abstand kommt aus der gemerkten Lage
    await m.pos(punkt(2000, 10));
    await m.ctx.setOffline(true);
    await stempel('pause_start', 'pause');
    await m.zeile('Standort erfasst · ca. 2,0 km von der Baustelle (Messgenauigkeit ±10 m) – wird mit der Buchung gesendet', 'weg', 'ohne Netz');
    await m.layout('Stempeluhr ohne Netz');
    pruef((await p.evaluate((id) => JSON.parse(localStorage.getItem('bt_baustellen')).find((x) => x.id === id), BS.pitten)).lat === PITTEN.lat, 'ohne Netz: Lage der Baustelle nicht am Gerät gemerkt');
    // Baustellen noch aus der Vorversion gemerkt (ohne Lage-Felder): kein falsches „Lage nicht eingetragen“
    await p.evaluate(() => localStorage.setItem('bt_baustellen', JSON.stringify(JSON.parse(localStorage.getItem('bt_baustellen')).map(({ lat, lng, ...x }) => x)))); // eslint-disable-line no-unused-vars
    await m.geh('#/mehr'); await m.geh('#/stempeln');
    await stempel('pause_ende', 'arbeit');
    await m.zeile('Standort erfasst (Messgenauigkeit ±10 m) – wird mit der Buchung gesendet', 'ohne', 'ohne Netz, Lage unbekannt');
    await m.ctx.setOffline(false);
    // Mitarbeiter: kein Zugang zur Baustelle, also auch kein Knopf
    await m.geh('#/mehr');
    pruef((await m.text('#standort-zeile')).includes('wie weit du von der Baustelle weg warst'), 'Mehr: Text nennt den Abstand nicht');
    await m.zu();

    // Baustelle ohne eingetragene Lage
    einschalten(6);
    s.db.lauf('DELETE FROM buchung WHERE benutzer_id = 6 AND zeit >= ?', '2026-11-11');
    s.db.lauf('UPDATE benutzer SET baustelle_id = ? WHERE id = 6', BS.kogler);
    const o = await kontext(6);
    await o.page.evaluate((id) => localStorage.setItem('bt_baustelle', id), BS.kogler);
    await o.geh('#/stempeln'); await o.page.waitForSelector('[data-stempel="kommen"]');
    await o.pos(punkt(0, 14));
    await o.page.click('[data-stempel="kommen"]');
    await o.zeile('Standort erfasst (Messgenauigkeit ±14 m) · Abstand unbekannt, Lage der Baustelle nicht eingetragen', 'ohne', 'Baustelle ohne Lage');
    await o.layout('Stempeluhr ohne Lage');
    await o.zu();

    /* ---- Büro sieht dasselbe ---- */
    const b = await kontext(U.buero);
    await b.geh(`#/korrektur?benutzerId=${U.mitarbeiter}`);
    await b.page.waitForSelector('#k-liste [data-buchung]');
    for (const [x, soll, lage] of [[b1, '1,0 km von der Baustelle (Genauigkeit ±29 m) · Karte', 'weg'], [b2, 'bei der Baustelle (80 m entfernt, Genauigkeit ±12 m) · Karte', 'bei'], [b3, 'Messung ungenau (±800 m) – etwa 500 m von der Baustelle · Karte', 'ungenau']]) {
      const z = b.page.locator(`#k-liste [data-buchung="${x.id}"] .korr-ort`);
      const ist = (await z.innerText()).replace(/\s+/g, ' ').trim();
      pruef(ist === soll && await z.getAttribute('data-lage') === lage, `Büro: „${ist}“ statt „${soll}“`);
    }
    await b.page.locator(`#k-liste [data-buchung="${b2.id}"]`).scrollIntoViewIfNeeded();
    // kein zerbrochenes Wort wie „We-chsel“: das erste Wort jeder Zeile steht in einer Zeile (auch ohne Standort)
    const bruch = await b.page.evaluate(() => [...document.querySelectorAll('li[data-buchung] .grow')].map((e) => {
      const w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode()) && !n.textContent.trim());
      const t = n.textContent, i = t.search(/\S/), r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + t.slice(i).split(/\s/)[0].length);
      return { wort: r.toString(), zeilen: new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size };
    }));
    pruef(bruch.some((x) => /wechsel/i.test(x.wort)) && bruch.every((x) => x.zeilen === 1), `Büro: Wort zerbrochen ${JSON.stringify(bruch.filter((x) => x.zeilen !== 1))} (${bruch.length} Zeilen)`);
    await b.layout('Korrektur'); await b.foto('buero');

    /* ---- 3) Lage der Baustelle ---- */
    const eigene = s.db.eins("SELECT id FROM baustelle WHERE polier_id = ? AND intern = 0 AND status = 'aktiv'", U.polier).id;
    const fremde = s.db.eins("SELECT id FROM baustelle WHERE polier_id IS NOT ? AND intern = 0 AND status = 'aktiv' AND id IS NOT (SELECT baustelle_id FROM benutzer WHERE id = ?)", U.polier, U.polier).id;
    s.db.lauf('UPDATE baustelle SET lat = ?, lng = ? WHERE id = ?', PITTEN.lat, PITTEN.lng, eigene);
    const q = await kontext(U.polier);
    await q.geh(`#/baustelle/${fremde}`);
    pruef(await q.page.locator('[data-akt="lage"]').count() === 0, 'Polier: Knopf auf fremder Baustelle');
    await q.geh(`#/baustelle/${eigene}`);
    const knopf = q.page.locator('[data-akt="lage"]');
    pruef(await knopf.count() === 1 && await q.page.locator('[data-akt="stamm"]').count() === 0, 'Polier: Knopf „Aktuellen Standort übernehmen“ fehlt (oder „Bearbeiten“ sichtbar)');
    // Knopf und „Karte“: Text ganz im Knopf, nichts überdeckt, Tippfläche ≥ 44 px – auch am schmalen Handy
    const lesbar = async (was) => {
      await knopf.scrollIntoViewIfNeeded();
      const r = await q.page.evaluate(() => {
        const k = document.querySelector('[data-akt="lage"]'), a = document.querySelector('[data-lage-karte]'), b = k.getBoundingClientRect(), x = a.getBoundingClientRect();
        const t = document.createRange(); t.selectNodeContents(k); const i = t.getBoundingClientRect();
        const oben = document.elementFromPoint(x.left + x.width / 2, x.top + x.height / 2), tx = document.createRange(); tx.selectNodeContents(a); const ax = tx.getBoundingClientRect();
        return { h: b.height, karteH: x.height, raus: Math.max(b.top - i.top, i.bottom - b.bottom, b.left - i.left, i.right - b.right), karteFrei: oben === a && ax.bottom <= b.top, wort: k.textContent.trim() };
      });
      pruef(r.raus <= 0 && r.karteFrei && r.wort === 'Aktuellen Standort übernehmen', `${was}: Knopf/Karte überdeckt oder Text ragt heraus (${JSON.stringify(r)})`);
      if (g.mobil) pruef(r.h >= 44 && r.karteH >= 40, `${was}: Tippfläche zu klein (${JSON.stringify(r)})`);
    };
    await lesbar('Polier');
    if (g.name === 'handy') { await q.page.setViewportSize({ width: 360, height: 740 }); await q.page.waitForTimeout(150); await lesbar('Polier 360 px'); await q.layout('Baustelle 360 px'); await q.foto('polier-360'); await q.page.setViewportSize({ width: g.width, height: g.height }); }
    await q.foto('polier-knopf');
    await q.pos(punkt(400, 350));
    await knopf.click();
    await q.page.waitForSelector('.toast:has-text("zu ungenau (±350 m)")').then(() => pruef(true, ''), () => pruef(false, 'Polier: grobe Messung nicht abgelehnt'));
    pruef(await q.page.locator('dialog[open]').count() === 0 && bs(eigene).lat === PITTEN.lat, 'Polier: grobe Messung übernommen');
    await q.pos(punkt(400, 8));
    await knopf.click();
    await q.page.waitForSelector('dialog[open] [data-ok]');
    const dlg = await q.text('dialog[open]');
    pruef(dlg.includes('±8 m') && dlg.includes('ist 400 m entfernt und wird ersetzt'), `Polier: Rückfrage „${dlg}“`);
    await q.foto('polier-dialog');
    await q.page.click('dialog[open] .dlg-foot [data-zu]');
    await q.page.waitForTimeout(200);
    pruef(bs(eigene).lat === PITTEN.lat, 'Polier: Abbrechen speichert trotzdem');
    await knopf.click();
    await q.page.click('dialog[open] [data-ok]');
    await q.page.waitForFunction((t) => { const e = document.querySelector('[data-koordinaten]'); return !!e && e.textContent.includes(t); }, String(Number(nord(400).toFixed(6))).replace('.', ',')).then(() => pruef(true, ''), () => pruef(false, 'Polier: neue Lage nicht angezeigt'));
    pruef(Math.abs(bs(eigene).lat - nord(400)) < 1e-6, `Polier: Lage nicht gespeichert (${JSON.stringify(bs(eigene))})`);
    pruef(/openstreetmap\.org/.test(await q.page.locator('[data-lage-karte]').getAttribute('href')), 'Polier: Link „Karte“ zur Lage fehlt');
    await q.layout('Baustelle Polier'); await q.foto('polier-baustelle');
    await q.zu();

    // Büro: im Dialog „Bearbeiten“, auch bei der internen Kostenstelle „Büro“
    const intern = s.db.eins("SELECT id FROM baustelle WHERE intern = 1 AND status = 'aktiv' ORDER BY id").id;
    for (const [id, m2] of [[fremde, 50], [intern, 700]]) {
      await b.geh(`#/baustelle/${id}`);
      await b.page.click('[data-akt="stamm"]');
      await b.page.waitForSelector('dialog[open] #bs-lage');
      pruef(await b.page.locator('#bs-lage').isVisible() && (await b.text('#bs-lage legend')) === (id === intern ? 'Lage (für den Standort beim Stempeln)' : 'Lage (für Wetter und Standort)'), `Büro: Feld „Lage“ fehlt (${id})`);
      pruef((await b.text('#bs-lage')).includes('das Wetter') === (id !== intern), `Büro: Text zum Wetter falsch (${id})`);
      await b.pos(punkt(m2, 9));
      await b.page.click('#bs-lage-hier');
      await b.page.waitForSelector('#bs-lage-info:has-text("Übernommen (Genauigkeit ±9 m)")');
      if (id === fremde) { await b.page.locator('#bs-lage').scrollIntoViewIfNeeded(); await b.foto('buero-dialog'); }
      await b.page.click('dialog[open] [type="submit"]');
      await b.page.waitForSelector('dialog[open]', { state: 'detached' });
      pruef(Math.abs(bs(id).lat - nord(m2)) < 1e-6 && Math.abs(bs(id).lng - PITTEN.lng) < 1e-6, `Büro: Lage nicht gespeichert (${JSON.stringify(bs(id))})`);
    }
    await b.zu();
  } finally { await s.stop(); }
  return { fehler, schritte };
}

module.exports = { laufe, GROESSEN };

if (require.main === module) {
  (async () => {
    const browser = await chromium.launch();
    let gesamt = 0;
    for (const g of GROESSEN.filter((x) => !process.env.E2E_NUR || process.env.E2E_NUR.split(',').includes(x.name))) {
      console.log(`\n▶ Standort-Lage ${g.name} (${g.width}×${g.height})`);
      const r = await laufe(browser, g);
      gesamt += r.fehler.length;
      console.log(`${r.fehler.length ? '✗' : '✓'} ${g.name}: ${r.schritte - r.fehler.length}/${r.schritte} Prüfungen bestanden`);
    }
    await browser.close();
    process.exit(gesamt ? 1 : 0);
  })().catch((e) => { console.error(e); process.exit(2); });
}
