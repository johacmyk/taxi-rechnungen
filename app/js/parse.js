/* Auslese-Logik: Geldbeträge, Kalender-Screenshots (OCR-Zeilen) und Schnelleingabe/Sprache.
   Funktioniert im Browser (window.Parse) und in Node (für Tests). */
(function (root) {
  'use strict';

  const MONATE = {
    januar: 1, jan: 1, februar: 2, feb: 2, 'märz': 3, maerz: 3, marz: 3, mrz: 3, april: 4, apr: 4,
    mai: 5, juni: 6, jun: 6, juli: 7, jul: 7, august: 8, aug: 8, september: 9, sep: 9, sept: 9,
    oktober: 10, okt: 10, november: 11, nov: 11, dezember: 12, dez: 12
  };

  const pad = (n) => String(n).padStart(2, '0');
  const isoDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

  /* "25" -> 2500, "8,10" -> 810, "12 + 24" -> 3600, "1.234,50" -> 123450 */
  function parseMoney(str) {
    if (str == null) return null;
    const parts = String(str).split('+');
    let sum = 0, found = false;
    for (let p of parts) {
      p = p.trim().replace(/\s/g, '');
      if (!p) continue;
      if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(p)) p = p.replace(/\./g, '');
      p = p.replace(',', '.');
      const n = parseFloat(p);
      if (isNaN(n)) continue;
      sum += Math.round(n * 100);
      found = true;
    }
    return found ? sum : null;
  }

  function formatMoney(cent) {
    const v = (cent || 0) / 100;
    return v.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
  }

  /* Brutto (Cent) in Netto + USt aufteilen. Netto + USt ergibt immer genau Brutto. */
  function splitGross(bruttoCent, rate) {
    const netto = Math.round(bruttoCent * 100 / (100 + rate));
    return { netto, ust: bruttoCent - netto, brutto: bruttoCent };
  }

  /* Jahr ergänzen: Ein Datum, das deutlich in der Zukunft läge, gehört zum Vorjahr. */
  function withYear(day, month, today) {
    let y = today.getFullYear();
    const d = new Date(y, month - 1, day);
    const limit = new Date(today.getTime() + 31 * 86400000);
    if (d > limit) y -= 1;
    return `${y}-${pad(month)}-${pad(day)}`;
  }

  function findHeaderDate(text, today) {
    const m = text.match(/(\d{1,2})\s*\.\s*([A-Za-zÄÖÜäöü]{3,10})/);
    if (!m) return null;
    const mon = MONATE[m[2].toLowerCase()];
    if (!mon) return null;
    return withYear(parseInt(m[1], 10), mon, today);
  }

  const TIME_LINE = /^\W{0,3}(\d{1,2})\s*[:.]\s*(\d{2})\s*[-–—]\s*\d{1,2}\s*[:.]\s*\d{2}/;
  /* Preiszeile, z. B. "25 RE ABC Max", "12 + 24 RE XYZ", "8,10 BAR" */
  const PRICE_LINE = /^\s*(\d[\d.,]*(?:\s*\+\s*\d[\d.,]*)*)\s*(?:€|EUR|Euro)?\s*\b(RE|BAR|EC|KARTE)\b\s*(.*)$/i;

  function splitRoute(title) {
    const m = title.match(/^(.+?)\s+[-–—]\s+(.+)$/) || title.match(/^(.+?)\s*[-–—]\s*(.+)$/);
    const c = (s) => s.trim().replace(/[,;]+$/, '').trim();
    if (m) return { start: c(m[1]), ziel: c(m[2]), ok: true };
    return { start: c(title), ziel: '', ok: false };
  }

  /* lines: [{text, y0, y1}] in Lesereihenfolge. Liefert Datum + erkannte Fahrten. */
  function parseCalendarLines(lines, today) {
    today = today || new Date();
    const clean = lines
      .map((l) => (typeof l === 'string' ? { text: l } : l))
      .map((l) => ({ ...l, text: (l.text || '').replace(/\s+/g, ' ').trim() }))
      .filter((l) => l.text.length > 0);

    let datum = null;
    for (const l of clean.slice(0, 8)) {
      datum = findHeaderDate(l.text, today);
      if (datum) break;
    }

    const blocks = [];
    let cur = null;
    for (const l of clean) {
      const tm = l.text.match(TIME_LINE);
      if (tm) {
        cur = { zeit: `${pad(tm[1])}:${tm[2]}`, timeLine: l, rest: [] };
        blocks.push(cur);
      } else if (cur) {
        cur.rest.push(l);
      }
    }

    const entries = blocks.map((b) => {
      const texts = b.rest.map((r) => r.text);
      let priceIdx = -1, pm = null;
      for (let i = texts.length - 1; i >= 0; i--) {
        const m = texts[i].match(PRICE_LINE);
        if (m) { priceIdx = i; pm = m; break; }
      }
      const title = texts[0] || '';
      let route = splitRoute(title);
      let middle = texts.slice(1, priceIdx >= 0 ? priceIdx : texts.length);
      let fahrgast = middle.join(', ');
      // Sonderfall: Titel ohne " - " (z. B. Kundenname), Strecke steht in der nächsten Zeile
      if (!route.ok && middle.length) {
        const r2 = splitRoute(middle[0].replace(/\s*\/\s*/, ' - '));
        if (r2.ok) {
          route = r2;
          fahrgast = title + (middle.length > 1 ? ', ' + middle.slice(1).join(', ') : '');
        }
      }
      let bruttoCent = null, zahlart = '', kunde = '', notiz = '';
      if (pm) {
        bruttoCent = parseMoney(pm[1]);
        zahlart = pm[2].toUpperCase();
        const rest = pm[3].trim().split(/\s+/).filter(Boolean);
        if (zahlart === 'RE') { kunde = rest.shift() || ''; }
        notiz = rest.join(' ');
      }
      return {
        datum,
        zeit: b.zeit,
        start: route.start,
        ziel: route.ziel,
        fahrgast,
        bruttoCent,
        zahlart,
        kunde,
        notiz,
        raw: [b.timeLine.text].concat(texts).join('\n'),
        y0: b.timeLine.y0,
        y1: b.timeLine.y1,
        yEnd: b.rest.length ? b.rest[b.rest.length - 1].y1 : b.timeLine.y1,
        unvollstaendig: !pm || !route.ok
      };
    });

    return { datum, entries };
  }

  /* Schnelleingabe (getippt oder gesprochen), z. B.
     "heute 14:30 von Hauptbahnhof nach Biebrich, Fahrgast Müller, 23,50 Euro Rechnung ABC"
     "Hotel Kurpark - Bürozentrum, Hr. Beispiel, 25 RE ABC" */
  function parseQuickText(input, today) {
    today = today || new Date();
    let t = ' ' + String(input || '').replace(/\s+/g, ' ').trim() + ' ';
    const out = { datum: null, zeit: null, start: '', ziel: '', fahrgast: '', bruttoCent: null, kunde: '', notiz: '', zahlart: '' };
    const take = (re, fn) => { const m = t.match(re); if (m) { fn(m); t = t.replace(m[0], ' '); } return !!m; };

    take(/\b(vorgestern|gestern|heute)\b/i, (m) => {
      const off = { heute: 0, gestern: 1, vorgestern: 2 }[m[1].toLowerCase()];
      out.datum = isoDate(new Date(today.getTime() - off * 86400000));
    });
    if (!out.datum) take(/\b(\d{1,2})\.(\d{1,2})\.(\d{2,4})?(?=\s|,)/, (m) => {
      const day = +m[1], mon = +m[2];
      if (m[3]) { let y = +m[3]; if (y < 100) y += 2000; out.datum = `${y}-${pad(mon)}-${pad(day)}`; }
      else out.datum = withYear(day, mon, today);
    });
    if (!out.datum) take(/\b(\d{1,2})\.?\s+(januar|februar|märz|maerz|april|mai|juni|juli|august|september|oktober|november|dezember)\b/i, (m) => {
      out.datum = withYear(+m[1], MONATE[m[2].toLowerCase()], today);
    });

    // Uhrzeit: "14:30", "14.30 Uhr", "14 Uhr 30", "um 9 Uhr"
    take(/\b(?:um\s+)?(\d{1,2})\s*[:.](\d{2})(?:\s*uhr)?\b(?!\s*(?:€|euro|eur|re\b|bar\b))/i, (m) => { out.zeit = `${pad(m[1])}:${m[2]}`; })
      || take(/\b(?:um\s+)?(\d{1,2})\s*uhr(?:\s+(\d{1,2}))?\b/i, (m) => { out.zeit = `${pad(m[1])}:${pad(m[2] || 0)}`; });

    // Preis im Kalenderformat: "25 RE ABC Max" / "8,10 BAR"
    const cal = t.match(/(\d[\d.,]*(?:\s*\+\s*\d[\d.,]*)*)\s*(?:€|euro|eur)?\s+\b(RE|BAR)\b\s*([^,]*)/i);
    if (cal) {
      out.bruttoCent = parseMoney(cal[1]);
      out.zahlart = cal[2].toUpperCase();
      const rest = cal[3].trim().split(/\s+/).filter(Boolean);
      if (out.zahlart === 'RE') out.kunde = rest.shift() || '';
      out.notiz = rest.join(' ');
      t = t.replace(cal[0], ' ');
    } else {
      take(/(\d+(?:[.,]\d{1,2})?)\s*(?:€|euro|eur)\b(?:\s*(\d{1,2})\b(?!\s*uhr))?/i, (m) => {
        out.bruttoCent = parseMoney(m[1]) + (m[2] && !/[.,]/.test(m[1]) ? parseInt(m[2], 10) : 0);
      });
      take(/\b(?:rechnung|re)\s+(?:an\s+|für\s+)?([A-Za-zÄÖÜäöüß0-9&.-]+)/i, (m) => { out.kunde = m[1]; out.zahlart = 'RE'; });
      if (!out.zahlart && /\b(bar|barzahlung)\b/i.test(t)) { out.zahlart = 'BAR'; t = t.replace(/\b(bar|barzahlung)\b/i, ' '); }
    }

    take(/\b(?:fahrgast|fahrgäste|kunde|kundin|name)\s*:?\s+([^,]+?)(?=,|$|\s+von\s|\s+nach\s)/i, (m) => { out.fahrgast = m[1].trim(); })
      || take(/(?:\bfür\s+)?(?:^|\s)((?:frau|herr|herrn|hr\.|fr\.)\s+[A-Za-zÄÖÜäöüß-]+(?:\s+[A-ZÄÖÜ][a-zäöüß-]+)?)/i, (m) => { out.fahrgast = m[1].trim(); })
      || take(/\bfür\s+([A-ZÄÖÜ][A-Za-zÄÖÜäöüß-]+(?:\s+[A-ZÄÖÜ][a-zäöüß-]+)?)/, (m) => { out.fahrgast = m[1].trim(); });

    // Strecke
    if (!take(/\bvon\s+(.+?)\s+nach\s+(.+?)(?=,|\s+fahrgast|\s+für\s|$)/i, (m) => { out.start = m[1].trim(); out.ziel = m[2].trim(); })) {
      const parts = t.split(',').map((s) => s.trim()).filter(Boolean);
      for (let i = 0; i < parts.length; i++) {
        const r = parts[i].match(/^(.+?)\s+(?:nach|bis|zum|zur|-|–)\s+(.+)$/i);
        if (r) { out.start = r[1].trim(); out.ziel = r[2].trim(); parts.splice(i, 1); break; }
      }
      t = parts.join(', ');
    }
    out.start = out.start.replace(/\s+(für|und|um)$/i, '').trim();
    out.ziel = out.ziel.replace(/\s+(für|und|um)$/i, '').trim();
    if (!out.fahrgast) {
      const left = t.split(',').map((s) => s.trim()).filter((s) => s && !/^(um|und|für)$/i.test(s));
      if (left.length) out.fahrgast = left.join(', ').replace(/^für\s+/i, '');
    }
    return out;
  }

  const api = { parseMoney, formatMoney, splitGross, parseCalendarLines, parseQuickText, isoDate, pad };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Parse = api;
})(typeof window !== 'undefined' ? window : globalThis);
