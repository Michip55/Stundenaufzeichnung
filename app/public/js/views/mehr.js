// Mehr: Konto, alle Bereiche, Einstellungen, Zusatzdienste (ehrlich: noch nicht angebunden), Abmelden.
import { get, put, geraetArtFuer, setzGeraetArt, sperreMinutenFuer } from '../api.js';
import { ic, esc, avatar, rolleText, speicher, toast, bestaetigen, integAktiv, integZustand, geraetWahl, bindeGeraetWahl, GERAET_NAECHSTE_TEXT, $ } from '../ui.js';
import { syncStatus, nachsenden } from '../offline.js';
import { installKarte, bindeInstall } from './hilfe.js';
import { schadenMelden } from './schaeden.js';
import { fuhrenWartend } from './fuhren.js';
import { KLASSISCH, klassischAn } from './dashboard.js';
import { ortHolen, ortErlaubnis } from '../standort.js';
import { standortEingeschaltet, standortSetzen, standortAltEntfernen } from '../standort-einwilligung.js';

// 15.30: Hinweis, wenn das Gerät den Standort nicht freigibt (der Schalter bleibt an – erlaubt man es später, wirkt er)
export const STANDORT_HILFE = 'Das Gerät erlaubt BauTag gerade keinen Zugriff auf den Standort. So erlauben: <b>iPhone:</b> Einstellungen → Datenschutz &amp; Sicherheit → Ortungsdienste → „Safari-Websites“ (bzw. die installierte BauTag-App) → „Beim Verwenden der App“. <b>Android:</b> in Chrome beim Schloss neben der Adresse → Berechtigungen → Standort → Zulassen. Bis dahin wird kein Standort mitgesendet.';

const INTEG_ICON = { diktat: 'mic', lieferschein: 'scan', papier: 'camera', sms: 'sms', push: 'bell', email: 'mail', wetter: 'cloud', fernunterschrift: 'sign', ki: 'spark', scan_lieferschein: 'scan', scan_papier: 'camera' };
// Wohin „Einrichten“ führt – je nach Dienst und Recht
const einrichten = (i, ctx) => {
  if (i.schluessel === 'push') return ['#/push', 'Einschalten'];
  if (ctx && ctx.kann('benutzer') && ['email', 'ki'].includes(i.schluessel) && !/^aktiv/.test(i.zustand || (i.angebunden ? 'aktiv' : ''))) return ['#/benutzer?reiter=dienste', 'Einrichten'];
  return null;
};
export const integKarte = (integ, ctx) => `
  <section class="card" id="zusatzdienste" aria-labelledby="integ-h">
    <div class="card-h pad-h"><h3 id="integ-h">${ic('plug')}Zusatzdienste</h3><span class="chip ${integ.some((i) => integAktiv(integ, i.schluessel)) ? 'st-green' : 'st-grey'}">${integ.filter((i) => integAktiv(integ, i.schluessel)).length} von ${integ.length} aktiv</span></div>
    ${integ.length ? `<ul class="integ-list">${integ.map((i) => { const [t, c] = integZustand(i); const e = einrichten(i, ctx); return `<li class="${integAktiv(integ, i.schluessel) ? 'on' : ''}" data-integ="${esc(i.schluessel)}" data-zustand="${esc(i.zustand || (i.angebunden ? 'aktiv' : 'fehlt'))}"><span class="integ-ic">${ic(INTEG_ICON[i.schluessel] || 'plug')}</span><span><b>${esc(i.name)}</b><small>${esc(i.hinweis || '')}</small></span><span class="integ-zustand"><span class="chip xs ${c}">${esc(t)}</span>${e ? `<a class="link sm" href="${e[0]}" data-einrichten>${e[1]}</a>` : ''}</span></li>`; }).join('')}</ul>`
      : '<div class="state empty small"><p>Liste der Zusatzdienste derzeit nicht abrufbar.</p></div>'}
    <p class="card-note">„Aktiv – ohne KI“ heißt: Die Funktion arbeitet mit festen Regeln bzw. Texterkennung am eigenen Server. Die KI-Unterstützung ist freiwillig und wird von der Geschäftsführung eingerichtet. Es werden nie Ergebnisse vorgetäuscht.</p>
  </section>`;

