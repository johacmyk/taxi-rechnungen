/* Taxi Rechnungen – App-Logik. Alle Daten liegen nur im Speicher dieses Geräts (localStorage). */
(function () {
  'use strict';
  const P = window.Parse;
  const KEY = 'taxiRechnungen.v1';
  const DEFAULT = {
    settings: {
      firma: { name: '', strasse: '', plzOrt: '', steuernr: '', telefon: '', email: '' },
      bank: { inhaber: '', bank: '', iban: '', bic: '' },
      naechsteNr: 478,
      zahlungsziel: 14,
      standardMwst: 7,
      einleitung: 'Vielen Dank für Ihren Auftrag. Für die folgenden Taxifahrten berechne ich Ihnen:',
      schlusstext: 'Vielen Dank für Ihr Vertrauen!',
      letzteSicherung: null
    },
    recipients: [],
    trips: [],
    invoices: []
  };
  const clone = (o) => JSON.parse(JSON.stringify(o));

  // ---------- Speicher ----------
  function merge(d) {
    const b = clone(DEFAULT);
    const s = d.settings || {};
    return {
      settings: { ...b.settings, ...s, firma: { ...b.settings.firma, ...(s.firma || {}) }, bank: { ...b.settings.bank, ...(s.bank || {}) } },
      recipients: Array.isArray(d.recipients) ? d.recipients : [],
      trips: Array.isArray(d.trips) ? d.trips : [],
      invoices: Array.isArray(d.invoices) ? d.invoices : []
    };
  }
  function load() {
    try { const raw = localStorage.getItem(KEY); if (raw) return merge(JSON.parse(raw)); } catch (e) { /* ignorieren */ }
    return clone(DEFAULT);
  }
  let S = load();
  const IN_ARTIFACT = !!(window.claude && window.claude.use);

  /* Online-Speicher im privaten Claude-Konto (nur wenn die App als Claude-Artifact läuft).
     Jeder Datensatz ist ein eigenes Dokument: "meta" (Einstellungen + Kunden), "t_<id>" (Fahrt), "i_<id>" (Rechnung). */
  const Remote = { col: null, ready: false, synced: new Map(), queue: Promise.resolve() };
  function records() {
    const m = new Map();
    m.set('meta', { settings: S.settings, recipients: S.recipients });
    S.trips.forEach((t) => m.set('t_' + t.id, t));
    S.invoices.forEach((i) => m.set('i_' + i.id, i));
    return m;
  }
  function syncRemote() {
    if (!Remote.ready) return;
    const ops = [];
    const cur = records();
    for (const [k, v] of cur) { const j = JSON.stringify(v); if (Remote.synced.get(k) !== j) ops.push({ k, j }); }
    for (const k of Remote.synced.keys()) if (!cur.has(k)) ops.push({ k, del: true });
    ops.forEach((o) => { if (o.del) Remote.synced.delete(o.k); else Remote.synced.set(o.k, o.j); });
    if (!ops.length) return;
    Remote.queue = Remote.queue.then(async () => {
      for (const o of ops) {
        try {
          const ref = Remote.col.doc(o.k);
          if (o.del) await ref.delete(); else await ref.set(JSON.parse(o.j));
        } catch (e) {
          Remote.synced.delete(o.k); // beim nächsten Speichern erneut versuchen
          toast('Online-Speichern fehlgeschlagen' + (e && e.code === 'quota_exceeded' ? ' – Speicher voll.' : '. Bitte später erneut.'), true);
        }
      }
    });
  }
  async function initRemote() {
    if (!IN_ARTIFACT) return;
    try {
      const [db, user] = await Promise.all([window.claude.use('db'), window.claude.use('user')]);
      if (!db || !user) return;
      const id = await user.id();
      if (!id) return;
      const col = db.collection('data/users/' + id);
      const snap = await Promise.race([col.get(), new Promise((r) => setTimeout(() => r(null), 10000))]);
      if (!snap) { toast('Online-Speicher gerade nicht erreichbar – Änderungen bleiben vorerst nur hier.', true); return; }
      Remote.col = col;
      if (!snap.empty) {
        const d = { settings: {}, recipients: [], trips: [], invoices: [] };
        snap.docs.forEach((doc) => {
          const v = doc.data();
          Remote.synced.set(doc.id, JSON.stringify(v));
          if (doc.id === 'meta') { d.settings = v.settings || {}; d.recipients = v.recipients || []; }
          else if (doc.id.startsWith('t_')) d.trips.push(v);
          else if (doc.id.startsWith('i_')) d.invoices.push(v);
        });
        S = merge(JSON.parse(JSON.stringify(d)));
        try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* egal */ }
      }
      Remote.ready = true;
      syncRemote();
      if (tab !== 'rechnung-edit') render();
    } catch (e) { /* ohne Online-Speicher weiterarbeiten */ }
  }

  function save() {
    let ok = true;
    try { localStorage.setItem(KEY, JSON.stringify(S)); }
    catch (e) { ok = false; if (!Remote.ready) toast('Speichern fehlgeschlagen – ist der Speicher voll?', true); }
    syncRemote();
    return ok || Remote.ready;
  }
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

  /* Datei an den Nutzer geben: im Artifact über die Download-Freigabe, sonst als normaler Download */
  async function saveFile(filename, blob) {
    const dl = IN_ARTIFACT ? await window.claude.use('downloads') : null;
    if (dl) {
      try { await dl.save({ filename, data: blob }); return true; }
      catch (e) {
        if (e && e.code === 'declined') return false;
        throw new Error(e && e.code === 'host_unavailable' ? 'Hier kann keine Datei gespeichert werden – bitte claude.ai im Browser öffnen.' : 'Datei konnte nicht gespeichert werden.');
      }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    return true;
  }

  /* Eigene Bestätigungsabfrage (die Browser-Abfrage ist in Artifacts gesperrt) */
  function askConfirm(msg, okLabel, danger) {
    return new Promise((resolve) => {
      const el = $('#confirm');
      el.innerHTML = `<div class="modal-box confirm-box"><p>${esc(msg).replace(/\n/g, '<br>')}</p>
        <div class="btns"><button class="btn" data-c="0">Abbrechen</button><button class="btn ${danger === false ? 'primary' : 'danger'}" data-c="1">${esc(okLabel || 'Ja')}</button></div></div>`;
      el.classList.remove('hidden');
      el.onclick = (e) => {
        const b = e.target.closest('[data-c]');
        if (!b) return;
        el.classList.add('hidden'); el.innerHTML = '';
        resolve(b.dataset.c === '1');
      };
    });
  }

  // ---------- Helfer ----------
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const today = () => P.isoDate(new Date());
  const fmtDate = (iso) => { if (!iso) return '–'; const [y, m, d] = iso.split('-'); return `${d}.${m}.${y}`; };
  const WT = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
  const fmtDateLong = (iso) => { if (!iso) return 'Ohne Datum'; const d = new Date(iso + 'T12:00:00'); return `${WT[d.getDay()]}, ${fmtDate(iso)}`; };
  const eur = (c) => P.formatMoney(c || 0);
  const centInput = (c) => (c == null ? '' : (c / 100).toFixed(2).replace('.', ','));
  const norm = (s) => String(s || '').trim().toLowerCase();
  const recipientByKuerzel = (k) => S.recipients.find((r) => norm(r.kuerzel) === norm(k) && norm(k));
  const invoiceById = (id) => S.invoices.find((i) => i.id === id);
  const tripById = (id) => S.trips.find((t) => t.id === id);
  const sortTrips = (a, b) => ((a.datum || '') + (a.zeit || '')).localeCompare((b.datum || '') + (b.zeit || ''));
  const numSort = (a, b) => { const x = parseFloat(a.nummer), y = parseFloat(b.nummer); return (isNaN(y) ? 0 : y) - (isNaN(x) ? 0 : x) || String(b.nummer).localeCompare(String(a.nummer)); };

  let toastTimer;
  function toast(msg, err) {
    const t = $('#toast');
    t.textContent = msg; t.className = 'toast' + (err ? ' err' : '');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.add('hidden'), err ? 5000 : 2800);
  }
  function openModal(html) { $('#modalBody').innerHTML = html; $('#modal').classList.remove('hidden'); $('#modal .modal-box').scrollTop = 0; }
  function closeModal() { $('#modal').classList.add('hidden'); $('#modalBody').innerHTML = ''; }
  const modalHead = (title) => `<div class="modal-head"><h2>${esc(title)}</h2><button class="x" data-act="closeModal" aria-label="Schließen">×</button></div>`;

  // ---------- Navigation ----------
  let tab = 'erfassen';
  const ui = { filter: 'offen', kunde: '', draft: null, ocr: [], tripDraft: null };
  function go(t) {
    tab = t;
    $$('#tabbar button').forEach((b) => b.classList.toggle('active', b.dataset.tab === (t === 'rechnung-edit' ? 'rechnungen' : t)));
    render();
    window.scrollTo(0, 0);
  }
  function render() {
    const v = $('#view');
    v.innerHTML = VIEWS[tab]();
    if (AFTER[tab]) AFTER[tab]();
    $('#brandName').textContent = S.settings.firma.name || 'Taxi Rechnungen';
  }

  // ---------- Fahrt-Formular ----------
  function kuerzelDatalist() {
    const set = new Set(S.recipients.map((r) => r.kuerzel).filter(Boolean));
    S.trips.forEach((t) => t.kunde && set.add(t.kunde));
    return `<datalist id="kuerzelList">${[...set].map((k) => `<option value="${esc(k)}">`).join('')}</datalist>`;
  }
  function tripForm(t, p) {
    t = t || {};
    const mw = t.mwst != null ? t.mwst : S.settings.standardMwst;
    return `
      <div class="grid2 keep">
        <div><label for="${p}datum">Datum</label><input type="date" id="${p}datum" value="${esc(t.datum || today())}"></div>
        <div><label for="${p}zeit">Uhrzeit</label><input type="time" id="${p}zeit" value="${esc(t.zeit || '')}"></div>
      </div>
      <div class="route">
        <div class="stop"><label for="${p}start">Start</label><input id="${p}start" value="${esc(t.start || '')}" placeholder="z. B. Hotel Kurpark" autocomplete="off"></div>
        <div class="stop"><label for="${p}ziel">Ziel</label><input id="${p}ziel" value="${esc(t.ziel || '')}" placeholder="z. B. Bürozentrum" autocomplete="off"></div>
      </div>
      <label for="${p}fahrgast">Fahrgast / Name</label><input id="${p}fahrgast" value="${esc(t.fahrgast || '')}" placeholder="z. B. Hr. Beispiel" autocomplete="off">
      <div class="grid2">
        <div><label for="${p}kunde">Rechnungskunde (Kürzel)</label><input id="${p}kunde" list="kuerzelList" value="${esc(t.kunde || '')}" placeholder="z. B. ABC" autocomplete="off"></div>
        <div><label for="${p}brutto">Preis brutto</label><div class="money"><input id="${p}brutto" inputmode="decimal" value="${esc(centInput(t.bruttoCent))}" placeholder="25,00"><span>€</span></div></div>
      </div>
      <div class="grid2">
        <div><label>MwSt.-Satz</label><div class="seg">
          <label><input type="radio" name="${p}mwst" value="7"${mw == 7 ? ' checked' : ''}>7 %<small>bis 50 km</small></label>
          <label><input type="radio" name="${p}mwst" value="19"${mw == 19 ? ' checked' : ''}>19 %<small>über 50 km</small></label>
        </div></div>
        <div><label for="${p}notiz">Notiz (nicht auf Rechnung)</label><input id="${p}notiz" value="${esc(t.notiz || '')}" placeholder="optional" autocomplete="off"></div>
      </div>
      <div class="calc" id="${p}calc"></div>
      ${kuerzelDatalist()}`;
  }
  /* Netto/USt live unter dem Formular anzeigen */
  function bindTripForm(p) {
    const upd = () => {
      const el = $('#' + p + 'calc');
      if (!el) return;
      const c = P.parseMoney($('#' + p + 'brutto').value);
      const r = parseInt(($(`input[name="${p}mwst"]:checked`) || {}).value || S.settings.standardMwst, 10);
      if (!c) { el.innerHTML = '<span>Preis eingeben – Netto und USt rechnen sich selbst.</span>'; return; }
      const s = P.splitGross(c, r);
      el.innerHTML = `<span>Netto ${eur(s.netto)}</span><span>USt ${r} % ${eur(s.ust)}</span><b>${eur(c)}</b>`;
    };
    $('#' + p + 'brutto').addEventListener('input', upd);
    $$(`input[name="${p}mwst"]`).forEach((r) => r.addEventListener('change', upd));
    upd();
    return upd;
  }
  function readTripForm(p) {
    const v = (k) => ($('#' + p + k) ? $('#' + p + k).value.trim() : '');
    const bruttoRaw = v('brutto');
    const kunde = v('kunde');
    const r = recipientByKuerzel(kunde);
    const mw = $(`input[name="${p}mwst"]:checked`);
    return {
      datum: v('datum'), zeit: v('zeit'), start: v('start'), ziel: v('ziel'), fahrgast: v('fahrgast'),
      kunde: r ? r.kuerzel : kunde.toUpperCase(),
      bruttoCent: bruttoRaw ? P.parseMoney(bruttoRaw) : null,
      mwst: parseInt(mw ? mw.value : S.settings.standardMwst, 10),
      notiz: v('notiz')
    };
  }
  function validateTrip(t) {
    if (!t.datum) return 'Bitte ein Datum angeben.';
    if (!t.start && !t.ziel) return 'Bitte Start oder Ziel angeben.';
    if (t.bruttoCent == null || isNaN(t.bruttoCent)) return 'Bitte einen Preis angeben (z. B. 25,00).';
    return null;
  }

  // ---------- Ansichten ----------
  const VIEWS = {};
  const AFTER = {};

  /* Einrichtungs-Hinweis: verschwindet, sobald alle Pflichtangaben eingetragen sind */
  function setupHint() {
    const F = S.settings.firma, B = S.settings.bank;
    const fehlt = [
      !F.name && 'Firmenname', !(F.strasse && F.plzOrt) && 'Adresse', !F.steuernr && 'Steuernummer', !B.iban && 'Bankverbindung'
    ].filter(Boolean);
    if (!fehlt.length) return '';
    return `<div class="infobox"><b>Willkommen!</b> Bitte trage unter „Mehr“ noch ein: ${fehlt.join(', ')}. Diese Angaben erscheinen auf jeder Rechnung. <a href="#" data-act="goSettings">Jetzt eintragen</a></div>`;
  }

  VIEWS.erfassen = () => {
    const offen = S.trips.filter((t) => !t.invoiceId && t.kunde).length;
    // Offene Rechnungsfahrten nach Kunde gruppiert
    const groups = {};
    S.trips.filter((t) => !t.invoiceId && t.kunde).forEach((t) => {
      const k = (recipientByKuerzel(t.kunde) || { kuerzel: t.kunde }).kuerzel;
      (groups[k] = groups[k] || []).push(t);
    });
    const keys = Object.keys(groups).sort();
    const allSum = S.trips.filter((t) => !t.invoiceId && t.kunde).reduce((a, t) => a + (t.bruttoCent || 0), 0);
    const openPanel = `
      <section class="panel">
        <div class="ph"><h2>Offen zur Abrechnung</h2><span class="hint">${offen} Fahrt${offen === 1 ? '' : 'en'} · ${eur(allSum)}</span></div>
        ${keys.length ? keys.map((k) => {
          const rs = groups[k].sort(sortTrips);
          const rec = recipientByKuerzel(k);
          const sum = rs.reduce((a, t) => a + (t.bruttoCent || 0), 0);
          return `<div class="grp">
            <div class="gh"><span><span class="kz">${esc(k)}</span> <span class="gt">${esc(rec ? rec.name : 'Adresse fehlt')}</span></span><span class="gs">${eur(sum)}</span></div>
            <ul class="rl">${rs.slice(-6).map((t) => `<li><span class="d">${esc(fmtDate(t.datum).slice(0, 6))}</span><span>${esc(t.start)}${t.ziel ? ' – ' + esc(t.ziel) : ''}</span><span class="p">${t.bruttoCent != null ? eur(t.bruttoCent) : '–'}</span></li>`).join('')}
              ${rs.length > 6 ? `<li class="more"><span></span><span>… und ${rs.length - 6} weitere</span><span></span></li>` : ''}</ul>
            <button class="btn" data-act="invoiceFor" data-k="${esc(k)}">Rechnung erstellen · ${rs.length} Fahrt${rs.length === 1 ? '' : 'en'}</button>
          </div>`;
        }).join('') : '<p class="hint">Keine offenen Rechnungsfahrten.</p>'}
      </section>`;
    return `
      ${setupHint()}
      <div class="layout">
        <div class="col">
          <section class="panel quick shot">
            <div class="ph"><h2>Kalender-Screenshot</h2><span class="hint">Der schnellste Weg</span></div>
            <p class="hint">Einen oder mehrere Screenshots aus dem Kalender hochladen. <b>Rot markierte</b> Einträge werden als Rechnungsfahrten erkannt und vorausgewählt. Du prüfst alles, bevor es gespeichert wird.</p>
            <label class="btn primary big" for="shotInput">Screenshot auswählen</label>
            <input type="file" id="shotInput" accept="image/*" multiple class="hidden">
          </section>
          <div class="divider"><span>oder manuell erfassen</span></div>
          <section class="panel">
            <div class="ph"><h2>Schnell erfassen</h2><span class="hint">Eine Zeile, wie im Kalender</span></div>
            <textarea id="quickText" placeholder="Fahrt hier eintippen …" rows="2"></textarea>
            <div class="ex">Probieren:
              <button type="button" class="exb">Hotel Kurpark - Bürozentrum, Hr. Beispiel, 25 RE ABC</button>
              <button type="button" class="exb">heute 14:30 von Hauptbahnhof nach Biebrich, Frau Muster, 23,50 Euro Rechnung ABC</button>
            </div>
            <div id="chips" class="ticket" aria-live="polite"></div>
            <button class="btn primary" data-act="quickParse">Ins Formular übernehmen ↓</button>
          </section>
          <section class="panel" id="tripCard">
            <h2>Neue Fahrt</h2>
            ${tripForm(ui.tripDraft, 'n_')}
            <button class="btn primary big" data-act="saveTrip">Fahrt speichern</button>
          </section>
        </div>
        <aside class="col side">${openPanel}</aside>
      </div>`;
  };
  const CHIPS = [
    ['datum', 'Datum', (v) => fmtDate(v)], ['zeit', 'Uhrzeit', (v) => v + ' Uhr'], ['fahrgast', 'Fahrgast', (v) => v], ['kunde', 'Kunde', (v) => v],
    ['start', 'Start', (v) => v, 'wide'], ['ziel', 'Ziel', (v) => v, 'wide'], ['bruttoCent', 'Preis brutto', (v) => eur(v), 'full price']
  ];
  function showChips() {
    const el = $('#chips');
    if (!el) return;
    const txt = $('#quickText').value.trim();
    if (!txt) { el.innerHTML = ''; el.classList.add('empty'); return; }
    el.classList.remove('empty');
    const q = P.parseQuickText(txt, new Date());
    el.innerHTML = CHIPS.map(([k, l, f, c]) => {
      const v = q[k];
      const miss = v == null || v === '';
      if (miss && k === 'datum') return `<div class="chip def"><i>${l}</i><b>heute</b></div>`;
      return `<div class="chip ${c || ''} ${miss ? 'miss' : ''}"><i>${l}</i><b>${miss ? 'nicht erkannt' : esc(f(v))}</b></div>`;
    }).join('');
  }
  AFTER.erfassen = () => {
    $('#shotInput').addEventListener('change', (e) => { const files = [...e.target.files]; e.target.value = ''; if (files.length) runOcr(files); });
    $('#quickText').addEventListener('input', showChips);
    $$('.exb').forEach((b) => b.addEventListener('click', () => { $('#quickText').value = b.textContent; showChips(); }));
    showChips();
    bindTripForm('n_');
  };

  VIEWS.fahrten = () => {
    let list = S.trips.slice();
    if (ui.filter === 'offen') list = list.filter((t) => !t.invoiceId);
    if (ui.filter === 'abgerechnet') list = list.filter((t) => t.invoiceId);
    if (ui.kunde === '__ohne') list = list.filter((t) => !t.kunde);
    else if (ui.kunde) list = list.filter((t) => norm(t.kunde) === norm(ui.kunde));
    list.sort(sortTrips).reverse();
    const kunden = [...new Set(S.trips.map((t) => t.kunde).filter(Boolean).map((k) => (recipientByKuerzel(k) || { kuerzel: k }).kuerzel))].sort();
    const groups = {};
    list.forEach((t) => { (groups[t.datum || ''] = groups[t.datum || ''] || []).push(t); });
    const sum = list.reduce((a, t) => a + (t.bruttoCent || 0), 0);
    const chip = (k, l) => `<button class="chip${ui.filter === k ? ' active' : ''}" data-act="filter" data-v="${k}">${l}</button>`;
    return `
      <h1>Fahrten</h1>
      <div class="chips">${chip('offen', 'Offen')}${chip('abgerechnet', 'Abgerechnet')}${chip('alle', 'Alle')}</div>
      <select id="kundeFilter" style="margin-bottom:12px">
        <option value="">Alle Kunden</option>
        ${kunden.map((k) => `<option value="${esc(k)}"${norm(ui.kunde) === norm(k) ? ' selected' : ''}>${esc(k)}${recipientByKuerzel(k) ? ' – ' + esc(recipientByKuerzel(k).name) : ''}</option>`).join('')}
        <option value="__ohne"${ui.kunde === '__ohne' ? ' selected' : ''}>Ohne Rechnungskunde</option>
      </select>
      ${list.length ? Object.keys(groups).map((d) => `<h3>${fmtDateLong(d)}</h3>` + groups[d].sort(sortTrips).map(tripRow).join('')).join('')
        : `<div class="empty">Keine Fahrten in dieser Ansicht.<br><br><button class="btn primary" data-act="goErfassen">Fahrt erfassen</button></div>`}
      ${list.length ? `<div class="sumbar"><span>${list.length} Fahrt${list.length === 1 ? '' : 'en'}</span><span class="spacer"></span><strong>${eur(sum)}</strong></div>` : ''}`;
  };
  AFTER.fahrten = () => { $('#kundeFilter').addEventListener('change', (e) => { ui.kunde = e.target.value; render(); }); };

  function tripRow(t) {
    const inv = t.invoiceId && invoiceById(t.invoiceId);
    const cls = inv ? 'done' : (t.kunde ? '' : 'bar');
    return `<div class="trip ${cls}" data-act="editTrip" data-id="${t.id}">
      <div class="zeit">${esc(t.zeit || '')}</div>
      <div class="main">
        <div class="route">${esc(t.start)}${t.ziel ? ' → ' + esc(t.ziel) : ''}</div>
        <div class="muted small">${esc(t.fahrgast || '')}${t.notiz ? ' · ' + esc(t.notiz) : ''}</div>
        <div style="margin-top:4px">${t.kunde ? `<span class="badge re">${esc(t.kunde)}</span> ` : '<span class="badge">ohne Kunde</span> '}${inv ? `<span class="badge ok">Rg. ${esc(inv.nummer)}</span>` : ''}</div>
      </div>
      <div class="preis">${t.bruttoCent != null ? eur(t.bruttoCent) : '<span class="badge re">Preis?</span>'}<div class="muted small">${t.mwst} %</div></div>
    </div>`;
  }

  VIEWS.rechnungen = () => {
    const list = S.invoices.slice().sort(numSort);
    const offen = S.trips.filter((t) => !t.invoiceId && t.kunde).length;
    return `
      <h1>Rechnungen</h1>
      <button class="btn primary block" data-act="newInvoice">＋ Neue Rechnung</button>
      <p class="muted small">Nächste Rechnungsnummer: <b>${esc(S.settings.naechsteNr)}</b> · ${offen} offene Rechnungsfahrt${offen === 1 ? '' : 'en'}</p>
      ${list.length ? list.map((inv) => {
        const tot = window.InvoicePDF.totals(inv.positionen);
        return `<div class="list-item" data-act="showInvoice" data-id="${inv.id}" style="cursor:pointer">
          <div class="nr">${esc(inv.nummer)}</div>
          <div class="main"><div class="big">${esc(inv.empfaenger.name || '–')}</div>
            <div class="muted small">${fmtDate(inv.datum)} · ${inv.positionen.length} Fahrt${inv.positionen.length === 1 ? '' : 'en'}</div></div>
          <div class="preis"><b>${eur(tot.brutto)}</b></div>
        </div>`;
      }).join('') : '<div class="empty">Noch keine Rechnungen erstellt.</div>'}`;
  };

  // Rechnung anlegen / bearbeiten
  function startInvoiceDraft(inv, rec) {
    if (inv) {
      ui.draft = { id: inv.id, nummer: String(inv.nummer), datum: inv.datum, recipientId: inv.empfaenger.id || '', selected: new Set(inv.tripIds), showAll: false };
    } else {
      ui.draft = { id: null, nummer: String(S.settings.naechsteNr), datum: today(), recipientId: rec ? rec.id : '', selected: new Set(), showAll: false };
      if (rec) S.trips.filter((t) => !t.invoiceId && norm(t.kunde) === norm(rec.kuerzel)).forEach((t) => ui.draft.selected.add(t.id));
    }
    go('rechnung-edit');
  }
  function draftCandidates() {
    const d = ui.draft;
    const rec = S.recipients.find((r) => r.id === d.recipientId);
    let list = S.trips.filter((t) => !t.invoiceId || t.invoiceId === d.id);
    if (!d.showAll && rec) list = list.filter((t) => norm(t.kunde) === norm(rec.kuerzel) || d.selected.has(t.id));
    return list.sort(sortTrips);
  }
  function numberTaken(nr, exceptId) {
    return S.invoices.some((i) => String(i.nummer).trim() === String(nr).trim() && i.id !== exceptId);
  }
  VIEWS['rechnung-edit'] = () => {
    const d = ui.draft;
    const rec = S.recipients.find((r) => r.id === d.recipientId);
    const cands = draftCandidates();
    const selTrips = S.trips.filter((t) => d.selected.has(t.id));
    const sum = selTrips.reduce((a, t) => a + (t.bruttoCent || 0), 0);
    const taken = numberTaken(d.nummer, d.id);
    const autoNr = String(S.settings.naechsteNr);
    return `
      <h1>${d.id ? 'Rechnung bearbeiten' : 'Neue Rechnung'}</h1>
      <div class="card">
        <label for="d_rec">Rechnungsempfänger</label>
        ${S.recipients.length ? `<select id="d_rec"><option value="">– bitte wählen –</option>${S.recipients.slice().sort((a, b) => a.kuerzel.localeCompare(b.kuerzel)).map((r) => `<option value="${r.id}"${r.id === d.recipientId ? ' selected' : ''}>${esc(r.kuerzel)} – ${esc(r.name)}</option>`).join('')}</select>`
          : `<div class="warnbox">Noch keine Kunden angelegt. <a href="#" data-act="goKunden">Kunden anlegen</a></div>`}
        ${rec ? `<p class="muted small" style="margin:6px 0 0">${esc([rec.zusatz, rec.strasse, rec.plzOrt].filter(Boolean).join(', '))}</p>` : ''}
        <div class="grid2">
          <div><label for="d_nr">Rechnungsnummer</label><input id="d_nr" value="${esc(d.nummer)}" inputmode="numeric" class="${taken ? 'warn' : ''}"></div>
          <div><label for="d_datum">Rechnungsdatum</label><input type="date" id="d_datum" value="${esc(d.datum)}"></div>
        </div>
        <p class="muted small" id="nrHint" style="margin:6px 0 0">${taken ? '<b style="color:var(--rot)">Diese Nummer ist schon vergeben.</b>' : (!d.id && d.nummer !== autoNr ? `Automatisch wäre ${esc(autoNr)} dran – du hast die Nummer manuell geändert.` : 'Die Nummer läuft automatisch weiter, du kannst sie aber ändern.')}</p>
      </div>
      <div class="card">
        <div class="row" style="align-items:center"><h2 style="margin:0">Fahrten auswählen</h2>
          <button class="btn small" data-act="draftAll" style="flex:0 0 auto">Alle</button>
          <button class="btn small" data-act="draftNone" style="flex:0 0 auto">Keine</button></div>
        <label style="display:flex;gap:8px;align-items:center;font-weight:500;color:var(--dunkel)"><input type="checkbox" id="d_all" ${d.showAll ? 'checked' : ''} style="width:20px;height:20px"> Auch Fahrten anderer Kunden zeigen</label>
        ${!rec && !d.showAll ? '<p class="muted small">Wähle oben einen Empfänger – dann erscheinen dessen offene Fahrten.</p>' : ''}
        ${(rec || d.showAll) ? (cands.length ? cands.map((t) => `
          <label class="trip ${t.kunde ? '' : 'bar'}" style="cursor:pointer;margin:0 0 8px;font-weight:400;color:inherit;font-size:16px">
            <input type="checkbox" data-trip="${t.id}" ${d.selected.has(t.id) ? 'checked' : ''}>
            <div class="main"><div class="route">${esc(t.start)}${t.ziel ? ' → ' + esc(t.ziel) : ''}</div>
              <div class="muted small">${fmtDate(t.datum)}${t.zeit ? ' · ' + esc(t.zeit) : ''} · ${esc(t.fahrgast || '')} ${t.kunde ? `<span class="badge re">${esc(t.kunde)}</span>` : ''}</div></div>
            <div class="preis">${t.bruttoCent != null ? eur(t.bruttoCent) : '<span class="badge re">Preis?</span>'}<div class="muted small">${t.mwst} %</div></div>
          </label>`).join('') : '<div class="empty">Keine offenen Fahrten für diesen Kunden.</div>') : ''}
      </div>
      <div class="sumbar"><span>${selTrips.length} Fahrt${selTrips.length === 1 ? '' : 'en'}<br><strong>${eur(sum)}</strong></span><span class="spacer"></span>
        <button class="btn" data-act="cancelDraft" style="flex:0 0 auto">Abbrechen</button>
        <button class="btn primary" data-act="saveInvoice" style="flex:0 0 auto">Speichern</button></div>`;
  };
  AFTER['rechnung-edit'] = () => {
    const d = ui.draft;
    const recSel = $('#d_rec');
    if (recSel) recSel.addEventListener('change', (e) => {
      d.recipientId = e.target.value;
      const rec = S.recipients.find((r) => r.id === d.recipientId);
      if (rec && !d.id) {
        d.selected = new Set(S.trips.filter((t) => !t.invoiceId && norm(t.kunde) === norm(rec.kuerzel)).map((t) => t.id));
      }
      render();
    });
    $('#d_nr').addEventListener('input', (e) => {
      d.nummer = e.target.value.trim();
      const taken = numberTaken(d.nummer, d.id);
      e.target.classList.toggle('warn', taken);
      $('#nrHint').innerHTML = taken ? '<b style="color:var(--rot)">Diese Nummer ist schon vergeben.</b>' : 'Nummer manuell geändert.';
    });
    $('#d_datum').addEventListener('change', (e) => { d.datum = e.target.value; });
    $('#d_all').addEventListener('change', (e) => { d.showAll = e.target.checked; render(); });
    $$('[data-trip]').forEach((cb) => cb.addEventListener('change', () => {
      if (cb.checked) d.selected.add(cb.dataset.trip); else d.selected.delete(cb.dataset.trip);
      const sel = S.trips.filter((t) => d.selected.has(t.id));
      $('.sumbar span').innerHTML = `${sel.length} Fahrt${sel.length === 1 ? '' : 'en'}<br><strong>${eur(sel.reduce((a, t) => a + (t.bruttoCent || 0), 0))}</strong>`;
    }));
  };

  function saveInvoice() {
    const d = ui.draft;
    const rec = S.recipients.find((r) => r.id === d.recipientId);
    if (!rec) return toast('Bitte einen Rechnungsempfänger wählen.', true);
    if (!d.nummer) return toast('Bitte eine Rechnungsnummer eingeben.', true);
    if (numberTaken(d.nummer, d.id)) return toast(`Rechnungsnummer ${d.nummer} ist schon vergeben.`, true);
    if (!d.datum) return toast('Bitte ein Rechnungsdatum angeben.', true);
    const trips = S.trips.filter((t) => d.selected.has(t.id)).sort(sortTrips);
    if (!trips.length) return toast('Bitte mindestens eine Fahrt auswählen.', true);
    const ohnePreis = trips.filter((t) => t.bruttoCent == null);
    if (ohnePreis.length) return toast(`${ohnePreis.length} Fahrt(en) ohne Preis – bitte erst unter „Fahrten“ ergänzen.`, true);
    const otherInv = trips.find((t) => t.invoiceId && t.invoiceId !== d.id);
    if (otherInv) return toast('Eine Fahrt gehört schon zu einer anderen Rechnung.', true);

    const id = d.id || uid();
    const inv = {
      id,
      nummer: d.nummer,
      datum: d.datum,
      empfaenger: { id: rec.id, kuerzel: rec.kuerzel, name: rec.name, zusatz: rec.zusatz || '', strasse: rec.strasse || '', plzOrt: rec.plzOrt || '' },
      positionen: trips.map((t) => ({ tripId: t.id, datum: t.datum, zeit: t.zeit, start: t.start, ziel: t.ziel, fahrgast: t.fahrgast, bruttoCent: t.bruttoCent, mwst: t.mwst })),
      tripIds: trips.map((t) => t.id),
      erstellt: d.id ? (invoiceById(d.id).erstellt) : new Date().toISOString(),
      geaendert: new Date().toISOString()
    };
    // Fahrten, die aus der Rechnung entfernt wurden, wieder freigeben
    S.trips.forEach((t) => { if (t.invoiceId === id && !d.selected.has(t.id)) t.invoiceId = null; });
    trips.forEach((t) => { t.invoiceId = id; });
    if (d.id) S.invoices = S.invoices.map((i) => (i.id === id ? inv : i));
    else S.invoices.push(inv);
    const n = parseInt(d.nummer, 10);
    if (!isNaN(n) && String(n) === d.nummer && n >= S.settings.naechsteNr) S.settings.naechsteNr = n + 1;
    save();
    ui.draft = null;
    go('rechnungen');
    showInvoice(id);
    toast(`Rechnung ${inv.nummer} gespeichert.`);
  }

  function showInvoice(id) {
    const inv = invoiceById(id);
    if (!inv) return;
    const t = window.InvoicePDF.totals(inv.positionen);
    const rates = Object.keys(t.groups).map(Number).sort((a, b) => a - b);
    openModal(`${modalHead('Rechnung ' + inv.nummer)}
      <div class="card">
        <b>${esc(inv.empfaenger.name)}</b><div class="muted small">${esc([inv.empfaenger.zusatz, inv.empfaenger.strasse, inv.empfaenger.plzOrt].filter(Boolean).join(', '))}</div>
        <p class="muted small">Rechnungsdatum ${fmtDate(inv.datum)} · ${inv.positionen.length} Fahrt${inv.positionen.length === 1 ? '' : 'en'}</p>
        <table class="sum">
          ${rates.map((r) => `<tr><td>Netto (${r} %)</td><td>${eur(t.groups[r].netto)}</td></tr><tr><td>USt ${r} %</td><td>${eur(t.groups[r].ust)}</td></tr>`).join('')}
          <tr class="total"><td>Gesamt brutto</td><td><span>${eur(t.brutto)}</span></td></tr>
        </table>
      </div>
      ${!S.settings.firma.name || !S.settings.firma.steuernr ? '<div class="warnbox">Firmenname oder Steuernummer fehlen noch – sie gehören auf jede Rechnung. <a href="#" data-act="goSettings">Jetzt eintragen</a></div>' : ''}
      ${!S.settings.bank.iban ? '<div class="warnbox">Noch keine Bankverbindung hinterlegt – sie fehlt dann auf der Rechnung. <a href="#" data-act="goSettings">Jetzt eintragen</a></div>' : ''}
      <div class="btns">
        <button class="btn primary" data-act="pdfDownload" data-id="${inv.id}">⬇ PDF herunterladen</button>
        ${!IN_ARTIFACT && window.InvoicePDF.canShare() ? `<button class="btn dark" data-act="pdfShare" data-id="${inv.id}">↗ Teilen</button>` : ''}
        ${!IN_ARTIFACT ? `<button class="btn" data-act="pdfView" data-id="${inv.id}">👁 Ansehen</button>` : ''}
      </div>
      <div class="btns">
        <button class="btn" data-act="editInvoice" data-id="${inv.id}">✎ Bearbeiten</button>
        <button class="btn danger" data-act="deleteInvoice" data-id="${inv.id}">Löschen</button>
      </div>
      <p class="muted small">Beim Bearbeiten kannst du Nummer, Datum, Empfänger und Fahrten ändern. Die Daten der Fahrten werden dabei neu übernommen.</p>`);
  }

  VIEWS.kunden = () => {
    const known = new Set(S.recipients.map((r) => norm(r.kuerzel)));
    const unknown = {};
    S.trips.forEach((t) => { if (t.kunde && !known.has(norm(t.kunde))) unknown[t.kunde.toUpperCase()] = (unknown[t.kunde.toUpperCase()] || 0) + 1; });
    const u = Object.keys(unknown);
    return `
      <h1>Rechnungskunden</h1>
      <p class="muted small">Das <b>Kürzel</b> verbindet die Fahrten mit dem Kunden – z. B. „ABC“ aus „25 RE ABC“ im Kalender.</p>
      <button class="btn primary block" data-act="newRecipient">＋ Kunde anlegen</button>
      ${u.length ? `<div class="infobox" style="margin-top:14px"><b>Kürzel ohne Kundendaten:</b><br>${u.map((k) => `<button class="btn small" style="margin:6px 6px 0 0" data-act="newRecipient" data-k="${esc(k)}">＋ ${esc(k)} (${unknown[k]} Fahrt${unknown[k] === 1 ? '' : 'en'})</button>`).join('')}</div>` : ''}
      <div style="margin-top:14px">
      ${S.recipients.length ? S.recipients.slice().sort((a, b) => a.kuerzel.localeCompare(b.kuerzel)).map((r) => {
        const open = S.trips.filter((t) => !t.invoiceId && norm(t.kunde) === norm(r.kuerzel)).length;
        return `<div class="list-item" data-act="editRecipient" data-id="${r.id}" style="cursor:pointer">
          <div class="nr" style="min-width:64px">${esc(r.kuerzel)}</div>
          <div class="main"><div class="big">${esc(r.name)}</div><div class="muted small">${esc([r.zusatz, r.strasse, r.plzOrt].filter(Boolean).join(', '))}</div></div>
          ${open ? `<span class="badge re">${open} offen</span>` : ''}
        </div>`;
      }).join('') : '<div class="empty">Noch keine Kunden angelegt.</div>'}
      </div>`;
  };

  function recipientModal(r) {
    r = r || {};
    openModal(`${modalHead(r.id ? 'Kunde bearbeiten' : 'Kunde anlegen')}
      <div class="card">
        <label for="r_k">Kürzel (wie im Kalender)</label><input id="r_k" value="${esc(r.kuerzel || '')}" placeholder="z. B. ABC" autocomplete="off">
        <label for="r_n">Firma / Name</label><input id="r_n" value="${esc(r.name || '')}" placeholder="z. B. Muster GmbH">
        <label for="r_z">Zusatz (z. B. Abteilung, z. Hd.)</label><input id="r_z" value="${esc(r.zusatz || '')}">
        <label for="r_s">Straße und Hausnummer</label><input id="r_s" value="${esc(r.strasse || '')}">
        <label for="r_o">PLZ und Ort</label><input id="r_o" value="${esc(r.plzOrt || '')}">
      </div>
      <div class="btns">
        <button class="btn primary" data-act="saveRecipient" data-id="${r.id || ''}">Speichern</button>
        ${r.id ? `<button class="btn danger" data-act="deleteRecipient" data-id="${r.id}">Löschen</button>` : ''}
      </div>`);
  }
  function saveRecipient(id) {
    const g = (s) => $(s).value.trim();
    const rec = { id: id || uid(), kuerzel: g('#r_k').toUpperCase(), name: g('#r_n'), zusatz: g('#r_z'), strasse: g('#r_s'), plzOrt: g('#r_o') };
    if (!rec.kuerzel || !rec.name) return toast('Bitte Kürzel und Name angeben.', true);
    if (S.recipients.some((r) => norm(r.kuerzel) === norm(rec.kuerzel) && r.id !== rec.id)) return toast('Dieses Kürzel gibt es schon.', true);
    const old = id && S.recipients.find((r) => r.id === id);
    if (old && norm(old.kuerzel) !== norm(rec.kuerzel)) {
      // Kürzel umbenannt: offene Fahrten mitziehen
      S.trips.forEach((t) => { if (norm(t.kunde) === norm(old.kuerzel)) t.kunde = rec.kuerzel; });
    }
    S.trips.forEach((t) => { if (norm(t.kunde) === norm(rec.kuerzel)) t.kunde = rec.kuerzel; });
    if (old) S.recipients = S.recipients.map((r) => (r.id === id ? rec : r)); else S.recipients.push(rec);
    save(); closeModal(); render(); toast('Kunde gespeichert.');
  }

  VIEWS.einstellungen = () => {
    const s = S.settings, F = s.firma, B = s.bank;
    const inp = (id, label, val, extra) => `<label for="${id}">${label}</label><input id="${id}" value="${esc(val == null ? '' : val)}" ${extra || ''}>`;
    return `
      <h1>Einstellungen</h1>
      <div class="card">
        <h2>Unternehmen</h2>
        ${inp('s_name', 'Name', F.name)}${inp('s_str', 'Straße', F.strasse)}${inp('s_ort', 'PLZ und Ort', F.plzOrt)}
        ${inp('s_st', 'Steuernummer', F.steuernr)}${inp('s_tel', 'Telefon (optional)', F.telefon, 'type="tel"')}${inp('s_mail', 'E-Mail (optional)', F.email, 'type="email"')}
      </div>
      <div class="card accent">
        <h2>Bankverbindung</h2>
        <p class="muted small">Wird nur auf diesem Gerät gespeichert und auf die Rechnung gedruckt.</p>
        ${inp('b_inh', 'Kontoinhaber', B.inhaber, 'placeholder="' + esc(F.name) + '"')}${inp('b_bank', 'Bank', B.bank)}
        ${inp('b_iban', 'IBAN', B.iban, 'autocomplete="off" placeholder="DE.. .... .... .... .... .."')}
        <p class="muted small hidden" id="ibanWarn" style="color:var(--rot)">Die IBAN scheint nicht zu stimmen – bitte prüfen.</p>
        ${inp('b_bic', 'BIC', B.bic, 'autocomplete="off"')}
      </div>
      <div class="card">
        <h2>Rechnung</h2>
        <div class="grid2">
          <div>${inp('s_nr', 'Nächste Rechnungsnummer', s.naechsteNr, 'inputmode="numeric"')}</div>
          <div>${inp('s_ziel', 'Zahlungsziel (Tage)', s.zahlungsziel, 'inputmode="numeric"')}</div>
        </div>
        <label for="s_mw">Standard-MwSt. für neue Fahrten</label>
        <select id="s_mw"><option value="7"${s.standardMwst == 7 ? ' selected' : ''}>7 %</option><option value="19"${s.standardMwst == 19 ? ' selected' : ''}>19 %</option></select>
        <label for="s_ein">Einleitungstext</label><textarea id="s_ein" rows="2">${esc(s.einleitung)}</textarea>
        <label for="s_sch">Schlusstext</label><textarea id="s_sch" rows="2">${esc(s.schlusstext)}</textarea>
      </div>
      <button class="btn primary block" data-act="saveSettings">Einstellungen speichern</button>
      <div class="card" style="margin-top:18px">
        <h2>Datensicherung</h2>
        ${Remote.ready
          ? '<div class="infobox">Speicherort: <b>dein privates Claude-Konto</b>. Die Daten sind auf allen Geräten sichtbar, auf denen du diese App in Claude öffnest. Eine zusätzliche Sicherungsdatei schadet trotzdem nicht.</div>'
          : '<p class="muted small">Alle Daten liegen <b>nur auf diesem Gerät</b>. Wenn der Browser-Speicher gelöscht wird oder das Handy verloren geht, sind sie weg. Speichere deshalb regelmäßig eine Sicherungsdatei, z. B. in Google Drive oder per Mail an dich selbst.</p>'}
        <p class="muted small">Gespeichert: ${S.trips.length} Fahrten · ${S.invoices.length} Rechnungen · ${S.recipients.length} Kunden<br>Letzte Sicherung: ${s.letzteSicherung ? fmtDate(s.letzteSicherung.slice(0, 10)) : 'noch nie'}</p>
        <div class="btns">
          <button class="btn dark" data-act="backup">⬇ Sicherung speichern</button>
          <label class="btn" for="restoreInput" style="margin:0">⬆ Sicherung laden</label>
          <input type="file" id="restoreInput" accept="application/json,.json" class="hidden">
        </div>
      </div>`;
  };
  AFTER.einstellungen = () => {
    $('#restoreInput').addEventListener('change', (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) restore(f); });
    const ib = $('#b_iban');
    const chk = () => $('#ibanWarn').classList.toggle('hidden', !ib.value.trim() || ibanValid(ib.value));
    ib.addEventListener('input', chk); chk();
  };

  function ibanValid(iban) {
    const s = iban.replace(/\s+/g, '').toUpperCase();
    if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(s)) return false;
    const r = s.slice(4) + s.slice(0, 4);
    let m = 0;
    for (const ch of r) {
      const v = /\d/.test(ch) ? ch : String(ch.charCodeAt(0) - 55);
      for (const d of v) m = (m * 10 + +d) % 97;
    }
    return m === 1;
  }
  function formatIban(iban) { return iban.replace(/\s+/g, '').toUpperCase().replace(/(.{4})/g, '$1 ').trim(); }

  function saveSettings() {
    const g = (id) => $('#' + id).value.trim();
    const s = S.settings;
    const nr = parseInt(g('s_nr'), 10);
    if (isNaN(nr) || nr < 1) return toast('Bitte eine gültige nächste Rechnungsnummer angeben.', true);
    s.firma = { name: g('s_name'), strasse: g('s_str'), plzOrt: g('s_ort'), steuernr: g('s_st'), telefon: g('s_tel'), email: g('s_mail') };
    s.bank = { inhaber: g('b_inh'), bank: g('b_bank'), iban: g('b_iban') ? formatIban(g('b_iban')) : '', bic: g('b_bic').toUpperCase() };
    s.naechsteNr = nr;
    const z = parseInt(g('s_ziel'), 10); s.zahlungsziel = isNaN(z) ? 14 : z;
    s.standardMwst = parseInt(g('s_mw'), 10);
    s.einleitung = g('s_ein'); s.schlusstext = g('s_sch');
    if (numberTaken(String(nr), null)) toast(`Hinweis: Nummer ${nr} ist schon vergeben – beim Erstellen bitte anpassen.`, true);
    else toast('Einstellungen gespeichert.');
    save(); render();
  }

  async function backup(el) {
    const jetzt = new Date().toISOString();
    const blob = new Blob([JSON.stringify({ app: 'taxi-rechnungen', version: 1, exportiert: jetzt, ...S }, null, 2)], { type: 'application/json' });
    await withBusy(el, async () => {
      if (await saveFile(`taxi-rechnungen-sicherung-${today()}.json`, blob)) {
        S.settings.letzteSicherung = jetzt;
        save(); render();
        toast('Sicherung gespeichert.');
      }
    });
  }
  function restore(file) {
    const fr = new FileReader();
    fr.onload = async () => {
      let d;
      try {
        d = JSON.parse(fr.result);
        if (!d || !d.settings || !Array.isArray(d.trips)) throw new Error();
      } catch (e) { toast('Diese Datei ist keine gültige Sicherung.', true); return; }
      const ok = await askConfirm(`Sicherung vom ${d.exportiert ? fmtDate(d.exportiert.slice(0, 10)) : '?'} laden?\n\n${d.trips.length} Fahrten, ${(d.invoices || []).length} Rechnungen.\n\nACHTUNG: Die aktuellen Daten werden dabei ersetzt.`, 'Sicherung laden');
      if (!ok) return;
      S = merge(d); save(); render(); toast('Sicherung geladen.');
    };
    fr.readAsText(file);
  }

  // ---------- Screenshot-Erkennung ----------
  async function runOcr(files) {
    openModal(`${modalHead('Screenshot wird gelesen …')}
      <p class="muted" id="ocrStatus">${IN_ARTIFACT ? 'Wird vorbereitet … Beim ersten Mal fragt Claude, ob die App Bilder an Claude senden darf.' : 'Texterkennung wird vorbereitet (beim ersten Mal ca. 10–20 Sekunden) …'}</p>
      <div class="progress"><div id="ocrBar"></div></div>`);
    const STATUS = { 'loading tesseract core': 'Lade Texterkennung …', 'initializing tesseract': 'Starte Texterkennung …', 'loading language traineddata': 'Lade deutsche Sprachdaten …', 'initializing api': 'Starte …', 'recognizing text': 'Lese Text …' };
    const all = [];
    // Im Artifact liest Claude den Screenshot; sonst die Texterkennung auf dem Gerät
    let sample = null;
    if (IN_ARTIFACT) {
      sample = await window.claude.use('sample');
      const lim = sample ? await sample.limits().catch(() => null) : null;
      if (!lim || !lim.images) sample = null;
    }
    try {
      if (sample) {
        for (let i = 0; i < files.length; i++) {
          const st = $('#ocrStatus'), bar = $('#ocrBar');
          if (st) st.textContent = `Claude liest Bild ${i + 1} von ${files.length} … (ca. 10–40 Sekunden)`;
          if (bar) bar.style.width = Math.round(((i + 0.5) / files.length) * 100) + '%';
          const res = await window.OCR.recognizeClaude(files[i], sample);
          res.entries.forEach((e) => { if (!e.datum) e.datum = res.datum || ''; all.push(e); });
        }
      } else for (let i = 0; i < files.length; i++) {
        const res = await window.OCR.recognize(files[i], (status, p) => {
          const st = $('#ocrStatus'), bar = $('#ocrBar');
          if (st) st.textContent = `Bild ${i + 1} von ${files.length}: ${STATUS[status] || status}`;
          if (bar) bar.style.width = Math.round(((i + (status === 'recognizing text' ? p : 0)) / files.length) * 100) + '%';
        });
        res.entries.forEach((e) => {
          if (!e.datum) e.datum = res.datum || '';
          all.push(e);
        });
      }
    } catch (e) {
      openModal(`${modalHead('Fehler')}<div class="warnbox">${esc(e.message || e)}</div>`);
      return;
    }
    // Gleiche Fahrt auf mehreren (überlappenden) Screenshots nur einmal übernehmen.
    // Schlüssel: Datum + Uhrzeit + Start + Ziel. Vollständige Einträge haben Vorrang vor abgeschnittenen.
    const key = (e) => [e.datum, e.zeit, norm(e.start), norm(e.ziel)].join('|');
    const unique = [];
    for (const e of all) {
      const i = unique.findIndex((u) => key(u) === key(e));
      if (i < 0) unique.push(e);
      else if (unique[i].unvollstaendig && !e.unvollstaendig) unique[i] = e;
    }
    unique.sort(sortTrips);
    ui.ocr = unique.map((e) => {
      const isRe = e.farbe === 'rot' || (e.farbe == null && e.zahlart === 'RE');
      const dup = S.trips.some((t) => t.datum === e.datum && t.zeit === e.zeit && norm(t.start) === norm(e.start) && norm(t.ziel) === norm(e.ziel));
      const r = recipientByKuerzel(e.kunde);
      return { ...e, kunde: r ? r.kuerzel : (e.kunde || '').toUpperCase(), sel: isRe && !dup, isRe, dup, mwst: S.settings.standardMwst };
    });
    showOcrReview();
  }

  function showOcrReview() {
    const list = ui.ocr;
    if (!list.length) {
      openModal(`${modalHead('Keine Fahrten gefunden')}<p>Im Bild wurden keine Einträge mit Uhrzeit (z. B. „07:30-07:30“) erkannt. Tipp: Screenshot direkt aus der Tagesansicht des Kalenders verwenden und nicht zuschneiden.</p>`);
      return;
    }
    const selCount = list.filter((e) => e.sel).length;
    openModal(`${modalHead(list.length + ' Einträge erkannt')}
      <p class="muted small">Rot markierte Rechnungsfahrten sind vorausgewählt. Bitte kurz prüfen – die Texterkennung kann sich bei Namen verlesen.</p>
      ${list.some((e) => !e.datum) ? `<div class="warnbox">Das Datum konnte nicht (bei allen Einträgen) gelesen werden. Bitte hier eintragen:
        <input type="date" id="ocrDatumAlle" style="margin-top:8px"></div>` : ''}
      ${list.map((e, i) => `
        <div class="ocr-entry ${e.sel ? 'sel' : ''}" data-i="${i}">
          <div class="head">
            <input type="checkbox" data-ocrsel="${i}" ${e.sel ? 'checked' : ''} aria-label="Übernehmen">
            <div style="flex:1"><b>${esc(e.zeit)}</b> ${esc(e.start)}${e.ziel ? ' → ' + esc(e.ziel) : ''}</div>
            ${e.dup ? '<span class="badge ok">schon erfasst</span>' : e.farbe === 'rot' ? '<span class="badge re">Rechnung</span>' : e.zahlart === 'BAR' ? '<span class="badge">Bar</span>' : e.isRe ? '<span class="badge re">RE</span>' : '<span class="badge">keine Rechnung</span>'}
          </div>
          <div class="fields ${e.sel ? '' : 'hidden'}">
            <div><label>Datum</label><input type="date" data-f="datum" value="${esc(e.datum)}"></div>
            <div><label>Uhrzeit</label><input type="time" data-f="zeit" value="${esc(e.zeit)}"></div>
            <div><label>Start</label><input data-f="start" value="${esc(e.start)}"></div>
            <div><label>Ziel</label><input data-f="ziel" value="${esc(e.ziel)}"></div>
            <div class="full"><label>Fahrgast</label><input data-f="fahrgast" value="${esc(e.fahrgast)}"></div>
            <div><label>Kunde (Kürzel)</label><input data-f="kunde" list="kuerzelList" value="${esc(e.kunde)}"></div>
            <div><label>Brutto (€)</label><input data-f="brutto" inputmode="decimal" value="${esc(centInput(e.bruttoCent))}"></div>
            <div><label>MwSt.</label><select data-f="mwst"><option value="7"${e.mwst == 7 ? ' selected' : ''}>7 %</option><option value="19"${e.mwst == 19 ? ' selected' : ''}>19 %</option></select></div>
            <div><label>Notiz</label><input data-f="notiz" value="${esc(e.notiz)}"></div>
            <details class="full"><summary class="muted small">Erkannter Originaltext</summary><div class="raw">${esc(e.raw)}</div></details>
          </div>
        </div>`).join('')}
      ${kuerzelDatalist()}
      <div class="btns"><button class="btn primary block" data-act="ocrTake" id="ocrTakeBtn">${selCount} Fahrt${selCount === 1 ? '' : 'en'} übernehmen</button></div>`);
    const alle = $('#ocrDatumAlle');
    if (alle) {
      $$('.ocr-entry [data-f="datum"]').forEach((inp) => { if (!inp.value) inp.dataset.leer = '1'; });
      alle.addEventListener('change', () => $$('.ocr-entry [data-f="datum"][data-leer]').forEach((inp) => { inp.value = alle.value; }));
    }
    $$('[data-ocrsel]').forEach((cb) => cb.addEventListener('change', () => {
      const box = cb.closest('.ocr-entry');
      box.classList.toggle('sel', cb.checked);
      $('.fields', box).classList.toggle('hidden', !cb.checked);
      const n = $$('[data-ocrsel]:checked').length;
      $('#ocrTakeBtn').textContent = `${n} Fahrt${n === 1 ? '' : 'en'} übernehmen`;
    }));
  }

  function ocrTake() {
    const boxes = $$('.ocr-entry');
    const neu = [];
    for (const box of boxes) {
      if (!$('[data-ocrsel]', box).checked) continue;
      const f = (k) => { const el = $(`[data-f="${k}"]`, box); return el ? el.value.trim() : ''; };
      const kunde = f('kunde'); const r = recipientByKuerzel(kunde);
      const t = {
        id: uid(), datum: f('datum'), zeit: f('zeit'), start: f('start'), ziel: f('ziel'), fahrgast: f('fahrgast'),
        kunde: r ? r.kuerzel : kunde.toUpperCase(), bruttoCent: f('brutto') ? P.parseMoney(f('brutto')) : null,
        mwst: parseInt(f('mwst'), 10) || 7, notiz: f('notiz'), invoiceId: null, quelle: 'screenshot', erstellt: new Date().toISOString()
      };
      if (!t.datum) { toast('Bei einer Fahrt fehlt das Datum.', true); return; }
      neu.push(t);
    }
    if (!neu.length) return toast('Keine Fahrt ausgewählt.', true);
    S.trips.push(...neu);
    save(); ui.ocr = []; closeModal();
    ui.filter = 'offen'; ui.kunde = '';
    go('fahrten');
    const ohne = neu.filter((t) => t.bruttoCent == null).length;
    toast(`${neu.length} Fahrt${neu.length === 1 ? '' : 'en'} übernommen.${ohne ? ` ${ohne} davon ohne Preis – bitte ergänzen.` : ''}`, !!ohne);
  }

  // ---------- Aktionen ----------
  function quickParse() {
    const txt = $('#quickText').value.trim();
    if (!txt) return toast('Bitte zuerst eine Fahrt eintippen.', true);
    const q = P.parseQuickText(txt, new Date());
    const set = (k, v) => {
      if (v == null || v === '') return;
      const el = $('#n_' + k);
      el.value = v;
      el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
    };
    set('datum', q.datum); set('zeit', q.zeit); set('start', q.start); set('ziel', q.ziel); set('fahrgast', q.fahrgast);
    const r = recipientByKuerzel(q.kunde);
    set('kunde', r ? r.kuerzel : (q.kunde || '').toUpperCase());
    if (q.bruttoCent != null) set('brutto', centInput(q.bruttoCent));
    set('notiz', q.notiz);
    $('#n_brutto').dispatchEvent(new Event('input'));
    $('#tripCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
    toast('Bitte prüfen und dann „Fahrt speichern“.');
  }

  function saveNewTrip() {
    const t = readTripForm('n_');
    const err = validateTrip(t);
    if (err) return toast(err, true);
    S.trips.push({ id: uid(), ...t, invoiceId: null, quelle: 'eingabe', erstellt: new Date().toISOString() });
    save();
    ui.tripDraft = { datum: t.datum, mwst: t.mwst };
    render();
    toast(`Fahrt gespeichert${t.kunde ? ' (Kunde ' + t.kunde + ')' : ''}.`);
  }

  function editTrip(id) {
    const t = tripById(id);
    if (!t) return;
    const inv = t.invoiceId && invoiceById(t.invoiceId);
    openModal(`${modalHead('Fahrt bearbeiten')}
      ${inv ? `<div class="infobox">Diese Fahrt ist in <b>Rechnung ${esc(inv.nummer)}</b>. Änderungen hier landen erst in der Rechnung, wenn du die Rechnung öffnest und neu speicherst.</div>` : ''}
      <div class="panel">${tripForm(t, 'e_')}</div>
      <div class="btns">
        <button class="btn primary" data-act="updateTrip" data-id="${t.id}">Speichern</button>
        ${inv ? '' : `<button class="btn danger" data-act="deleteTrip" data-id="${t.id}">Löschen</button>`}
      </div>`);
    bindTripForm('e_');
  }
  function updateTrip(id) {
    const t = tripById(id);
    const n = readTripForm('e_');
    const err = validateTrip(n);
    if (err) return toast(err, true);
    Object.assign(t, n);
    save(); closeModal(); render(); toast('Fahrt gespeichert.');
  }

  const ACTIONS = {
    closeModal,
    goSettings: () => { closeModal(); go('einstellungen'); },
    goFahrten: () => go('fahrten'),
    goErfassen: () => go('erfassen'),
    goKunden: () => go('kunden'),
    quickParse,
    saveTrip: saveNewTrip,
    filter: (el) => { ui.filter = el.dataset.v; render(); },
    editTrip: (el) => editTrip(el.dataset.id),
    updateTrip: (el) => updateTrip(el.dataset.id),
    deleteTrip: async (el) => {
      const t = tripById(el.dataset.id);
      if (!t || !(await askConfirm(`Fahrt „${t.start} → ${t.ziel}“ vom ${fmtDate(t.datum)} wirklich löschen?`, 'Löschen'))) return;
      S.trips = S.trips.filter((x) => x.id !== t.id); save(); closeModal(); render(); toast('Fahrt gelöscht.');
    },
    newInvoice: () => startInvoiceDraft(null),
    invoiceFor: (el) => {
      const rec = recipientByKuerzel(el.dataset.k);
      if (rec) return startInvoiceDraft(null, rec);
      recipientModal({ kuerzel: el.dataset.k });
      toast(`Für „${el.dataset.k}“ fehlt noch die Adresse – bitte zuerst anlegen.`);
    },
    editInvoice: (el) => { closeModal(); startInvoiceDraft(invoiceById(el.dataset.id)); },
    cancelDraft: () => { ui.draft = null; go('rechnungen'); },
    draftAll: () => { draftCandidates().forEach((t) => ui.draft.selected.add(t.id)); render(); },
    draftNone: () => { ui.draft.selected.clear(); render(); },
    saveInvoice,
    showInvoice: (el) => showInvoice(el.dataset.id),
    deleteInvoice: async (el) => {
      const inv = invoiceById(el.dataset.id);
      if (!inv) return;
      if (!(await askConfirm(`Rechnung ${inv.nummer} wirklich löschen?\n\nDie Fahrten werden wieder als „offen“ markiert. Die Rechnungsnummer wird nicht automatisch zurückgesetzt – das kannst du unter „Mehr“ selbst tun.`, 'Löschen'))) return;
      S.trips.forEach((t) => { if (t.invoiceId === inv.id) t.invoiceId = null; });
      S.invoices = S.invoices.filter((i) => i.id !== inv.id);
      save(); closeModal(); render(); toast(`Rechnung ${inv.nummer} gelöscht.`);
    },
    pdfDownload: async (el) => {
      await withBusy(el, async () => {
        const inv = invoiceById(el.dataset.id);
        const blob = await window.InvoicePDF.blob(inv, S.settings);
        if (await saveFile(window.InvoicePDF.fileName(inv), blob)) toast('PDF gespeichert.');
      });
    },
    pdfShare: async (el) => {
      await withBusy(el, async () => {
        try { await window.InvoicePDF.share(invoiceById(el.dataset.id), S.settings); }
        catch (e) { if (e && e.name !== 'AbortError') throw e; }
      });
    },
    pdfView: async (el) => {
      const w = window.open('', '_blank');
      await withBusy(el, async () => {
        const url = await window.InvoicePDF.blobUrl(invoiceById(el.dataset.id), S.settings);
        if (w) w.location.href = url; else window.location.href = url;
      });
    },
    newRecipient: (el) => recipientModal({ kuerzel: el.dataset.k || '' }),
    editRecipient: (el) => recipientModal(S.recipients.find((r) => r.id === el.dataset.id)),
    saveRecipient: (el) => saveRecipient(el.dataset.id),
    deleteRecipient: async (el) => {
      const r = S.recipients.find((x) => x.id === el.dataset.id);
      if (!r || !(await askConfirm(`Kunde „${r.name}“ löschen?\n\nBestehende Rechnungen bleiben unverändert.`, 'Löschen'))) return;
      S.recipients = S.recipients.filter((x) => x.id !== r.id); save(); closeModal(); render(); toast('Kunde gelöscht.');
    },
    saveSettings,
    backup,
    ocrTake
  };

  async function withBusy(el, fn) {
    const txt = el.textContent;
    el.disabled = true; el.textContent = 'Einen Moment …';
    try { await fn(); } catch (e) { toast(e.message || 'Fehler beim Erstellen des PDFs.', true); }
    finally { el.disabled = false; el.textContent = txt; }
  }

  document.addEventListener('click', async (e) => {
    const tabBtn = e.target.closest('#tabbar button');
    if (tabBtn) {
      if (tab === 'rechnung-edit' && ui.draft && !(await askConfirm('Die Rechnung ist noch nicht gespeichert. Trotzdem verlassen?', 'Verlassen'))) return;
      ui.draft = null; go(tabBtn.dataset.tab); return;
    }
    const el = e.target.closest('[data-act]');
    if (!el) return;
    if (el.tagName === 'A') e.preventDefault();
    const fn = ACTIONS[el.dataset.act];
    if (fn) fn(el, e);
  });


  render();
  initRemote();
})();
