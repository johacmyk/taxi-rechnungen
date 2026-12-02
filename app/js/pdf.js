/* PDF-Rechnung mit jsPDF */
(function (root) {
  'use strict';
  const JSPDF_URL = 'https://cdn.jsdelivr.net/npm/jspdf@2.5.2/dist/jspdf.umd.min.js';
  const GELB = [255, 200, 0], DUNKEL = [29, 29, 31], GRAU = [110, 110, 115], HELL = [246, 246, 242];
  let logoPng = null;

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      if (root.jspdf) return resolve();
      const s = document.createElement('script');
      s.src = src; s.onload = resolve;
      s.onerror = () => reject(new Error('PDF-Programm konnte nicht geladen werden. Bitte Internetverbindung prüfen.'));
      document.head.appendChild(s);
    });
  }

  function getLogo() {
    if (logoPng) return Promise.resolve(logoPng);
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const c = document.createElement('canvas');
        c.width = 320; c.height = 240;
        c.getContext('2d').drawImage(img, 0, 0, 320, 240);
        logoPng = c.toDataURL('image/png');
        resolve(logoPng);
      };
      img.onerror = () => resolve(null);
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(root.TaxiLogo.svg({ width: 512, height: 384 }));
    });
  }

  const fmtDate = (iso) => { if (!iso) return ''; const [y, m, d] = iso.split('-'); return `${d}.${m}.${y}`; };
  const eur = (c) => root.Parse.formatMoney(c);

  /* Summen je Steuersatz: Umsatzsteuer wird aus der Brutto-Summe des Satzes berechnet
     (nicht pro Fahrt gerundet). Netto + USt ergibt immer genau Brutto. */
  function totals(positionen) {
    const sums = {};
    for (const p of positionen) sums[p.mwst] = (sums[p.mwst] || 0) + (p.bruttoCent || 0);
    const groups = {};
    let netto = 0, ust = 0, brutto = 0;
    for (const rate of Object.keys(sums)) {
      const s = root.Parse.splitGross(sums[rate], Number(rate));
      groups[rate] = s;
      netto += s.netto; ust += s.ust; brutto += s.brutto;
    }
    return { groups, netto, ust, brutto };
  }

  function checker(doc, y, h) {
    const size = h;
    for (let x = 0, i = 0; x < 210; x += size, i++) {
      doc.setFillColor(...(i % 2 ? DUNKEL : GELB));
      doc.rect(x, y, size, h / 2, 'F');
      doc.setFillColor(...(i % 2 ? GELB : DUNKEL));
      doc.rect(x, y + h / 2, size, h / 2, 'F');
    }
  }

  async function build(inv, settings) {
    await loadScript(JSPDF_URL);
    const logo = await getLogo();
    const { jsPDF } = root.jspdf;
    const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
    const F = settings.firma || {}, B = settings.bank || {};
    const L = 20, R = 190, W = R - L;

    doc.setProperties({ title: `Rechnung ${inv.nummer}`, author: F.name || '' });

    // ---- Kopf ----
    checker(doc, 0, 6);
    if (logo) doc.addImage(logo, 'PNG', R - 36, 13, 36, 27, 'logo', 'FAST');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(20); doc.setTextColor(...DUNKEL);
    doc.text(F.name || '', L, 24);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(...GRAU);
    const kopf = [F.strasse, F.plzOrt].filter(Boolean).join(' · ');
    doc.text(kopf, L, 30);
    const kontakt = [F.telefon && 'Tel. ' + F.telefon, F.email].filter(Boolean).join(' · ');
    if (kontakt) doc.text(kontakt, L, 35);
    doc.setFillColor(...GELB); doc.rect(L, 39, 28, 1.6, 'F');

    // ---- Empfänger ----
    doc.setFontSize(7.5); doc.setTextColor(...GRAU);
    doc.text([F.name, F.strasse, F.plzOrt].filter(Boolean).join(' · '), L, 52);
    doc.setDrawColor(200); doc.setLineWidth(0.2); doc.line(L, 53.2, L + 85, 53.2);
    const r = inv.empfaenger || {};
    doc.setFontSize(11); doc.setTextColor(...DUNKEL);
    let ry = 60;
    doc.setFont('helvetica', 'bold'); doc.text(r.name || '', L, ry); ry += 5.5;
    doc.setFont('helvetica', 'normal');
    for (const z of [r.zusatz, r.strasse, r.plzOrt]) { if (z) { doc.text(z, L, ry); ry += 5.5; } }

    // ---- Infobox rechts ----
    const bx = 110, bw = R - bx;
    doc.setFillColor(...HELL); doc.roundedRect(bx, 48, bw, 38, 2, 2, 'F');
    doc.setFillColor(...GELB); doc.rect(bx, 48, 1.8, 38, 'F');
    const zeitraum = (() => {
      const ds = inv.positionen.map((p) => p.datum).filter(Boolean).sort();
      if (!ds.length) return '';
      return ds[0] === ds[ds.length - 1] ? fmtDate(ds[0]) : `${fmtDate(ds[0])} – ${fmtDate(ds[ds.length - 1])}`;
    })();
    const info = [
      ['Rechnungs-Nr.', String(inv.nummer)],
      ['Rechnungsdatum', fmtDate(inv.datum)],
      ['Leistungszeitraum', zeitraum],
      ['Steuernummer', F.steuernr || ''],
      r.kuerzel ? ['Kunden-Kürzel', r.kuerzel] : null
    ].filter(Boolean);
    doc.setFontSize(9);
    info.forEach(([k, v], i) => {
      const y = 55 + i * 6.6;
      doc.setFont('helvetica', 'normal'); doc.setTextColor(...GRAU); doc.text(k, bx + 5, y);
      doc.setFont('helvetica', 'bold'); doc.setTextColor(...DUNKEL); doc.text(v, R - 4, y, { align: 'right' });
    });

    // ---- Titel ----
    let y = 100;
    doc.setFont('helvetica', 'bold'); doc.setFontSize(18); doc.setTextColor(...DUNKEL);
    doc.text(`Rechnung Nr. ${inv.nummer}`, L, y);
    y += 7;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(60);
    const intro = doc.splitTextToSize(settings.einleitung || 'Vielen Dank für Ihren Auftrag. Für die folgenden Taxifahrten berechne ich Ihnen:', W);
    doc.text(intro, L, y); y += intro.length * 4.6 + 4;

    // ---- Tabelle ----
    const cols = [
      { k: 'pos', t: 'Pos.', w: 8 },
      { k: 'datum', t: 'Datum', w: 19 },
      { k: 'strecke', t: 'Fahrt (Start – Ziel)', w: 58 },
      { k: 'fahrgast', t: 'Fahrgast', w: 37 },
      { k: 'satz', t: 'USt-Satz', w: 13, a: 'right' },
      { k: 'netto', t: 'Netto', w: 17, a: 'right' },
      { k: 'brutto', t: 'Brutto', w: 18, a: 'right' }
    ];
    const head = () => {
      doc.setFillColor(...DUNKEL); doc.rect(L, y, W, 8, 'F');
      doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5); doc.setTextColor(...GELB);
      let x = L;
      for (const c of cols) {
        const tx = c.a === 'right' ? x + c.w - 1.5 : x + 1.5;
        doc.text(c.t, tx, y + 5.4, { align: c.a === 'right' ? 'right' : 'left' });
        x += c.w;
      }
      y += 8;
    };
    const PAGE_BOTTOM = 262;
    const newPage = () => {
      doc.addPage(); checker(doc, 0, 4); y = 16;
      doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(...GRAU);
      doc.text(`Rechnung Nr. ${inv.nummer} – Fortsetzung`, L, y); y += 5;
      head();
    };
    head();
    doc.setFontSize(8.8);
    inv.positionen.forEach((p, i) => {
      const s = root.Parse.splitGross(p.bruttoCent || 0, p.mwst);
      const cell = {
        pos: [String(i + 1)],
        datum: [fmtDate(p.datum)].concat(p.zeit ? [p.zeit + ' Uhr'] : []),
        strecke: doc.splitTextToSize(`${p.start || ''}${p.ziel ? ' – ' + p.ziel : ''}`, 58 - 3),
        fahrgast: doc.splitTextToSize(p.fahrgast || '', 37 - 3),
        satz: [p.mwst + ' %'], netto: [eur(s.netto)], brutto: [eur(s.brutto)]
      };
      const nLines = Math.max(...Object.values(cell).map((a) => a.length));
      const h = nLines * 3.9 + 3.4;
      if (y + h > PAGE_BOTTOM) newPage();
      if (i % 2 === 1) { doc.setFillColor(...HELL); doc.rect(L, y, W, h, 'F'); }
      let x = L;
      for (const c of cols) {
        doc.setFont('helvetica', c.k === 'brutto' || c.k === 'strecke' ? 'bold' : 'normal');
        doc.setTextColor(...(c.k === 'datum' || c.k === 'pos' ? [90, 90, 95] : DUNKEL));
        const lines = cell[c.k];
        lines.forEach((ln, li) => {
          if (c.k === 'datum' && li > 0) { doc.setFontSize(7.6); doc.setTextColor(...GRAU); }
          const tx = c.a === 'right' ? x + c.w - 1.5 : x + 1.5;
          doc.text(ln, tx, y + 4.6 + li * 3.9, { align: c.a === 'right' ? 'right' : 'left' });
          doc.setFontSize(8.8);
        });
        x += c.w;
      }
      y += h;
    });
    doc.setDrawColor(...DUNKEL); doc.setLineWidth(0.4); doc.line(L, y, R, y);

    // ---- Summen ----
    const t = totals(inv.positionen);
    const rates = Object.keys(t.groups).map(Number).sort((a, b) => a - b);
    const sumRows = [];
    for (const rt of rates) {
      sumRows.push([`Nettobetrag (${rt} % USt)`, eur(t.groups[rt].netto)]);
      sumRows.push([`Umsatzsteuer ${rt} %`, eur(t.groups[rt].ust)]);
    }
    if (rates.length > 1) sumRows.unshift(['Summe netto', eur(t.netto)]);
    const needed = sumRows.length * 5.6 + 18 + 40;
    if (y + needed > PAGE_BOTTOM + 8) newPageNoHead();
    function newPageNoHead() { doc.addPage(); checker(doc, 0, 4); y = 20; }
    y += 7;
    const sx = 115;
    doc.setFontSize(9.5);
    for (const [k, v] of sumRows) {
      doc.setFont('helvetica', 'normal'); doc.setTextColor(...GRAU); doc.text(k, sx, y);
      doc.setTextColor(...DUNKEL); doc.text(v, R - 2, y, { align: 'right' });
      y += 5.6;
    }
    y += 1;
    doc.setFillColor(...GELB); doc.roundedRect(sx - 3, y - 1, R - sx + 3, 10, 1.5, 1.5, 'F');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(11.5); doc.setTextColor(...DUNKEL);
    doc.text('Gesamtbetrag (brutto)', sx, y + 5.8);
    doc.text(eur(t.brutto), R - 2, y + 5.8, { align: 'right' });
    y += 18;

    // ---- Zahlungshinweis ----
    doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(50);
    const ziel = settings.zahlungsziel != null ? Number(settings.zahlungsziel) : 14;
    let faellig = '';
    if (inv.datum && ziel > 0) {
      const d = new Date(inv.datum + 'T12:00:00'); d.setDate(d.getDate() + ziel);
      faellig = fmtDate(root.Parse.isoDate(d));
    }
    const pay = ziel > 0
      ? `Bitte überweisen Sie den Gesamtbetrag bis zum ${faellig} unter Angabe der Rechnungsnummer ${inv.nummer} auf das unten genannte Konto.`
      : `Bitte überweisen Sie den Gesamtbetrag umgehend unter Angabe der Rechnungsnummer ${inv.nummer} auf das unten genannte Konto.`;
    const payLines = doc.splitTextToSize(pay, W);
    doc.text(payLines, L, y); y += payLines.length * 4.8 + 3;
    if (B.iban) {
      doc.setFillColor(...HELL); doc.roundedRect(L, y, W, 14, 2, 2, 'F');
      doc.setFontSize(9.5); doc.setTextColor(...DUNKEL);
      doc.setFont('helvetica', 'bold'); doc.text('Bankverbindung', L + 4, y + 5.5);
      doc.setFont('helvetica', 'normal');
      doc.text([`Kontoinhaber: ${B.inhaber || F.name || ''}`, B.bank ? `Bank: ${B.bank}` : ''].filter(Boolean).join('   ·   '), L + 4, y + 10.5);
      doc.text([`IBAN: ${B.iban}`, B.bic ? `BIC: ${B.bic}` : ''].filter(Boolean).join('   ·   '), R - 4, y + 5.5, { align: 'right' });
      y += 18;
    }
    if (settings.schlusstext) {
      doc.setFontSize(10); doc.setTextColor(50);
      const sl = doc.splitTextToSize(settings.schlusstext, W);
      if (y + sl.length * 4.8 < PAGE_BOTTOM + 8) doc.text(sl, L, y + 2);
    }

    // ---- Fußzeile auf jeder Seite ----
    const pages = doc.getNumberOfPages();
    for (let pg = 1; pg <= pages; pg++) {
      doc.setPage(pg);
      const fy = 276;
      doc.setDrawColor(...GELB); doc.setLineWidth(0.8); doc.line(L, fy, R, fy);
      doc.setFontSize(7.5); doc.setTextColor(...GRAU); doc.setFont('helvetica', 'normal');
      const col1 = [F.name, F.strasse, F.plzOrt].filter(Boolean);
      const col2 = [F.steuernr && 'Steuernummer: ' + F.steuernr, F.telefon && 'Tel.: ' + F.telefon, F.email && 'E-Mail: ' + F.email].filter(Boolean);
      const col3 = [B.bank, B.iban && 'IBAN: ' + B.iban, B.bic && 'BIC: ' + B.bic].filter(Boolean);
      doc.text(col1, L, fy + 5);
      doc.text(col2, L + 58, fy + 5);
      doc.text(col3, L + 116, fy + 5);
      doc.text(`Seite ${pg} von ${pages}`, R, 292, { align: 'right' });
    }
    return doc;
  }

  function fileName(inv) {
    const n = String(inv.empfaenger && (inv.empfaenger.kuerzel || inv.empfaenger.name) || '').replace(/[^A-Za-z0-9ÄÖÜäöüß_-]+/g, '_');
    return `Rechnung_${inv.nummer}${n ? '_' + n : ''}.pdf`;
  }

  async function download(inv, settings) {
    const doc = await build(inv, settings);
    doc.save(fileName(inv));
  }

  async function share(inv, settings) {
    const doc = await build(inv, settings);
    const file = new File([doc.output('blob')], fileName(inv), { type: 'application/pdf' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: `Rechnung ${inv.nummer}` });
      return true;
    }
    doc.save(fileName(inv));
    return false;
  }

  async function blob(inv, settings) {
    const doc = await build(inv, settings);
    return doc.output('blob');
  }

  async function blobUrl(inv, settings) {
    const doc = await build(inv, settings);
    return URL.createObjectURL(doc.output('blob'));
  }

  root.InvoicePDF = { build, download, share, blob, blobUrl, fileName, totals, canShare: () => !!(navigator.canShare) };
})(window);