export default async function mehr(el, ctx) {
  const u = ctx.ich.benutzer;
  const [integ, gesund] = await Promise.all([ctx.integrationen(), get('/gesundheit').catch(() => null)]);
  const s = syncStatus();
  standortAltEntfernen(); // 15.30: alte Wahl nur am Gerät gilt nicht als Einwilligung – die Person schaltet hier selbst ein
  const standort = standortEingeschaltet(ctx);
  // 15.33: im Kopf auch die eigene Personalnummer (Anmeldung mit Personalnummer + PIN) – nur die eigene, aus GET /auth/ich
  el.innerHTML = `
  <div class="page narrow wide-md">
    <section class="card pad profile">${avatar(u.name, 'xl')}<div><h2>${esc(u.name)}</h2><p>${esc(rolleText(u.rolle))}${u.lohngruppe ? ' · ' + esc(u.lohngruppe) : ''}</p>${u.pnr ? `<p class="profile-pnr" id="eigene-pnr" title="Zum Anmelden mit Personalnummer und PIN">Personalnummer <b>${esc(String(u.pnr))}</b></p>` : ''}</div></section>
    <form class="card pad stack-s" id="telefon-form" novalidate><label class="field"><span class="field-label">Mein Telefon (dienstlich)</span><input class="input lg" name="telefon" type="tel" inputmode="tel" maxlength="30" value="${esc(u.telefon || '')}" placeholder="+43 664 …"></label><small class="muted">Sieht das Büro – und beim Polier die eigene Partie für „Polier anrufen“.</small><button type="submit" class="btn ghost" id="telefon-ok">Telefon speichern</button></form>
    <button type="button" class="punch out sch-melden" id="mehr-schaden"><span class="punch-ic">${ic('camera')}</span><span><b>Schaden melden</b><small>Defekt oder Unfall an Fahrzeug oder Gerät – mit Fotos</small></span></button>
    <nav class="card menu-list" aria-label="Alle Bereiche">
      ${ctx.navErlaubt().map((n) => `<a href="#${n.pfad}">${ic(n.icon)}<span>${esc(n.text)}</span>${ic('right')}</a>`).join('')}
    </nav>
    <section class="card" aria-labelledby="einst-h">
      <div class="card-h pad-h"><h3 id="einst-h">Einstellungen</h3></div>
      ${geraetWahl(geraetArtFuer(u.id), { klasse: 'im-menue', woche: ctx.ich.sitzungArt === 'woche' && geraetArtFuer(u.id) === 'eigen' })}
      <label class="switch-row" id="standort-zeile"><span><b>Standort beim Stempeln mitsenden</b><small>Freiwillig, nur du selbst schaltest es ein – gilt für dich auf jedem Gerät, bis du es ausschaltest. Nur im Moment des Stempelns, keine laufende Ortung. Das Büro sieht bei deinen Buchungen, wie weit du von der Baustelle weg warst, und den Punkt auf der Karte. Ausschalten löscht deine gespeicherten Standorte.</small></span>
        <input type="checkbox" class="vh" id="opt-standort" ${standort ? 'checked' : ''} ${navigator.geolocation || standort ? '' : 'disabled'}><span class="switch" aria-hidden="true"></span></label>
      <div class="banner warn standort-hinweis" id="standort-hinweis" role="alert" hidden>${ic('alert')}<span></span></div>
      ${ctx.navErlaubt().some((n) => n.id === 'dashboard') ? `<label class="switch-row" id="klassisch-zeile"><span><b>Klassische Übersicht verwenden</b><small>Die bisherige Übersicht mit Kacheln statt der neuen, ruhigen Ansicht. Gilt auf diesem Gerät bis zum Abmelden.</small></span>
        <input type="checkbox" class="vh" id="opt-klassisch" ${klassischAn() ? 'checked' : ''}><span class="switch" aria-hidden="true"></span></label>` : ''}
      <a class="switch-row link" href="#/push" id="push-link"><span><b>Push-Benachrichtigungen</b><small>Auf diesem Gerät einschalten, Kategorien wählen, Test senden.</small></span>${ic('right')}</a>
      ${['bauleiter', 'buero', 'gf'].includes(u.rolle) ? `<a class="switch-row link" href="#/zwei-faktor" id="zf-link"><span><b>Zwei-Faktor-Anmeldung</b><small>${ctx.ich.zweiFaktor && ctx.ich.zweiFaktor.aktiv ? 'Eingeschaltet – Code aus der Authenticator-App bei jeder Anmeldung.' : 'Zusätzlicher Schutz für Preise und Lohndaten: PIN plus Code vom Handy.'}</small></span>${ctx.ich.zweiFaktor && ctx.ich.zweiFaktor.aktiv ? '<span class="chip xs st-green">an</span>' : ''}${ic('right')}</a>` : ''}
      <a class="switch-row link" href="#/pin" id="pin-link"><span><b>PIN ändern</b><small>Eigene PIN neu festlegen. Niemand sonst kennt sie.</small></span>${ic('right')}</a>
      <div class="switch-row"><span><b>Offline-Buchungen</b><small id="sync-info">${s.ausstehend ? `${s.ausstehend} Stempelung${s.ausstehend > 1 ? 'en' : ''} warten auf Verbindung.` : 'Alles gesendet.'}</small></span>
        <button type="button" class="btn ghost sm" id="sync-jetzt" ${s.ausstehend ? '' : 'disabled'}>${ic('sync')}Jetzt senden</button></div>
    </section>
    <nav class="card menu-list" aria-label="Hilfe"><a href="#/hilfe" id="zu-hilfe">${ic('info')}<span>Hilfe &amp; erste Schritte</span>${ic('right')}</a></nav>
    ${installKarte()}
    ${integKarte(integ, ctx)}
    <button type="button" class="btn ghost lg block" id="abmelden">${ic('logout')}Abmelden</button>
    <p class="fineprint">BauTag${gesund && gesund.version ? ' · Version ' + esc(gesund.version) : ''}</p>
  </div>`;
  // 15.30: je Person am Server; beim Einschalten sofort einmal orten, damit das Gerät HIER um Erlaubnis fragt (nicht beim Stempeln)
  const hinweis = $('#standort-hinweis', el);
  const zeigeHinweis = (html) => { hinweis.hidden = !html; $('span', hinweis).innerHTML = html || ''; };
  if (standort && navigator.geolocation) ortErlaubnis().then((st) => { if (st === 'denied' && ctx.aktuell()) zeigeHinweis(STANDORT_HILFE); });
  else if (standort) zeigeHinweis('Dieser Browser kann keinen Standort bestimmen – hier wird beim Stempeln nichts mitgesendet.');
  $('#opt-standort', el).addEventListener('change', async (e) => {
    const sw = e.target;
    const an = sw.checked;
    const ortP = an ? ortHolen({ timeout: 15000, maximumAge: 60000, maxAlter: Infinity, reserveMs: 60000 }) : null; // gleich im Klick: Erlaubnis-Frage des Geräts
    sw.disabled = true;
    try {
      await standortSetzen(ctx, an);
    } catch (x) {
      sw.checked = !an; sw.disabled = false;
      toast(x.netz ? 'Keine Verbindung – die Einstellung ist nicht gespeichert. Bitte später noch einmal.' : x.message, 'warn');
      return;
    }
    sw.disabled = false;
    if (!an) { zeigeHinweis(''); toast('Standort wird nicht mehr erfasst – deine gespeicherten Standorte sind gelöscht.'); return; }
    const r = await ortP;
    if (!ctx.aktuell() || !sw.checked) return;
    toast(r.standort ? 'Standort wird ab jetzt beim Stempeln mitgesendet.' : 'Eingeschaltet – der Standort ist am Gerät aber gerade nicht verfügbar (siehe Hinweis).', r.standort ? undefined : 'warn');
    zeigeHinweis(r.standort ? '' : r.fehler === 'verweigert' ? STANDORT_HILFE : r.fehler === 'fehlt' ? 'Dieser Browser kann keinen Standort bestimmen – hier wird beim Stempeln nichts mitgesendet.' : 'Der Standort ließ sich gerade nicht bestimmen (kein Empfang?). Beim Stempeln wird es erneut versucht.');
  });
  // 15.20: alte Übersicht vorübergehend wiederherstellbar (je Gerät; beim Abmelden wie alle bt_-Einstellungen gelöscht)
  const kl = $('#opt-klassisch', el);
  if (kl) kl.addEventListener('change', (e) => {
    if (e.target.checked) speicher.setz(KLASSISCH, true); else speicher.weg(KLASSISCH);
    toast(e.target.checked ? 'Die klassische Übersicht wird verwendet.' : 'Die neue Übersicht wird verwendet.');
  });
  // 15.8: Gerätewahl – gilt sofort für die Sperre nach Untätigkeit an diesem Gerät. 15.28: „Geteiltes Gerät“ kürzt auch die Sitzung
  // am Server sofort (app.js, POST /auth/geraet); „Eigenes Handy“ gilt bis Sonntag erst ab der nächsten Anmeldung mit PIN
  bindeGeraetWahl($('#geraet-wahl', el), (art) => {
    if (ctx.geraetGewaehlt) ctx.geraetGewaehlt(art); else setzGeraetArt(art, u.id); // 15.12 (G2-021) / 15.21: „eigen“ gilt für diese Person, „geteilt“ für das Gerät (15.16: samt Push-Abo)
    const min = sperreMinutenFuer(ctx.ich, art);
    const woche = $('#geraet-wahl', el).dataset.woche !== '0';
    toast(art === 'eigen' ? (woche ? 'Eigenes Handy: Du bleibst bis Sonntag angemeldet.' : `Eigenes Handy: ${GERAET_NAECHSTE_TEXT} Dann bleibst du bis Sonntag angemeldet.`) : `Geteiltes Gerät: Abmeldung nach ${min} Minuten ohne Bedienung.`);
  });
  $('#mehr-schaden', el).addEventListener('click', () => schadenMelden(ctx));
  $('#telefon-form', el).addEventListener('submit', async (e) => {
    e.preventDefault(); const t = String(new FormData(e.target).get('telefon') || '').trim();
    if (t && !/^[+\d][\d ]{3,29}$/.test(t)) { toast('Bitte nur Ziffern, Leerzeichen und ein + am Anfang – z. B. +43 664 1234567.', 'warn'); return; }
    try { await put('/auth/telefon', { telefon: t }); u.telefon = t; toast(t ? 'Telefon gespeichert.' : 'Telefon entfernt.'); } catch (x) { toast(x.message, 'warn'); }
  });
  $('#sync-jetzt', el).addEventListener('click', async () => { await nachsenden(); if (ctx.aktuell()) ctx.neuLaden(); });
  bindeInstall(el, () => { if (ctx.aktuell()) ctx.neuLaden(); });
  $('#abmelden', el).addEventListener('click', async () => {
    const offen = syncStatus().ausstehend + fuhrenWartend(u.id).length;
    if (offen && !(await bestaetigen('Abmelden?', `${offen} Meldung${offen > 1 ? 'en (Stempelungen, Fuhren) sind' : ' ist'} noch nicht gesendet. Sie bleiben am Gerät gespeichert und werden nach Ihrer nächsten Anmeldung gesendet – alles andere wird vom Gerät gelöscht.`, 'Abmelden'))) return;
    ctx.abmelden();
  });
}
