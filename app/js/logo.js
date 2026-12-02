/* Taxi-Logo als SVG (für App-Kopf, App-Symbol und PDF) */
(function (root) {
  'use strict';
  function svg(opts) {
    opts = opts || {};
    const Y = '#FFC800', D = '#1d1d1f';
    let checks = '';
    for (let i = 0; i < 20; i++) {
      checks += `<rect x="${14 + i * 5}" y="${i % 2 ? 57 : 54}" width="5" height="3" fill="${D}"/>`;
    }
    const bg = opts.background ? `<rect width="128" height="128" rx="28" fill="${opts.background}"/>` : '';
    const ty = opts.background ? 16 : 0;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 ${opts.background ? 128 : 96}" width="${opts.width || 128}" height="${opts.height || (opts.background ? 128 : 96)}">${bg}<g transform="translate(0 ${ty})" stroke-linejoin="round">
<rect x="46" y="4" width="36" height="14" rx="4" fill="${D}"/>
<text x="64" y="15" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-weight="bold" font-size="10.5" fill="${Y}" letter-spacing="1">TAXI</text>
<path d="M28 44 L39 21 Q41 18 45 18 L83 18 Q87 18 89 21 L100 44 Z" fill="${Y}" stroke="${D}" stroke-width="3"/>
<path d="M36 42 L44 25 L84 25 L92 42 Z" fill="#2f3a45"/>
<path d="M44 25 L52 25 L42 42 L36 42 Z" fill="#ffffff" opacity=".25"/>
<rect x="8" y="36" width="10" height="7" rx="2" fill="${D}"/><rect x="110" y="36" width="10" height="7" rx="2" fill="${D}"/>
<rect x="18" y="80" width="18" height="14" rx="4" fill="${D}"/><rect x="92" y="80" width="18" height="14" rx="4" fill="${D}"/>
<rect x="12" y="41" width="104" height="42" rx="10" fill="${Y}" stroke="${D}" stroke-width="3"/>
${checks}
<circle cx="28" cy="69" r="7" fill="#fff" stroke="${D}" stroke-width="3"/><circle cx="100" cy="69" r="7" fill="#fff" stroke="${D}" stroke-width="3"/>
<rect x="46" y="65" width="36" height="9" rx="3" fill="${D}"/>
<line x1="52" y1="69.5" x2="76" y2="69.5" stroke="${Y}" stroke-width="1.5"/>
</g></svg>`;
  }
  const api = { svg };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TaxiLogo = api;
})(typeof window !== 'undefined' ? window : globalThis);
