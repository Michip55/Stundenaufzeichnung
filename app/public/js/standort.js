// BauTag – Standort beim Stempeln (API.md 15.30): reine Rechenhilfen ohne Browser-Abhängigkeit (auch unter Node getestet).
// Geortet wird nur über ortHolen(): beim Stempeln, beim Einschalten in „Mehr“ und mit „Aktuellen Standort übernehmen“ (Baustelle).

/** Höchstens so weit (Meter) gilt eine Stempelung als „bei der Baustelle“ (Inhaber: 300 m). 15.40: eine Messung, die selbst
 * ungenauer ist, erweitert den Kreis nicht mehr – sie gilt als „ungenau“. */
export const NAHE_M = 300;

const gueltig = (lat, lng) => typeof lat === 'number' && typeof lng === 'number' && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;

/** Entfernung zweier Punkte in Metern (Haversine, Erdradius 6 371 km); null bei fehlenden/ungültigen Koordinaten */
export function entfernungM(a, b) {
  if (!a || !b || !gueltig(a.lat, a.lng) || !gueltig(b.lat, b.lng)) return null;
  const r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** „850 m“, „3,2 km“, „12 km“ (österreichische Schreibweise) */
export function entfernungText(m) {
  if (typeof m !== 'number' || !Number.isFinite(m) || m < 0) return '';
  const r = Math.round(m / 10) * 10;
  if (r < 1000) return `${Math.max(10, r)} m`;
  const km = m / 1000;
  return km < 10 ? `${km.toFixed(1).replace('.', ',')} km` : `${Math.round(km)} km`;
}

/** Genauigkeit „±25 m“, ab 1 km „±2,5 km“ (gerundet, ohne Angabe leer) – das ist die Messunsicherheit, nie der Abstand zur Baustelle */
export const genauText = (g) => (typeof g === 'number' && Number.isFinite(g) && g >= 0 ? `±${g < 999.5 ? `${Math.round(g)} m` : entfernungText(g)}` : '');

/**
 * Lage einer Stempelung zur Baustelle:
 *  - `ungenau` – Messung ungenauer als 300 m, und die Person könnte trotzdem bei der Baustelle sein → „Messung ungenau“
 *  - `bei`     – Entfernung ≤ 300 m → „bei der Baustelle“
 *  - `weg`     – sonst „3,2 km von der Baustelle“ (nie „300 m …“: knapp darüber wird auf 310 m aufgerundet)
 *  - `ohne`    – Baustelle ohne Koordinaten (oder unbekannt) → nur „Standort“
 * @returns {{art:'bei'|'weg'|'ungenau'|'ohne', meter:number|null, text:string}|null} null = kein (gültiger) Standort
 */
export function standortLage(standort, baustelle) {
  if (!standort || !gueltig(standort.lat, standort.lng)) return null;
  const m = baustelle && baustelle.lat != null && baustelle.lng != null ? entfernungM(standort, { lat: Number(baustelle.lat), lng: Number(baustelle.lng) }) : null;
  if (m === null) return { art: 'ohne', meter: null, text: 'Standort' };
  const g = typeof standort.genauigkeit === 'number' && Number.isFinite(standort.genauigkeit) ? standort.genauigkeit : 0;
  if (g > NAHE_M && m <= NAHE_M + g) return { art: 'ungenau', meter: Math.round(m), text: 'Messung ungenau' };
  if (m <= NAHE_M) return { art: 'bei', meter: Math.round(m), text: 'bei der Baustelle' };
  return { art: 'weg', meter: Math.round(m), text: `${entfernungText(Math.max(m, NAHE_M + 5))} von der Baustelle` };
}

/** 15.40: Zeile im Büro („Zeiten korrigieren“): Lage immer mit Abstand und Genauigkeit – `{art, text}` oder null (kein Standort) */
export function lageImBuero(standort, baustelle) {
  const l = standortLage(standort, baustelle);
  if (!l) return null;
  const g = genauText(standort.genauigkeit);
  const genau = g ? `Genauigkeit ${g}` : '';
  if (l.art === 'bei') return { art: l.art, text: `bei der Baustelle (${[`${entfernungText(l.meter)} entfernt`, genau].filter(Boolean).join(', ')})` };
  if (l.art === 'ungenau') return { art: l.art, text: `Messung ungenau (${g}) – etwa ${entfernungText(l.meter)} von der Baustelle` };
  return { art: l.art, text: `${l.text}${genau ? ` (${genau})` : ''}${l.art === 'ohne' && baustelle ? ' – Lage der Baustelle nicht eingetragen' : ''}` };
}

/** 15.40: Zeile in der Stempeluhr – sagt zuerst, wo man war, und nennt „±… m“ ausdrücklich Messgenauigkeit */
export function lageBeimStempeln(standort, baustelle) {
  const l = standortLage(standort, baustelle);
  const g = genauText(standort && standort.genauigkeit);
  const genau = g ? ` (Messgenauigkeit ${g})` : '';
  if (!l) return { art: 'ohne', text: `Standort erfasst${genau}` };
  if (l.art === 'bei') return { art: l.art, text: `Standort erfasst · bei der Baustelle${genau}` };
  if (l.art === 'weg') return { art: l.art, text: `Standort erfasst · ca. ${l.text}${genau}` };
  if (l.art === 'ungenau') return { art: l.art, text: `Standort nur ungenau erfasst${genau}` };
  return { art: l.art, text: `Standort erfasst${genau}${baustelle ? ' · Abstand unbekannt, Lage der Baustelle nicht eingetragen' : ''}` };
}

/** Link zur Karte (OpenStreetMap, Zoomstufe 17) – öffnet nur die Karte, sendet nichts an BauTag */
export function kartenLink(standort) {
  if (!standort || !gueltig(standort.lat, standort.lng)) return '';
  const la = Number(standort.lat.toFixed(6)), ln = Number(standort.lng.toFixed(6));
  return `https://www.openstreetmap.org/?mlat=${la}&mlon=${ln}#map=17/${la}/${ln}`;
}

/** 15.40: Älter als das (ms, gemessen beim Aufruf) gilt eine Position des Geräts als alt */
export const FRISCH_MS = 10000;

/**
 * Einmalige Ortung (nur beim Aufruf – keine laufende Ortung). Ergebnis `{standort:{lat,lng,genauigkeit}}` oder
 * `{fehler:'verweigert'|'zeit'|'aus'|'fehlt'}` (verweigert = das Gerät erlaubt keinen Zugriff; fehlt = keine Ortung im Browser).
 * 15.40: immer eine frische Position (`maximumAge` 0). Liefert das Gerät trotzdem eine gemerkte alte (Zeitstempel älter als
 * `maxAlter`), wird höchstens noch `timeout` lang auf die erste neuere gewartet (`watchPosition`, danach sofort beendet – neu
 * zu fragen würde die Ortung am iPhone jedes Mal von vorn beginnen); kommt keine → `zeit` (lieber kein Standort als ein alter).
 * Ein neuerer Zeitstempel gilt auch dann, wenn die Uhr des Geräts falsch geht. `maxAlter: Infinity` prüft nicht.
 * `reserveMs`: Sicherheitsnetz, falls der Browser nie antwortet (z. B. die Erlaubnis-Frage bleibt offen).
 */
export function ortHolen({ timeout = 15000, maximumAge = 0, maxAlter = FRISCH_MS, reserveMs = 20000 } = {}) {
  const g = typeof navigator !== 'undefined' && navigator.geolocation;
  if (!g) return Promise.resolve({ fehler: 'fehlt' });
  return new Promise((fertig) => {
    let erledigt = false;
    let t = null, t2 = null;
    let wache = null; // watchPosition, nur solange auf eine neuere Position gewartet wird
    const start = Date.now();
    const optionen = { enableHighAccuracy: true, timeout, maximumAge };
    const wacheAus = () => { if (wache !== null) { g.clearWatch(wache); wache = null; } };
    const ende = (x) => { if (erledigt) return; erledigt = true; clearTimeout(t); clearTimeout(t2); wacheAus(); fertig(x); };
    const nehmen = (p) => ende({ standort: { lat: p.coords.latitude, lng: p.coords.longitude, genauigkeit: Math.min(100000, Math.max(0, Math.round(Number(p.coords.accuracy) || 0))) } });
    const fehlschlag = (e) => ende({ fehler: e && e.code === 1 ? 'verweigert' : e && e.code === 3 ? 'zeit' : 'aus' });
    const alt = (p) => { const z = Number(p.timestamp); return Number.isFinite(z) && z > 0 && z < start - maxAlter ? z : null; };
    t = setTimeout(() => ende({ fehler: 'zeit' }), timeout + reserveMs);
    try {
      g.getCurrentPosition((p) => {
        const erste = alt(p);
        if (erste === null) { nehmen(p); return; }
        if (erledigt) return;
        t2 = setTimeout(() => ende({ fehler: 'zeit' }), timeout);
        try {
          const id = g.watchPosition(
            (n) => { const z = alt(n); if (z === null || z > erste) nehmen(n); },
            (e) => { if (e && e.code === 1) fehlschlag(e); }, // vorübergehend ohne Empfang: bis zum Ablauf weiter warten
            optionen,
          );
          if (erledigt) g.clearWatch(id); else wache = id;
        } catch (e) { ende({ fehler: 'aus' }); }
      }, fehlschlag, optionen);
    } catch (e) { ende({ fehler: 'aus' }); }
  });
}

/** Stand der Erlaubnis im Gerät: 'granted' | 'denied' | 'prompt' | null (unbekannt) – fragt nichts ab */
export async function ortErlaubnis() {
  try {
    if (typeof navigator === 'undefined' || !navigator.permissions || !navigator.permissions.query) return null;
    return (await navigator.permissions.query({ name: 'geolocation' })).state || null;
  } catch (e) { return null; }
}
