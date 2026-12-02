// Baut aus dem Ordner app/ eine einzelne Datei für das Claude-Artifact: node tools/build-artifact.js
// Ergebnis: dist/taxi-rechnungen.html (nur Seiteninhalt; das Artifact ergänzt das HTML-Grundgerüst selbst)
const fs = require('fs'), path = require('path');
const app = path.join(__dirname, '..', 'app');
const read = (p) => fs.readFileSync(path.join(app, p), 'utf8');

const html = read('index.html');
const body = html.split(/<body>/i)[1].split(/<\/body>/i)[0];
const css = read('css/style.css');

const inlined = body.replace(/<script src="([^"]+)"><\/script>/g, (_, src) => {
  const js = read(src).replace(/<\/script/gi, '<\\/script');
  return `<script>\n${js}\n</script>`;
});

const out = `<title>Taxi Rechnungen</title>
<meta name="claude:viewport-fit-sides" content="cover">
<style>
${css}
</style>
${inlined.trim()}
`;
fs.mkdirSync(path.join(__dirname, '..', 'dist'), { recursive: true });
const file = path.join(__dirname, '..', 'dist', 'taxi-rechnungen.html');
fs.writeFileSync(file, out);
console.log('geschrieben:', file, Math.round(out.length / 1024) + ' KB');
