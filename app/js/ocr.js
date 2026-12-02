/* Screenshot-Texterkennung (Tesseract.js, läuft komplett auf dem Gerät) + Erkennung der Balkenfarbe */
(function (root) {
  'use strict';
  const TESS_URL = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
  let workerPromise = null;
  let progressCb = null;

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      if (document.querySelector(`script[src="${src}"]`)) return resolve();
      const s = document.createElement('script');
      s.src = src; s.onload = resolve;
      s.onerror = () => reject(new Error('Zusatzprogramm konnte nicht geladen werden. Bitte Internetverbindung prüfen.'));
      document.head.appendChild(s);
    });
  }

  async function getWorker() {
    if (!workerPromise) {
      workerPromise = (async () => {
        await loadScript(TESS_URL);
        return root.Tesseract.createWorker('deu', 1, {
          logger: (m) => { if (progressCb && m.status) progressCb(m.status, m.progress || 0); }
        });
      })().catch((e) => { workerPromise = null; throw e; });
    }
    return workerPromise;
  }

  function loadImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Bild konnte nicht gelesen werden.'));
      img.src = url;
    });
  }

  /* Farbe des Balkens links neben einer Zeile bestimmen: 'rot', 'andere' oder null */
  function barColor(ctx, w, h, y0, y1) {
    const xs = Math.floor(w * 0.005), xe = Math.ceil(w * 0.07);
    const ys = Math.max(0, Math.floor(y0)), ye = Math.min(h, Math.ceil(y1));
    if (ye <= ys) return null;
    const data = ctx.getImageData(xs, ys, xe - xs, ye - ys).data;
    let red = 0, colored = 0, total = 0;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i], g = data[i + 1], b = data[i + 2];
      total++;
      const max = Math.max(r, g, b), min = Math.min(r, g, b);
      if (r > 120 && g < 90 && b < 90 && r - g > 60) red++;
      else if (max - min > 25 || (max < 220 && max > 60)) colored++;
    }
    if (!total) return null;
    if (red / total > 0.08) return 'rot';
    if (colored / total > 0.08) return 'andere';
    return null;
  }

  async function recognize(file, onProgress) {
    progressCb = onProgress;
    const img = await loadImage(file);
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth; canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0);
    URL.revokeObjectURL(img.src);

    const worker = await getWorker();
    const { data } = await worker.recognize(canvas);
    const lines = (data.lines || []).map((l) => ({ text: l.text, y0: l.bbox.y0, y1: l.bbox.y1 }));
    const result = root.Parse.parseCalendarLines(lines, new Date());
    for (const e of result.entries) {
      e.farbe = barColor(ctx, canvas.width, canvas.height, e.y0, e.y1);
    }
    progressCb = null;
    return result;
  }

  /* Im Claude-Artifact: Claude liest den Screenshot (keine Downloads von Sprachdaten nötig). */
  function claudePrompt(today) {
    return `Das Bild ist ein Screenshot der Tagesansicht eines Kalenders (Android) eines Taxiunternehmers.
Oben steht das Datum ohne Jahr, z. B. "Mi., 25. November". Heute ist ${today}. Wähle das Jahr so, dass das Datum höchstens einen Monat in der Zukunft liegt.
Jeder Termin ist ein Block mit einem farbigen Balken ganz links und diesen Zeilen:
1) Uhrzeit "HH:MM-HH:MM" (nimm die erste Uhrzeit),
2) fett "Start - Ziel",
3) Fahrgast bzw. Fahrgäste (eine oder mehrere Zeilen),
4) kursiv eine Preiszeile, z. B. "25 RE ABC Max" = Preis 25 €, RE = Rechnung, "ABC" = Kürzel des Rechnungskunden, "Max" = Zusatz/Notiz; oder "8,10 BAR" = Barzahlung 8,10 €. Beträge mit "+" (z. B. "12 + 24") addieren.
Wenn die fette Zeile keinen Bindestrich hat (z. B. nur ein Name), dann ist sie der Fahrgast, und Start und Ziel stehen in der nächsten Zeile (getrennt durch "/" oder "-").
Blöcke, die oben oder unten abgeschnitten sind, trotzdem aufnehmen, aber mit "vollstaendig": false. Blöcke ohne Uhrzeit weglassen.
Antworte nur mit JSON in genau dieser Form:
{"datum":"2026-11-25","eintraege":[{"zeit":"07:30","start":"Hotel Kurpark","ziel":"Bürozentrum","fahrgast":"Erika Muster und Max Beispiel","preis":25.0,"zahlart":"RE","kunde":"ABC","notiz":"Max","farbe":"rot","vollstaendig":true}]}
"datum" ist null, wenn kein Datum lesbar ist. "preis" ist eine Zahl in Euro oder null. "zahlart" ist "RE", "BAR" oder "". "farbe" ist die Farbe des Balkens links: "rot", "grau", "blau", "lila", "gruen" oder "andere". Text genau so übernehmen, wie er im Bild steht.`;
  }

  async function recognizeClaude(file, sample) {
    const today = root.Parse.isoDate(new Date());
    let res;
    try {
      res = await sample.json(claudePrompt(today), { images: [file], modelTier: 'default' });
    } catch (e) {
      const code = e && e.code;
      const msg = {
        not_granted: 'Du hast der App nicht erlaubt, Claude zu benutzen. Lade die Seite neu, um erneut gefragt zu werden.',
        images_unavailable: 'In dieser Ansicht können keine Bilder an Claude gesendet werden.',
        image_rejected: 'Dieses Bild konnte nicht gelesen werden. Bitte einen normalen Screenshot (PNG/JPG) verwenden.',
        rate_limited: 'Gerade zu viele Anfragen an Claude. Bitte in ein paar Minuten erneut versuchen.',
        session_expired: 'Bitte bei Claude neu anmelden.',
        sampling_disabled: 'Claude ist für dieses Konto hier nicht verfügbar.',
        refused: 'Claude konnte diesen Screenshot nicht verarbeiten.',
        invalid_json: 'Die Antwort von Claude war unvollständig. Bitte noch einmal versuchen.'
      }[code];
      throw new Error(msg || 'Der Screenshot konnte gerade nicht gelesen werden. Bitte noch einmal versuchen.');
    }
    const list = res && Array.isArray(res.eintraege) ? res.eintraege : [];
    const datum = res && typeof res.datum === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(res.datum) ? res.datum : null;
    const s = (v) => (v == null ? '' : String(v)).trim();
    const entries = list.map((e) => {
      const preis = typeof e.preis === 'number' ? e.preis : root.Parse.parseMoney(s(e.preis)) / 100;
      const zm = s(e.zeit).match(/(\d{1,2})[:.](\d{2})/);
      return {
        datum,
        zeit: zm ? `${root.Parse.pad(zm[1])}:${zm[2]}` : '',
        start: s(e.start), ziel: s(e.ziel), fahrgast: s(e.fahrgast),
        bruttoCent: preis != null && !isNaN(preis) && s(e.preis) !== '' ? Math.round(preis * 100) : null,
        zahlart: s(e.zahlart).toUpperCase(),
        kunde: s(e.kunde), notiz: s(e.notiz),
        farbe: s(e.farbe).toLowerCase() === 'rot' ? 'rot' : 'andere',
        unvollstaendig: e.vollstaendig === false,
        raw: [s(e.zeit), [s(e.start), s(e.ziel)].filter(Boolean).join(' - '), s(e.fahrgast), [e.preis, s(e.zahlart), s(e.kunde), s(e.notiz)].filter((x) => x != null && x !== '').join(' ')].filter(Boolean).join('\n')
      };
    }).filter((e) => e.zeit);
    return { datum, entries };
  }

  root.OCR = { recognize, recognizeClaude };
})(window);
