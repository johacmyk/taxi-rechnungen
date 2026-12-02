# Taxi Rechnungen – Anleitung

## App öffnen und aufs Handy legen
1. Die Adresse **https://johacmyk.github.io/taxi-rechnungen/** am Handy in **Chrome** öffnen.
2. Menü (⋮) → **„Zum Startbildschirm hinzufügen“** bzw. **„App installieren“**.
3. Ab jetzt die App immer über das Symbol auf dem Startbildschirm öffnen.

Online liegt nur die leere App. Fahrten, Rechnungen, Kunden, Firmen- und Bankdaten werden **nur auf dem Handy** gespeichert.

## Neue Versionen
Neue Versionen erscheinen automatisch unter derselben Adresse. Die App einfach schließen und neu öffnen, notfalls zweimal. Die eingegebenen Daten bleiben erhalten.

## Als Erstes einrichten
- **Mehr → Unternehmen**: Name, Straße, PLZ/Ort, Steuernummer, optional Telefon und E-Mail.
- **Mehr → Bankverbindung**: Inhaber, Bank, IBAN, BIC → „Einstellungen speichern“.
- **Mehr → Nächste Rechnungsnummer** prüfen.
- **Kunden → Kunde anlegen**: Das Kürzel muss so heißen wie im Kalender (z. B. `ABC` aus „25 RE ABC“), dazu Firmenname und Adresse.

## Täglicher Ablauf
- **Fahrt eintippen**: Erfassen → Schnell erfassen, z. B. `Hotel Kurpark - Bürozentrum, Hr. Beispiel, 25 RE ABC` → „Ins Formular übernehmen“ → prüfen → „Fahrt speichern“.
- **Oder Screenshot**: Erfassen → „Screenshot auswählen“. Rote Einträge sind vorausgewählt. Kurz prüfen → „übernehmen“.

## Rechnung schreiben
Rechnungen → Neue Rechnung → Kunde wählen (seine offenen Fahrten werden automatisch angehakt) → Speichern → „PDF herunterladen“ oder „Teilen“ (z. B. per Mail/WhatsApp).

- Die Rechnungsnummer läuft automatisch weiter. Du kannst sie im Feld „Rechnungsnummer“ ändern. Bei einer schon vergebenen Nummer warnt die App.
- Fehler entdeckt? Rechnung antippen → „Bearbeiten“ → korrigieren → Speichern → PDF neu herunterladen.

## Wichtig: Datensicherung
Alle Daten liegen nur im Browser-Speicher des Handys. Bitte **alle 1–2 Wochen** unter **Mehr → Sicherung speichern** eine Sicherungsdatei erstellen und z. B. in Google Drive ablegen. Mit „Sicherung laden“ holst du sie auf ein neues Handy.
Nicht die Browserdaten von Chrome löschen, sonst ist der Speicher leer.

---

## Für die Entwicklung
- `app/` – die App (wird automatisch über GitHub Pages veröffentlicht, siehe `.github/workflows/pages.yml`)
- `tools/serve.js` – Testserver am PC: `node tools/serve.js` → http://localhost:8765
- `tools/build-artifact.js` – baut eine Einzeldatei-Version für ein Claude-Artifact nach `dist/`
