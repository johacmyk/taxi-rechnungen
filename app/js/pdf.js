/* PDF-Rechnung mit jsPDF – Design „Taxi Elfenbein“ (ruhiges A4-Blatt, DIN 5008 Form B) */
(function (root) {
  'use strict';
  const JSPDF_URL = 'https://cdn.jsdelivr.net/npm/jspdf@2.5.2/dist/jspdf.umd.min.js';
  const INK = [26, 24, 19], MUT = [108, 102, 87], LIGHT = [138, 132, 115], YEL = [246, 196, 0];
  const LINE = [228, 221, 203], ROWLINE = [236, 230, 214], ROWBG = [250, 247, 239], FOLD = [201, 194, 174];

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      if (root.jspdf) return resolve();
      const s = document.createElement('script');
      s.src = src; s.onload = resolve;
      s.onerror = () => reject(new Error('PDF-Programm konnte nicht geladen werden. Bitte Internetverbindung prüfen.'));
      document.head.appendChild(s);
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

  /* gelbes „TAXI“-Dachschild */
  function roofSign(doc, xRight, y) {
    const w = 25, h = 8;
    doc.setFillColor(...YEL);
    doc.roundedRect(xRight - w, y, w, h, 1.3, 1.3, 'F');
    doc.rect(xRight - w, y + h - 2, w, 2, 'F'); // untere Ecken eckiger, wie ein Dachschild
    doc.setFont('helvetica', 'bold'); doc.setFontSize(9.5); doc.setTextColor(...INK);
    const cs = 1.1;
    const tw = doc.getTextWidth('TAXI') + cs * 3;
    doc.text('TAXI', xRight - w / 2 - tw / 2, y + 5.6, { charSpace: cs });
  }

  async function build(inv, settings) {
    await loadScript(JSPDF_URL);
    const { jsPDF } = root.jspdf;
    const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
    const F = settings.firma || {}, B = settings.bank || {};
    const L = 20, R = 190, W = R - L;

    doc.setProperties({ title: `Rechnung ${inv.nummer}`, author: F.name || '' });

    // ---- Kopf ----
    doc.setFont('helvetica', 'bold'); doc.setFontSize(22); doc.setTextColor(...INK);
    doc.text(F.name || '', L, 24);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.setTextColor(...MUT);
    doc.text([F.strasse, F.plzOrt].filter(Boolean).join(', '), L, 30);
    roofSign(doc, R, 17);

    // ---- Empfänger (Fensterbereich) ----
    doc.setFontSize(7); doc.setTextColor(...LIGHT);
    doc.text([F.name, F.strasse, F.plzOrt].filter(Boolean).join(', '), L, 50);
    const r = inv.empfaenger || {};
    let ry = 57;
    doc.setFontSize(11); doc.setTextColor(...INK);
    doc.setFont('helvetica', 'bold'); doc.text(r.name || '', L, ry); ry += 5.4;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(10.5);
    for (const z of [r.zusatz, r.strasse, r.plzOrt]) { if (z) { doc.text(z, L, ry); ry += 5.2; } }

    // ---- Rechnungsdaten rechts ----
    const zeitraum = (() => {
      const ds = inv.positionen.map((p) => p.datum).filter(Boolean).sort();
      if (!ds.length) return '';
      return ds[0] === ds[ds.length - 1] ? fmtDate(ds[0]) : `${fmtDate(ds[0])} – ${fmtDate(ds[ds.length - 1])}`;
    })();
    const info = [
      ['Rechnungs-Nr.', String(inv.nummer)],
      ['Rechnungsdatum', fmtDate(inv.datum)],
      ['Leistungszeitraum', zeitraum],
      ['Steuernummer', F.steuernr || '']
    ];
    const mx = 118, my = 51, mh = 5.6;
    doc.setDrawColor(...LINE); doc.setLineWidth(0.3);
    doc.line(mx, my - 4, mx, my + (info.length - 1) * mh + 1.5);
    doc.setFontSize(9);
    info.forEach(([k, v], i) => {
      const y = my + i * mh;
      doc.setFont('helvetica', 'normal'); doc.setTextColor(...LIGHT); doc.text(k, mx + 4, y);
      doc.setFont('helvetica', 'bold'); doc.setTextColor(...INK); doc.text(v, R, y, { align: 'right' });
    });

    // ---- Titel ----
    let y = 98;
    doc.setFont('helvetica', 'bold'); doc.setFontSize(24); doc.setTextColor(...INK);
    doc.text(`Rechnung Nr. ${inv.nummer}`, L, y);
    y += 7.5;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(74, 70, 60);
    const intro = doc.splitTextToSize(settings.einleitung || 'Vielen Dank für Ihren Auftrag. Für die folgenden Taxifahrten berechne ich Ihnen:', W);
    doc.text(intro, L, y); y += intro.length * 4.6 + 5;

    // ---- Tabelle ----
    const cols = [
      { k: 'pos', t: 'Pos.', w: 9 },
      { k: 'datum', t: 'Datum', w: 20 },
      { k: 'strecke', t: 'Fahrt (Start – Ziel)', w: 57 },
      { k: 'fahrgast', t: 'Fahrgast', w: 36 },
      { k: 'satz', t: 'USt', w: 14, a: 'right' },
      { k: 'netto', t: 'Netto', w: 17, a: 'right' },
      { k: 'brutto', t: 'Brutto', w: 17, a: 'right' }
    ];
    const head = () => {
      doc.setFont('helvetica', 'bold'); doc.setFontSize(8); doc.setTextColor(...LIGHT);
      let x = L;
      for (const c of cols) {
        doc.text(c.t, c.a === 'right' ? x + c.w - 1.5 : x + 1.5, y, { align: c.a === 'right' ? 'right' : 'left' });
        x += c.w;
      }
      y += 2.4;
      doc.setDrawColor(...INK); doc.setLineWidth(0.3); doc.line(L, y, R, y);
    };
    const PAGE_BOTTOM = 262;
    const newPage = (withHead) => {
      doc.addPage(); y = 22;
      doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(...LIGHT);
      doc.text(`Rechnung Nr. ${inv.nummer} – Fortsetzung`, L, y);
      roofSign(doc, R, 16);
      y += 12;
      if (withHead) head();
    };
    head();
    inv.positionen.forEach((p, i) => {
      const s = root.Parse.splitGross(p.bruttoCent || 0, p.mwst);
      doc.setFontSize(9);
      const cell = {
        pos: [String(i + 1)],
        datum: [fmtDate(p.datum)].concat(p.zeit ? [p.zeit + ' Uhr'] : []),
        strecke: doc.splitTextToSize(`${p.start || ''}${p.ziel ? ' – ' + p.ziel : ''}`, 57 - 3),
        fahrgast: doc.splitTextToSize(p.fahrgast || '', 36 - 3),
        satz: [p.mwst + ' %'], netto: [eur(s.netto)], brutto: [eur(s.brutto)]
      };
      const nLines = Math.max(...Object.values(cell).map((a) => a.length));
      const h = nLines * 4 + 4.6;
      if (y + h > PAGE_BOTTOM) newPage(true);
      if (i % 2 === 1) { doc.setFillColor(...ROWBG); doc.rect(L, y, W, h, 'F'); }
      let x = L;
      for (const c of cols) {
        const lines = cell[c.k];
        lines.forEach((ln, li) => {
          const small = c.k === 'datum' && li > 0;
          doc.setFont('helvetica', (c.k === 'strecke' || c.k === 'brutto') ? 'bold' : 'normal');
          doc.setFontSize(small ? 7.8 : 9);
          doc.setTextColor(...(small || c.k === 'pos' ? LIGHT : INK));
          doc.text(ln, c.a === 'right' ? x + c.w - 1.5 : x + 1.5, y + 5.4 + li * 4, { align: c.a === 'right' ? 'right' : 'left' });
        });
        x += c.w;
      }
      y += h;
      doc.setDrawColor(...ROWLINE); doc.setLineWidth(0.25); doc.line(L, y, R, y);
    });

    // ---- Summen ----
    const t = totals(inv.positionen);
    const rates = Object.keys(t.groups).map(Number).sort((a, b) => a - b);
    const sumRows = [];
    for (const rt of rates) {
      sumRows.push([`Nettobetrag ${rt} %`, eur(t.groups[rt].netto)]);
      sumRows.push([`Umsatzsteuer ${rt} %`, eur(t.groups[rt].ust)]);
    }
    if (y + sumRows.length * 5.4 + 50 > PAGE_BOTTOM + 8) newPage(false);
    y += 8;
    const sx = 112;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5);
    for (const [k, v] of sumRows) {
      doc.setTextColor(...MUT); doc.text(k, sx, y);
      doc.setTextColor(...INK); doc.text(v, R, y, { align: 'right' });
      y += 5.4;
    }
    y += 0.6;
    doc.setDrawColor(...INK); doc.setLineWidth(0.6); doc.line(sx, y, R, y);
    y += 8.4;
    const total = eur(t.brutto);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(19);
    doc.setTextColor(...INK); doc.text(total, R, y, { align: 'right' });
    doc.setFontSize(10.5); doc.text('Gesamtbetrag brutto', sx, y);
    y += 14;

    // ---- Zahlungshinweis ----
    doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(...INK);
    const ziel = settings.zahlungsziel != null ? Number(settings.zahlungsziel) : 14;
    let faellig = '';
    if (inv.datum && ziel > 0) {
      const d = new Date(inv.datum + 'T12:00:00'); d.setDate(d.getDate() + ziel);
      faellig = fmtDate(root.Parse.isoDate(d));
    }
    const konto = B.iban ? ' auf das unten genannte Konto' : '';
    const pay = ziel > 0
      ? `Bitte überweisen Sie den Gesamtbetrag bis zum ${faellig} unter Angabe der Rechnungsnummer ${inv.nummer}${konto}.`
      : `Bitte überweisen Sie den Gesamtbetrag umgehend unter Angabe der Rechnungsnummer ${inv.nummer}${konto}.`;
    const payLines = doc.splitTextToSize(pay, 145);
    doc.text(payLines, L, y); y += payLines.length * 4.8 + 4;
    if (settings.schlusstext) {
      const sl = doc.splitTextToSize(settings.schlusstext, W);
      if (y + sl.length * 4.8 < PAGE_BOTTOM + 8) doc.text(sl, L, y);
    }

    // ---- Fußzeile, Falzmarken und Seitenzahl auf jeder Seite ----
    const pages = doc.getNumberOfPages();
    // Spaltenbreiten: die Bankspalte ist breiter, damit die IBAN in eine Zeile passt
    const colWs = [38, 38, 58, 36];
    const foot = [
      [F.name || '', [F.strasse, F.plzOrt].filter(Boolean)],
      ['Kontakt', [F.telefon && 'Tel. ' + F.telefon, F.email].filter(Boolean)],
      ['Bankverbindung', [B.iban && 'IBAN ' + B.iban, B.bic && 'BIC ' + B.bic, B.bank].filter(Boolean)],
      ['Steuer', F.steuernr ? ['Steuernummer', F.steuernr] : []]
    ].filter(([, lines]) => lines.length);
    for (let pg = 1; pg <= pages; pg++) {
      doc.setPage(pg);
      doc.setDrawColor(...FOLD); doc.setLineWidth(0.25);
      doc.line(0, 105, 4, 105); doc.line(0, 210, 4, 210);
      const fy = 274;
      doc.setDrawColor(...LINE); doc.setLineWidth(0.3); doc.line(L, fy, R, fy);
      let x = L;
      foot.forEach(([title, lines], i) => {
        const cw = colWs[i];
        doc.setFontSize(7.6);
        doc.setFont('helvetica', 'bold'); doc.setTextColor(...INK); doc.text(title, x, fy + 4.6);
        doc.setFont('helvetica', 'normal'); doc.setTextColor(...MUT);
        lines.slice(0, 4).forEach((ln, li) => {
          // IBAN nie umbrechen; notfalls etwas kleiner schreiben
          let fs = 7.6;
          while (doc.getTextWidth(ln) > cw - 2 && fs > 6.2) { fs -= 0.2; doc.setFontSize(fs); }
          doc.text(ln, x, fy + 8.4 + li * 3.4);
          doc.setFontSize(7.6);
        });
        x += cw;
      });
      doc.setFontSize(7.6); doc.setTextColor(...LIGHT);
      doc.text(`Seite ${pg} von ${pages}`, R, 290, { align: 'right' });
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
