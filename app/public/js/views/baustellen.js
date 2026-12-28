// Baustellen: Liste und Detail (Stammdaten, Auftragssumme, Nachträge, Budget-Schwellen und Empfänger).
import { get, post, put, del } from '../api.js';
import { ic, esc, fmt, parseZahl, geldFelder, geldWert, starkOk, leer, banner, dialog, bestaetigen, toast, kalkChip, rolleText, wieBuero, istIntern, speicher, $, $$ } from '../ui.js';
import { PHASEN, phaseVon, phaseText, phaseChip, lebenslaufHtml, abschlussHtml, lebenslaufBinden, tafelHtml, tafelBinden } from './lebenslauf.js';
import { dokumenteTab } from './dokumente.js';
import { rechnungenTab } from './rechnungen.js';
import { importAssistent } from './import.js';
import { ortHolen, genauText, entfernungM, entfernungText, kartenLink } from '../standort.js';

const STATUS = { geplant: ['Geplant', 'st-blue'], aktiv: ['Aktiv', 'st-green'], abgeschlossen: ['Abgeschlossen', 'st-grey'] };
const stChip = (s) => { const [t, c] = STATUS[s] || [s || '–', 'st-grey']; return `<span class="chip ${c}">${esc(t)}</span>`; };

// C-08: veralteter Stand → nichts überschreiben, Neu-Laden anbieten
function konfliktText(err, x, ctx, d) {
  if (x.status === 409 && x.daten && x.daten.version != null) {
    err.dataset.konflikt = '1';
    err.innerHTML = 'Inzwischen von jemand anderem geändert – Ihre Eingabe wurde nicht gespeichert. <button type="button" class="btn ghost sm" data-konflikt-laden>Neu laden</button>';
    err.querySelector('[data-konflikt-laden]').addEventListener('click', () => { if (d) d.zu(); ctx.neuLaden(); });
  } else err.textContent = x.message;
}
/* 15.40: „Aktuellen Standort übernehmen“ – Lage der Baustelle mit einem Tipp vor Ort eintragen (Büro und Polier der Baustelle) */
const LAGE_MAX_M = 100; // ungenauer als das wird nicht als Lage übernommen
async function lageMessen() {
  const r = await ortHolen({ reserveMs: 60000 });
  if (!r.standort) return { fehler: r.fehler === 'verweigert' ? 'Das Gerät erlaubt BauTag keinen Zugriff auf den Standort. Bitte in den Einstellungen des Geräts freigeben.' : r.fehler === 'fehlt' ? 'Dieses Gerät kann keinen Standort bestimmen.' : 'Der Standort ließ sich gerade nicht bestimmen. Bitte im Freien noch einmal versuchen.' };
  const s = r.standort;
  if (s.genauigkeit > LAGE_MAX_M) return { fehler: `Die Messung ist zu ungenau (${genauText(s.genauigkeit)}). Bitte im Freien noch einmal versuchen.` };
  if (s.lat < 45 || s.lat > 50 || s.lng < 8 || s.lng > 18) return { fehler: 'Der gemessene Standort liegt nicht in Österreich.' };
  return { lat: Number(s.lat.toFixed(6)), lng: Number(s.lng.toFixed(6)), genauigkeit: s.genauigkeit };
}
const lageTitel = (intern) => (intern ? 'Lage (für den Standort beim Stempeln)' : 'Lage (für Wetter und Standort)');
const lageZweck = (intern) => (intern ? 'Danach richtet sich der Abstand beim Stempeln.' : 'Danach richten sich das Wetter und der Abstand beim Stempeln.');
const gradText = (x) => String(x).replace('.', ',');
function stammDialog(ctx, leute, b) {
  const wahl = (feld, rollen) => `<select class="input lg" name="${feld}"><option value="">– niemand –</option>${leute.filter((m) => rollen.includes(m.rolle) && m.aktiv !== false && m.aktiv !== 0).map((m) => `<option value="${m.id}" ${b && b[feld] === m.id ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select>`;
  const d = dialog({ titel: b ? 'Baustelle bearbeiten' : 'Neue Baustelle', breit: true, inhalt: `<form id="bsf" class="form-grid">
    <label class="field"><span class="field-label">Kostenstelle (KST)</span><input class="input lg" name="kst" required maxlength="20" value="${esc((b && b.kst) || '')}" placeholder="z. B. 26-050"></label>
    ${b && b.phase ? `<div class="field"><span class="field-label">Status</span><output class="input lg ro">${esc(phaseText(b.phase))} – Änderung über „Status des Bauvorhabens“</output></div>` : `<label class="field"><span class="field-label">Status</span><select class="input lg" name="status">${Object.entries(STATUS).filter(([k]) => b || k !== 'abgeschlossen').map(([k, [t]]) => `<option value="${k}" ${(b ? b.status : 'aktiv') === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`}
    <label class="switch-row flat full" id="bs-intern-zeile"><span><b>Interne Kostenstelle</b><small>Zum Beispiel Büro, Werkstatt/Bauhof oder Kieswerk/Grube: nur zum Stempeln und für den Lohn – ohne Nachkalkulation, Rechnungen, Planer und Bautagesberichte.</small></span><input type="checkbox" class="vh" name="intern" ${b && istIntern(b) ? 'checked' : ''}><span class="switch" aria-hidden="true"></span></label>
    <label class="field full"><span class="field-label" data-name-label>Bauvorhaben / Name</span><input class="input lg" name="name" required maxlength="120" value="${esc((b && b.name) || '')}"></label>
    <label class="field full" data-nur-bs><span class="field-label">Auftraggeber</span><input class="input lg" name="auftraggeber" maxlength="120" value="${esc((b && b.auftraggeber) || '')}"></label>
    <label class="field full"><span class="field-label">Adresse der Baustelle</span><input class="input lg" name="adresse" maxlength="160" value="${esc((b && b.adresse) || '')}"></label>
    <label class="field" data-nur-bs><span class="field-label">Polier</span>${wahl('polierId', ['polier'])}</label>
    <label class="field" data-nur-bs><span class="field-label">Bauleiter</span>${wahl('bauleiterId', ['bauleiter', 'gf'])}</label>
    <fieldset class="field full" id="bs-lage"><legend class="field-label" data-lage-titel>Lage (für Wetter und Standort)</legend><div class="form-grid">
      <label class="field"><span class="field-label">Breitengrad (lat)</span><input class="input lg num" name="lat" inputmode="decimal" value="${b && b.lat != null ? String(b.lat).replace('.', ',') : ''}" placeholder="z. B. 47,7333"></label>
      <label class="field"><span class="field-label">Längengrad (lng)</span><input class="input lg num" name="lng" inputmode="decimal" value="${b && b.lng != null ? String(b.lng).replace('.', ',') : ''}" placeholder="z. B. 16,1500"></label></div>
      <small class="muted">Dezimalgrad, z. B. aus der Karte am Handy (Punkt lange drücken). <span data-lage-text></span></small>
      <button type="button" class="btn ghost" id="bs-lage-hier">${ic('pin')}Aktuellen Standort übernehmen</button><small class="muted" id="bs-lage-info" role="status">Nur, wenn Sie gerade auf der Baustelle stehen.</small></fieldset>
    <label class="field full" data-nur-bs><span class="field-label">E-Mail des Auftraggebers (für den Bautagesbericht)</span><input class="input lg" name="agEmail" maxlength="300" value="${esc((b && b.agEmail) || '')}" placeholder="name@auftraggeber.at, weitere mit Komma"></label>
    <label class="switch-row flat full" data-nur-bs><span><b>Unterschriebene Berichte automatisch senden</b><small>Als PDF ohne Preise – nur wenn der E-Mail-Versand eingerichtet ist.</small></span><input type="checkbox" class="vh" name="berichtMail" ${!b || b.berichtMail !== false ? 'checked' : ''}><span class="switch" aria-hidden="true"></span></label>
    <p class="form-err full" role="alert" hidden></p></form>`,
    fuss: '<button class="btn ghost" type="button" data-zu>Abbrechen</button><button class="btn primary" type="submit" form="bsf">Speichern</button>' });
  // 12.25: bei einer internen Kostenstelle entfallen die Felder des Bauvorhabens
  const internFeld = $('[name="intern"]', d.el);
  const artZeigen = () => { const i = internFeld.checked; $$('[data-nur-bs]', d.el).forEach((x) => { x.hidden = i; }); $('[data-name-label]', d.el).textContent = i ? 'Bezeichnung' : 'Bauvorhaben / Name'; d.el.querySelector('[name="kst"]').placeholder = i ? 'z. B. 90-010' : 'z. B. 26-050';
    $('[data-lage-titel]', d.el).textContent = lageTitel(i); $('[data-lage-text]', d.el).textContent = `${lageZweck(i)} Leer = ${i ? 'kein Abstand' : 'kein Wetter und kein Abstand'}.`; }; // intern: kein Wetter (12.25)
  internFeld.addEventListener('change', artZeigen); artZeigen();
  $('#bs-lage-hier', d.el).addEventListener('click', async (e) => {
    const k = e.currentTarget, info = $('#bs-lage-info', d.el);
    k.disabled = true; info.textContent = 'Standort wird ermittelt …';
    const r = await lageMessen();
    k.disabled = false;
    if (r.fehler) { info.textContent = r.fehler; return; }
    d.el.querySelector('[name="lat"]').value = gradText(r.lat); d.el.querySelector('[name="lng"]').value = gradText(r.lng);
    info.textContent = `Übernommen (Genauigkeit ${genauText(r.genauigkeit)}). Bitte noch speichern.`;
  });
  $('#bsf', d.el).addEventListener('submit', async (e) => {
    e.preventDefault(); const f = new FormData(e.target);
    const intern = f.get('intern') === 'on';
    if (b && intern && !istIntern(b) && !(await bestaetigen('Zur internen Kostenstelle machen?', 'Die Baustelle verschwindet aus Nachkalkulation, Rechnungen, Planer, Zeitplan und Bautagesberichten. Gestempelte Zeiten bleiben erhalten.', 'Umstellen'))) return;
    const body = { intern, kst: f.get('kst').trim(), name: f.get('name').trim(), auftraggeber: f.get('auftraggeber').trim(), adresse: f.get('adresse').trim(), ...(f.get('status') ? { status: f.get('status') } : {}), polierId: f.get('polierId') ? Number(f.get('polierId')) : null, bauleiterId: f.get('bauleiterId') ? Number(f.get('bauleiterId')) : null };
    // Koordinaten: Dezimalgrad mit Komma oder Punkt; leer = unbekannt
    const grad = (k) => { const roh = String(f.get(k) || '').trim().replace(',', '.'); return roh === '' ? null : Number(roh); };
    body.lat = grad('lat'); body.lng = grad('lng');
    if ((body.lat === null) !== (body.lng === null) || Number.isNaN(body.lat) || Number.isNaN(body.lng) || (body.lat !== null && (body.lat < 45 || body.lat > 50 || body.lng < 8 || body.lng > 18))) {
      const err = $('.form-err', d.el); err.hidden = false; err.textContent = 'Koordinaten bitte beide eintragen, als Dezimalgrad in Österreich (lat 45–50, lng 8–18) – oder beide leer lassen.'; return;
    }
    body.agEmail = String(f.get('agEmail') || '').trim(); body.berichtMail = f.get('berichtMail') === 'on';
    try {
      const neu = b ? await put(`/baustellen/${b.id}`, { ...body, version: b.version }) : await post('/baustellen', body);
      d.zu(); toast(intern ? 'Kostenstelle gespeichert.' : 'Baustelle gespeichert.');
      if (!b && neu && neu.id) location.hash = `#/baustelle/${neu.id}`; else ctx.neuLaden();
    } catch (x) { const err = $('.form-err', d.el); err.hidden = false; konfliktText(err, x, ctx, d); }
  });
}

// Budget-Balken der Baustellenkarte: gleiche Schwellen wie bisher (ab 80 % orange, ab 100 % rot).
const budKlasse = (b) => (b.budgetVerbrauchProzent >= 100 ? 'red' : b.budgetVerbrauchProzent >= 80 ? 'amber' : '');
// Nr. 41: Wort vor der Prozentzeile, damit „über Budget“ nicht nur an der Farbe hängt. Es folgt derselben Klasse wie der
// Balken, Wort und Farbe widersprechen sich also nie (b.budgetStatus kann „kritisch“ schon unter 100 % sein).
const budWort = (b) => { const k = budKlasse(b); return k ? `<b class="bud-wort ${k}">${k === 'red' ? 'Über Budget' : 'Budget-Warnung'}</b> · ` : ''; };

export async function baustellen(el, ctx) {
  // 12.25: interne Kostenstellen (Büro, Werkstatt …) sind keine Bauvorhaben – eigene Gruppe darunter, nur für Büro/Bauleiter/GF
  let interne = [];
  const teile = (alle) => { interne = alle.filter(istIntern); return alle.filter((b) => !istIntern(b)); };
  let liste = teile(await get('/baustellen'));
  const darf = ctx.kann('stammdaten');
  const zeigtInterne = darf || wieBuero(ctx.ich.benutzer.rolle); // rolle-ok: nur Gruppierung der Anzeige (Büro = Bauleiter = GF); die Daten liefert der Server nach Rechten
  const LAUFEND = ['angebot', 'geplant', 'in_arbeit', 'pausiert', 'fertiggestellt', 'abgenommen'];
  let filter = PHASEN[ctx.query.get('phase')] ? ctx.query.get('phase') : 'laufend';
  let ansicht = speicher.lies('bt_bs_ansicht') === 'tafel' ? 'tafel' : 'liste';
  const karte = (b) => `<a class="card pad site-card" href="#/baustelle/${b.id}" data-bs="${b.id}">
        <div class="kc-h"><div><small>${esc(b.kst || '')}</small><b>${esc(b.name)}</b></div>${phaseChip(phaseVon(b))}</div>
        <p class="muted sm">${esc(b.auftraggeber || '')}</p><p class="muted sm">${ic('pin', 'xs')} ${esc(b.adresse || '–')}</p>
        ${b.fertigmeldung ? '<p><span class="chip xs st-blue">Fertigstellung gemeldet</span></p>' : ''}
        ${b.budgetVerbrauchProzent != null ? `<div class="site-bud"><span class="meter"><i data-st="width:${Math.min(100, b.budgetVerbrauchProzent)}%" class="${budKlasse(b)}"></i></span><small>${budWort(b)}Budget ${fmt.pct(b.budgetVerbrauchProzent)}${b.leistungsstandProzent != null ? ' · Leistung ' + fmt.pct(b.leistungsstandProzent) : ''}</small></div>` : ''}
      </a>`;
  function zeichne() {
    const n = (p) => liste.filter((b) => phaseVon(b) === p).length;
    const sicht = liste.filter((b) => (filter === 'alle' ? true : filter === 'laufend' ? LAUFEND.includes(phaseVon(b)) : phaseVon(b) === filter));
    const chips = [['laufend', 'Laufend', liste.filter((b) => LAUFEND.includes(phaseVon(b))).length], ...Object.keys(PHASEN).filter((p) => p !== 'archiviert' && n(p)).map((p) => [p, phaseText(p), n(p)]), ['alle', 'Alle', liste.length]];
    el.innerHTML = `<div class="page${ansicht === 'tafel' ? ' breit' : ''}">
      <div class="toolbar wrap"><div class="chip-row" role="group" aria-label="Status" id="bs-filter">${chips.map(([k, t, z]) => `<button type="button" class="chip-btn${filter === k ? ' on' : ''}" data-filter="${k}" aria-pressed="${filter === k}">${esc(t)} <span>${z}</span></button>`).join('')}</div><span class="grow"></span>
        <div class="tabs klein" role="tablist" aria-label="Darstellung"><button type="button" role="tab" aria-selected="${ansicht === 'liste'}" class="${ansicht === 'liste' ? 'on' : ''}" data-ansicht="liste">${ic('grid')}Liste</button><button type="button" role="tab" aria-selected="${ansicht === 'tafel'}" class="${ansicht === 'tafel' ? 'on' : ''}" data-ansicht="tafel">${ic('board')}Tafel</button></div>
        <a class="btn ghost" id="zum-archiv" href="#/baustellen/archiv">Abgeschlossene Bauvorhaben</a>${darf ? `<button type="button" class="btn primary" id="neu">${ic('plus')}Neue Baustelle</button>` : ''}</div>
      ${ansicht === 'tafel' ? tafelHtml(liste, ctx) : sicht.length ? `<div class="site-cards">${sicht.map(karte).join('')}</div>` : `<div class="card">${leer('Keine Baustellen für diesen Filter.', 'pin')}</div>`}
      ${zeigtInterne && interne.length ? `<section class="card" id="kst-intern" aria-labelledby="h-kst-intern"><div class="card-h pad-h"><h3 id="h-kst-intern">Interne Kostenstellen <span class="count">${interne.length}</span></h3></div>
        <p class="pad-s muted sm">Zum Stempeln und für den Lohn (z. B. Büro, Werkstatt, Grube) – ohne Nachkalkulation, Rechnungen und Planer.</p>
        <ul class="plain rows">${interne.map((b) => `<li data-kst-intern="${b.id}"><a class="grow" href="#/baustelle/${b.id}"><b>${esc(b.name)}</b><small>${esc(b.kst || '')}</small></a>${b.status === 'abgeschlossen' ? '<span class="chip xs st-grey">abgeschlossen</span>' : '<span class="chip xs st-grey">intern</span>'}</li>`).join('')}</ul></section>` : ''}
    </div>`;
  }
  const neu = async () => { try { liste = teile(await get('/baustellen')); } catch (x) { toast(x.message, 'warn'); } if (ctx.aktuell()) zeichne(); };
  el.addEventListener('click', async (e) => {
    const f = e.target.closest('[data-filter]'); if (f) { filter = f.dataset.filter; ansicht = 'liste'; return zeichne(); }
    const a = e.target.closest('[data-ansicht]'); if (a) { ansicht = a.dataset.ansicht; speicher.setz('bt_bs_ansicht', ansicht); return zeichne(); }
    if (e.target.closest('#neu')) stammDialog(ctx, await get('/mitarbeiter'), null);
  });
  const loese = tafelBinden(el, ctx, () => liste, neu);
  zeichne();
  if (darf && ctx.query.get('neu') === '1') stammDialog(ctx, await get('/mitarbeiter'), null);
  return loese;
}

export async function baustelle(el, ctx) {
  const id = ctx.params[0];
  const mitKalk = ctx.kann('kalk_sehen');
  const [b, leute] = await Promise.all([get(`/baustellen/${id}`), get('/mitarbeiter').catch(() => [])]);
  // Nachkalkulation nur abfragen, wenn der Server für diese Baustelle Budgetdaten liefert (fremde Baustellen: nein)
  const kalk = mitKalk && !istIntern(b) && ('schwellen' in b || 'budgetVerbrauchProzent' in b) ? await get(`/kalkulation/${id}`).catch((e) => (e.status === 403 ? null : Promise.reject(e))) : null;
  ctx.titel(b.name || 'Baustelle', b.kst || '');
  const darfStamm = ctx.kann('stammdaten'), darfAuftrag = ctx.kann('preise_bearbeiten');
  const name = (pid) => (leute.find((m) => m.id === pid) || {}).name || '–';
  const auftragssumme = b.auftragssumme ?? (kalk && kalk.auftragssumme);
  const schwellen = b.schwellen || (kalk && kalk.schwellen) || [80, 90, 100];
  const empf = b.empfaenger || { bauleiter: true, buero: true, gf: true };
  const nachtraege = b.nachtraege || (kalk && kalk.nachtraege) || [];
  // N-07: Abschnitt nur zeigen, wenn der Server Budgetdaten für diese Baustelle liefert (nicht bei fremden Baustellen)
  const intern = istIntern(b); // 12.25: nur Stammdaten – kein Auftrag, kein Lebenslauf, keine Dokumente/Rechnungen
  if (intern) delete b.phase;
  const zeigAuftrag = !intern && ('auftragssumme' in b || 'schwellen' in b || !!kalk);
  const rolle = ctx.ich.benutzer.rolle;
  // 15.4: wie der Server allein nach Rechten (Dokumente: stammdaten bzw. Polier der Baustelle; Rechnungen: preise_sehen)
  const planer = ctx.kann('stammdaten');
  const eigen = (ctx.ich.baustellenIds || []).map(Number).includes(Number(b.id));
  // 15.40: Lage vor Ort eintragen – wie der Server: Recht stammdaten oder Polier der Baustelle
  const darfLage = darfStamm || (rolle === 'polier' && eigen);
  const siehtDoku = !intern && (planer || (rolle === 'polier' && eigen));
  const siehtRechnungen = ctx.kann('preise_sehen') && zeigAuftrag;
  const REITER = [['uebersicht', 'Übersicht'], ...(siehtDoku ? [['dokumente', 'Dokumente']] : []), ...(siehtRechnungen ? [['rechnungen', 'Rechnungen']] : [])];
  const reiter = REITER.some(([k]) => k === ctx.query.get('reiter')) ? ctx.query.get('reiter') : 'uebersicht';
  const verlauf = reiter === 'uebersicht' && b.phase ? await get(`/baustellen/${id}/phasen`).catch(() => []) : [];
  const lv = reiter === 'uebersicht' && zeigAuftrag && ctx.kann('preise_sehen') && b.phase ? await get(`/baustellen/${id}/lv`).catch(() => null) : null;

  el.innerHTML = `
  <div class="page">
    <div class="form-top"><a class="link-back" href="#/baustellen">${ic('left')}Alle Baustellen</a><span class="grow"></span>${intern ? '<span class="chip st-grey" id="bs-intern-chip">Interne Kostenstelle</span>' : ''}${b.phase ? phaseChip(b.phase) : stChip(b.status)}${kalk ? kalkChip(kalk.status) : ''}</div>
    ${REITER.length > 1 ? `<div class="tabs" role="tablist" aria-label="Bereiche der Baustelle" id="bs-reiter">${REITER.map(([k, t]) => `<a role="tab" aria-selected="${k === reiter}" class="${k === reiter ? 'on' : ''}" data-reiter="${k}" href="#/baustelle/${id}${k === 'uebersicht' ? '' : '?reiter=' + k}">${t}</a>`).join('')}</div>` : ''}
    ${reiter !== 'uebersicht' ? '<div id="reiter-inhalt" class="stack"></div>' : `
    ${b.phase ? lebenslaufHtml(b, ctx, verlauf) : ''}
    <div class="two-col">
      <section class="card" aria-labelledby="h-stamm">
        <div class="card-h pad-h"><h3 id="h-stamm">Stammdaten</h3>${darfStamm ? `<button type="button" class="btn ghost sm" data-akt="stamm">${ic('edit')}Bearbeiten</button>` : ''}</div>
        <dl class="def-list"><div><dt>Kostenstelle</dt><dd>${esc(b.kst || '–')}</dd></div><div><dt>Bauvorhaben</dt><dd>${esc(b.name || '–')}</dd></div><div><dt>Auftraggeber</dt><dd>${esc(b.auftraggeber || '–')}</dd></div><div><dt>Adresse</dt><dd>${esc(b.adresse || '–')}</dd></div><div><dt>Polier</dt><dd>${esc(b.polierName || name(b.polierId))}</dd></div><div><dt>Bauleiter</dt><dd>${esc(b.bauleiterName || name(b.bauleiterId))}</dd></div><div><dt>${intern ? 'Lage' : 'Lage (Wetter und Standort)'}</dt><dd data-koordinaten>${b.lat != null && b.lng != null ? `${String(b.lat).replace('.', ',')} / ${String(b.lng).replace('.', ',')}` : 'nicht eingetragen'}${b.lat != null && b.lng != null ? ` <a href="${esc(kartenLink({ lat: Number(b.lat), lng: Number(b.lng) }))}" target="_blank" rel="noopener noreferrer" data-lage-karte>Karte</a>` : ''}${darfLage ? `<button type="button" class="btn ghost sm" data-akt="lage">${ic('pin')}Aktuellen Standort übernehmen</button>` : ''}</dd></div>${'agEmail' in b ? `<div><dt>Bericht per E-Mail an</dt><dd>${esc(b.agEmail || '–')}${b.agEmail && b.berichtMail === false ? ' (automatischer Versand aus)' : ''}</dd></div>` : ''}</dl>
        <div class="card-actions">${intern ? '' : `<a class="btn ghost sm" href="#/berichte?baustelleId=${id}">${ic('clipboard')}Bautagesberichte</a>`}${kalk ? `<a class="btn ghost sm" href="#/kalkulation/${id}">${ic('chart')}Nachkalkulation</a>` : ''}</div>
      </section>
      ${zeigAuftrag ? `<section class="card" aria-labelledby="h-auf">
        <div class="card-h pad-h"><h3 id="h-auf">Auftrag &amp; Budget-Alarm</h3></div>
        <form id="auftrag" class="pad stack-s">
          <label class="field"><span class="field-label">Auftragssumme in Euro (netto)</span><input class="input lg num" name="auftragssumme" data-geld="leer" inputmode="decimal" autocomplete="off" value="${auftragssumme != null ? fmt.betrag(auftragssumme) : ''}" placeholder="noch nicht erfasst" ${darfAuftrag ? '' : 'disabled'}></label>
          <fieldset class="field"><legend class="field-label">Warnschwellen (Budget-Verbrauch in %)</legend><div class="thr">${[0, 1, 2].map((i) => `<label><span class="vh">Schwelle ${i + 1}</span><input class="input num" name="s${i}" inputmode="numeric" value="${schwellen[i] ?? ''}" ${darfAuftrag ? '' : 'disabled'}><span>%</span></label>`).join('')}</div></fieldset>
          <fieldset class="field"><legend class="field-label">Wer wird benachrichtigt?</legend><div class="chk-row">${['bauleiter', 'buero', 'gf'].map((r) => `<label class="check-inline"><input type="checkbox" name="e_${r}" ${empf[r] !== false ? 'checked' : ''} ${darfAuftrag ? '' : 'disabled'}> ${esc(rolleText(r))}</label>`).join('')}</div>
            <small class="muted">Polier und Mitarbeiter erhalten nie Budget-Meldungen. Die Meldung kommt in der App und – wer es eingeschaltet hat – per Push.</small></fieldset>
          <p class="form-err" role="alert" hidden></p>
          ${darfAuftrag ? `<button type="submit" class="btn primary" id="auftrag-ok">${ic('check')}Auftrag speichern</button>` : ''}
        </form>
        <div class="card-h pad-h bt"><h3>Nachträge <span class="count">${nachtraege.length}</span></h3>${darfAuftrag ? `<button type="button" class="btn ghost sm" data-akt="nachtrag">${ic('plus')}Nachtrag</button>` : ''}</div>
        ${nachtraege.length ? `<ul class="plain rows" id="nachtraege">${nachtraege.map((n) => `<li><span class="grow"><b>${esc(n.text)}</b></span><b class="num">${fmt.eur(n.betrag)}</b>${darfAuftrag ? `<button type="button" class="icon-btn sm" data-nt-weg="${n.id}" aria-label="Nachtrag ${esc(n.text)} löschen">${ic('trash')}</button>` : ''}</li>`).join('')}</ul>` : '<p class="muted sm pad-s">Keine Nachträge.</p>'}
        ${kalk ? `<dl class="def-list bt"><div><dt>Auftrag gesamt</dt><dd class="num">${fmt.eur(kalk.auftragGesamt)}</dd></div><div><dt>Kosten bisher</dt><dd class="num">${fmt.eur(kalk.kosten && kalk.kosten.gesamt)}</dd></div><div><dt>Budget verbraucht</dt><dd class="num" data-wert="verbrauch">${fmt.pct(kalk.budgetVerbrauchProzent)}</dd></div>${kalk.rechnungen ? `<div><dt>Verrechnet (netto)</dt><dd class="num" data-wert="verrechnet">${fmt.eur(kalk.rechnungen.verrechnetNetto)}</dd></div><div><dt>Bezahlt</dt><dd class="num" data-wert="bezahlt">${fmt.eur(kalk.rechnungen.bezahlt)}</dd></div><div><dt>Offen</dt><dd class="num">${fmt.eur(kalk.rechnungen.offen)}</dd></div>` : ''}</dl>` : ''}
        ${b.phase && ctx.kann('preise_sehen') ? `<div class="card-h pad-h bt"><h3>Leistungsverzeichnis (Soll)</h3>${darfAuftrag ? `<button type="button" class="btn ghost sm" id="lv-import">${ic('download')}Leistungsverzeichnis aus Auer Success importieren</button>` : ''}</div>
        ${lv && (lv.positionen || []).length ? `<p class="pad-s sm" id="lv-stand"><b>${lv.positionen.length} Positionen</b> · LV-Summe ${fmt.eur(lv.summe)}${lv.importiert ? ` · importiert am ${esc(fmt.zeitpunkt(lv.importiert))}` : ''}${lv.datei ? ` · ${esc(lv.datei)}` : ''} <button type="button" class="btn ghost sm" id="lv-zeigen">Positionen ansehen</button></p>` : '<p class="muted sm pad-s" id="lv-stand">Noch kein Leistungsverzeichnis importiert.</p>'}` : ''}
      </section>` : ''}
    </div>
    ${b.phase ? abschlussHtml(b, ctx) : ''}`}
  </div>`;
  if (reiter === 'dokumente') return dokumenteTab($('#reiter-inhalt', el), b, ctx);
  if (reiter === 'rechnungen') return rechnungenTab($('#reiter-inhalt', el), b, ctx);
  lebenslaufBinden(el, b, ctx);
  // LV-Positionen ansehen und einer Position der Nachkalkulation zuordnen (Soll/Ist-Vergleich)
  async function lvDialog() {
    const pos = darfAuftrag ? ((await get(`/baustellen/${id}/positionen`).catch(() => ({ gruppen: [] }))).gruppen || []).flatMap((g) => (g.positionen || []).filter((p) => p.aktiv !== false).map((p) => ({ id: p.id, text: `${g.name || g.schluessel}: ${p.bezeichnung}` }))) : [];
    const d2 = dialog({ titel: `Leistungsverzeichnis · ${lv.positionen.length} Positionen`, breit: true, inhalt: `<div class="tbl-wrap imp-hoch"><table class="tbl" id="lv-tabelle"><thead><tr><th>OZ</th><th>Kurztext</th><th>EH</th><th class="num">Menge</th><th class="num">EP</th><th class="num">GP</th>${pos.length ? '<th>Position der Nachkalkulation</th>' : ''}</tr></thead><tbody>${lv.positionen.map((p) => `<tr data-lv="${p.id}"><td>${esc(p.oz || '')}</td><td>${esc(p.kurztext || '')}</td><td>${esc(p.einheit || '')}</td><td class="num">${fmt.zahl(p.menge, 3)}</td><td class="num">${p.ep != null ? fmt.eur(p.ep) : '–'}</td><td class="num">${p.gp != null ? fmt.eur(p.gp) : '–'}</td>${pos.length ? `<td><select class="input" data-lv-zu="${p.id}" aria-label="LV-Position ${esc(p.oz || '')} zuordnen"><option value="">– nicht zugeordnet –</option>${pos.map((x) => `<option value="${x.id}" ${Number(p.projektpositionId) === Number(x.id) ? 'selected' : ''}>${esc(x.text)}</option>`).join('')}</select></td>` : ''}</tr>`).join('')}</tbody></table></div>${pos.length ? '<p class="muted sm">Zugeordnete Positionen zeigen in der Nachkalkulation Soll und Ist nebeneinander.</p>' : ''}`, fuss: '<button class="btn ghost" type="button" data-zu>Schließen</button>' });
    d2.el.addEventListener('change', async (ev) => { const sel = ev.target.closest('[data-lv-zu]'); if (!sel) return; try { await put(`/baustellen/${id}/lv/${sel.dataset.lvZu}`, { projektpositionId: sel.value ? Number(sel.value) : null }); toast('Zuordnung gespeichert.'); } catch (x) { toast(x.message, 'warn'); } });
  }
  el.addEventListener('click', (e) => {
    if (e.target.closest('#lv-import')) return importAssistent(ctx, 'lv', { baustelle: b, fertig: () => ctx.neuLaden() });
    if (e.target.closest('#lv-zeigen') && lv) lvDialog();
  });

  el.addEventListener('click', async (e) => {
    const a = e.target.closest('[data-akt]');
    if (a && a.dataset.akt === 'stamm') return stammDialog(ctx, leute, b);
    if (a && a.dataset.akt === 'lage') {
      const vorher = a.innerHTML;
      a.disabled = true; a.textContent = 'Standort wird ermittelt …';
      const r = await lageMessen();
      if (!ctx.aktuell()) return;
      a.disabled = false; a.innerHTML = vorher;
      if (r.fehler) { toast(r.fehler, 'warn'); return; }
      const m = b.lat != null && b.lng != null ? entfernungM(r, { lat: Number(b.lat), lng: Number(b.lng) }) : null;
      if (!(await bestaetigen('Lage der Baustelle speichern?', `Nur speichern, wenn dieses Gerät gerade auf der Baustelle „${b.name}“ ist. Gemessen mit einer Genauigkeit von ${genauText(r.genauigkeit)}.${m !== null ? ` Die bisher eingetragene Lage ist ${entfernungText(m)} entfernt und wird ersetzt.` : ''} ${lageZweck(intern)}`, 'Speichern'))) return;
      try { await put(`/baustellen/${id}/lage`, { lat: r.lat, lng: r.lng }); toast('Lage der Baustelle gespeichert.'); if (ctx.aktuell()) ctx.neuLaden(); } catch (x) { toast(x.message, 'warn'); }
      return;
    }
    if (a && a.dataset.akt === 'nachtrag') {
      const d = dialog({ titel: 'Nachtrag erfassen', inhalt: `<form id="ntf" class="stack-s"><label class="field"><span class="field-label">Bezeichnung</span><input class="input lg" name="text" required maxlength="200"></label><label class="field"><span class="field-label">Betrag in Euro (netto)</span><input class="input lg num" name="betrag" data-geld data-negativ="ja" inputmode="decimal" autocomplete="off" required placeholder="0,00"></label><p class="form-err" role="alert" hidden></p></form>`, fuss: '<button class="btn ghost" type="button" data-zu>Abbrechen</button><button class="btn primary" type="submit" form="ntf">Speichern</button>' });
      geldFelder(d.el);
      $('#ntf', d.el).addEventListener('submit', async (ev) => {
        ev.preventDefault(); const f = new FormData(ev.target); const betrag = geldWert(ev.target.elements.betrag); const err = $('.form-err', d.el);
        if (!Number.isFinite(betrag) || betrag === 0) { err.hidden = false; err.textContent = 'Betrag unklar – bitte so schreiben: 12.500,00'; ev.target.elements.betrag.focus(); return; }
        try { await post(`/baustellen/${id}/nachtraege`, { text: f.get('text').trim(), betrag }); d.zu(); toast('Nachtrag gespeichert.'); ctx.neuLaden(); ctx.meldungenNeu(); } catch (x) { err.hidden = false; err.textContent = x.message; }
      });
      return;
    }
    const w = e.target.closest('[data-nt-weg]');
    if (w && await bestaetigen('Nachtrag löschen?', 'Der Nachtrag wird aus der Auftragssumme herausgerechnet.', 'Löschen', 'danger')) {
      try { await del(`/baustellen/${id}/nachtraege/${w.dataset.ntWeg}`); toast('Nachtrag gelöscht.'); ctx.neuLaden(); ctx.meldungenNeu(); } catch (x) { toast(x.message, 'warn'); }
    }
  });
  const form = $('#auftrag', el);
  geldFelder(el);
  if (form) form.addEventListener('submit', async (e) => {
    e.preventDefault(); if (!darfAuftrag) return;
    const f = new FormData(form), err = $('.form-err', form);
    const summe = geldWert(form.elements.auftragssumme); // null = Auftragssumme löschen (N-09)
    const sw = [0, 1, 2].map((i) => parseZahl(f.get('s' + i))).filter((n) => isFinite(n));
    if (Number.isNaN(summe)) { err.hidden = false; err.textContent = 'Auftragssumme unklar – bitte so schreiben: 250.000,00'; form.elements.auftragssumme.focus(); return; }
    if (!(await starkOk(auftragssumme, summe, 'Die Auftragssumme'))) return;
    if (summe === null && auftragssumme != null && !(await bestaetigen('Auftragssumme löschen?', 'Ohne Auftragssumme gibt es keinen Budget-Verbrauch und keinen Budget-Alarm für diese Baustelle.', 'Löschen', 'danger'))) return;
    if (sw.length !== 3 || sw.some((n) => n <= 0 || n > 200)) { err.hidden = false; err.textContent = 'Bitte drei Schwellen zwischen 1 und 200 % eingeben.'; return; }
    err.hidden = true; $('#auftrag-ok', form).disabled = true;
    try {
      await put(`/baustellen/${id}/auftrag`, { version: b.version, auftragssumme: summe, schwellen: sw.sort((x, y) => x - y), empfaenger: { bauleiter: f.get('e_bauleiter') === 'on', buero: f.get('e_buero') === 'on', gf: f.get('e_gf') === 'on' } });
      toast(summe === null ? 'Auftrag gespeichert – ohne Auftragssumme.' : `Auftrag gespeichert: ${fmt.eur(summe)}.`); await ctx.meldungenNeu(); ctx.neuLaden();
    } catch (x) { err.hidden = false; konfliktText(err, x, ctx, null); $('#auftrag-ok', form).disabled = false; }
  });
}
