/* ═══════════════════════════════════════════════════════════════════════════
   IGNI 360 prikazivač — Virtuelna tura IGNI (faza 3, 23.10.2026; oznake: ikone, strelica na podu, info kartica)
   01.12.2026: PREMIUM oznake — 9 animiranih strelica na podu (p-*), natpisi (medaljon, kapsula, tabla, tačka),
   23 ikone za restorane (r-*), premium boje + boja brenda (IgniPano.setBrand), lokalni fontovi igni-serif/igni-sans.woff
   Čisti WebGL, BEZ biblioteka (nema Three.js, nema CDN-a).
   Koristi ga editor panorame (scena-edit.js), a u fazi 4 i javni pregled ture.

   KOORDINATE (sve u stepenima):
     lon/lat  = tačka NA SLICI (ekvirektangularna: lon -180..180 lijevo→desno, lat -90..90 dolje→gore).
                Vrata se pamte ovako, pa uvijek "stoje" na istom mjestu na slici.
     yaw/pitch = smjer pogleda u PROSTORU (posle ispravke horizonta: tilt/roll).
   Ispravka: prostor = Ry(pan) · Rx(tilt) · Rz(roll) · slika
   ═══════════════════════════════════════════════════════════════════════════ */
(function (global) {
  'use strict';
  var D2R = Math.PI / 180, R2D = 180 / Math.PI;
  var FOV_MIN = 30, FOV_MAX = 105, FOV_DEF = 70;

  // ───────── vektori / matrice ─────────
  function dirOf(lon, lat) {
    var l = lon * D2R, p = lat * D2R, c = Math.cos(p);
    return [Math.sin(l) * c, Math.sin(p), -Math.cos(l) * c];
  }
  function lonLatOf(v) {
    var n = Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]) || 1;
    return [Math.atan2(v[0], -v[2]) * R2D, Math.asin(Math.max(-1, Math.min(1, v[1] / n))) * R2D];
  }
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function norm(a) { var n = Math.sqrt(dot(a, a)) || 1; return [a[0] / n, a[1] / n, a[2] / n]; }
  function rotX(a) { var c = Math.cos(a * D2R), s = Math.sin(a * D2R); return [1, 0, 0, 0, c, -s, 0, s, c]; }
  function rotY(a) { var c = Math.cos(a * D2R), s = Math.sin(a * D2R); return [c, 0, s, 0, 1, 0, -s, 0, c]; }
  function rotZ(a) { var c = Math.cos(a * D2R), s = Math.sin(a * D2R); return [c, -s, 0, s, c, 0, 0, 0, 1]; }
  function mul(A, B) {
    var C = [];
    for (var i = 0; i < 3; i++) for (var j = 0; j < 3; j++)
      C[i * 3 + j] = A[i * 3] * B[j] + A[i * 3 + 1] * B[3 + j] + A[i * 3 + 2] * B[6 + j];
    return C;
  }
  function mv(M, v) { return [M[0] * v[0] + M[1] * v[1] + M[2] * v[2], M[3] * v[0] + M[4] * v[1] + M[5] * v[2], M[6] * v[0] + M[7] * v[1] + M[8] * v[2]]; }
  function mtv(M, v) { return [M[0] * v[0] + M[3] * v[1] + M[6] * v[2], M[1] * v[0] + M[4] * v[1] + M[7] * v[2], M[2] * v[0] + M[5] * v[1] + M[8] * v[2]]; }
  function slerp(a, b, t) {
    var d = Math.max(-1, Math.min(1, dot(a, b))), w = Math.acos(d);
    if (w < 1e-4) return norm([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
    var s = Math.sin(w), k1 = Math.sin((1 - t) * w) / s, k2 = Math.sin(t * w) / s;
    return [a[0] * k1 + b[0] * k2, a[1] * k1 + b[1] * k2, a[2] * k1 + b[2] * k2];
  }
  function wrapLon(x) { x = ((x + 180) % 360 + 360) % 360 - 180; return x; }
  function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }
  function ease(t) { return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }

  // ───────── ikone oznaka (24×24, linija) ─────────
  var ICONS = {
    'arrow-up': 'M12 19V5M5 12l7-7 7 7',
    'arrow-right': 'M5 12h14M12 5l7 7-7 7',
    'arrow-left': 'M19 12H5M12 19l-7-7 7-7',
    'arrow-down': 'M12 5v14M19 12l-7 7-7-7',
    'arrow-ur': 'M7 17L17 7M8.5 7H17v8.5',
    'arrow-ul': 'M17 17L7 7M15.5 7H7v8.5',
    'chevron-up': 'M5.5 15.5L12 9l6.5 6.5',
    'chevrons-up': 'M17 11l-5-5-5 5M17 18l-5-5-5 5',
    'stairs-up': 'M3 20h5v-5h5v-5h5V5h3M15 3h6v6',
    'stairs-down': 'M3 5h5v5h5v5h5v5h3M21 15v6h-6',
    'circle': 'M12 4.5a7.5 7.5 0 1 0 0 15a7.5 7.5 0 1 0 0-15',
    'target': 'M12 3.5a8.5 8.5 0 1 0 0 17a8.5 8.5 0 1 0 0-17M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6',
    'enter': 'M6 21V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17M4 21h16M14.5 12h.01',
    'info': 'M12 10.5v6.5M12 7h.01',
    'dot': '',
    'plus': 'M12 5v14M5 12h14',
    'question': 'M9.2 9a2.9 2.9 0 0 1 5.6 1c0 2-2.8 2.8-2.8 2.8M12 17h.01',
    'star': 'M12 3.8l2.5 5.1 5.6.8-4 3.9 1 5.6L12 16.6l-5.1 2.6 1-5.6-4-3.9 5.6-.8z',
    'warning': 'M12 9v4.5M12 17h.01M10.3 4.2L2.8 17.5a2 2 0 0 0 1.7 3h15a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0z',
    'camera': 'M4 8h3l2-3h6l2 3h3v11H4zM12 10.5a3 3 0 1 0 0 6a3 3 0 1 0 0-6',
    'pin': 'M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11zM12 7.6a2.4 2.4 0 1 0 0 4.8a2.4 2.4 0 1 0 0-4.8',
    'play': 'M9 6.5v11l9-5.5z',
    'link': 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
    'eye': 'M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12zM12 9.2a2.8 2.8 0 1 0 0 5.6a2.8 2.8 0 1 0 0-5.6',
    'home': 'M3.5 11.5L12 4.5l8.5 7M6 10v10h12V10M10 20v-5.5h4V20',
    'bed': 'M3 19V6M3 15h18M21 19v-6a2 2 0 0 0-2-2h-8.5v4M7 13a1.6 1.6 0 1 0 0-3.2a1.6 1.6 0 1 0 0 3.2',
    'sofa': 'M5 11V8a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v3M3 13a2 2 0 0 1 4 0v2h10v-2a2 2 0 0 1 4 0v5H3zM5.5 18v2M18.5 18v2',
    'kitchen': 'M4 10h16M5 10v7a3 3 0 0 0 3 3h8a3 3 0 0 0 3-3v-7M2 12h2M20 12h2M9.5 7c0-1.2 1-1.6 1-2.8M14 7c0-1.2 1-1.6 1-2.8',
    'bath': 'M3 12h18v2a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5zM6 12V5.6A1.6 1.6 0 0 1 9.2 5.4M7.5 19l-1 2M16.5 19l1 2',
    'car': 'M4 16v-4l2.2-5h11.6L20 12v4zM4 12h16M7 16v2.5M17 16v2.5M7.5 14h.01M16.5 14h.01',
    'tree': 'M12 21v-5M12 3l6 7.5h-3l4 5.5H5l4-5.5H6z'
  };
  var COLORS = { orange: '#ff7a2e', white: '#ffffff', dark: 'rgba(14,16,20,.82)', blue: '#3b82f6', green: '#22c55e',
                 red: '#ef4444', yellow: '#facc15', purple: '#a855f7',
                 /* premium boje (01.12.2026) — rade i na klasičnim oznakama */
                 gold: '#d6b26e', graphite: '#1c1c20', voli: '#d7141e', bordo: '#8e2338', copper: '#c4753f', rose: '#d9a08b',
                 emerald: '#1f8a64', navy: '#2b4c8f', sage: '#8a9a63', brand: '#d6b26e' };
  function colorCss(c) { return COLORS[c] || (/^#[0-9a-f]{6}$/i.test(c || '') ? c : COLORS.orange); }
  function isLight(c) {
    if (c === 'dark') return false;
    var hx = colorCss(c); if (hx.charAt(0) !== '#') return false;
    var r = parseInt(hx.substr(1, 2), 16), g = parseInt(hx.substr(3, 2), 16), b = parseInt(hx.substr(5, 2), 16);
    return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.64;
  }
  // ikona kao SVG; style: badge (bijeli znak na boji) | ring | bare (znak u boji)
  function iconSvg(name, color, style) {
    style = style || 'badge';
    var col = colorCss(color);
    if (name === '_floor') return shapeSvg('arrow', color);
    var ink = style === 'badge' ? (isLight(color) ? '#16181c' : '#fff') : (color === 'dark' ? (style === 'ring' ? '#fff' : '#16181c') : col);
    if (ANIM_ICONS[name]) {
      var cut = style === 'badge' ? col : (color === 'dark' ? '#fff' : 'rgba(0,0,0,.32)');
      return '<svg viewBox="0 0 24 24" overflow="visible">' + ANIM_ICONS[name].replace(/\{I\}/g, ink).replace(/\{C\}/g, cut) + '</svg>';
    }
    var sw = style === 'bare' ? 2.7 : 2.3;
    if (name === 'dot') return '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="' + (style === 'bare' ? 7 : 4.5) + '" fill="' + ink + '"/></svg>';
    var fill = (name === 'play') ? ink : 'none';
    return '<svg viewBox="0 0 24 24"><path d="' + (ICONS[name] || RIC[name] || ICONS.info) + '" fill="' + fill + '" stroke="' + ink +
      '" stroke-width="' + sw + '" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  }
  // ───────── ANIMIRANE IKONE (hotel / stan): {I} = boja znaka, {C} = boja podloge (izrezi) ─────────
  var D = function (sec) { return ' style="animation-delay:' + sec + 's"'; };
  var ANIM_ICONS = {
    'a-house':
      '<circle class="ga-smoke" cx="16.4" cy="4.4" r="1.1" fill="{I}"/><circle class="ga-smoke" cx="16.4" cy="4.4" r="1.1" fill="{I}"' + D(.8) + '/>' +
      '<circle class="ga-smoke" cx="16.4" cy="4.4" r="1.1" fill="{I}"' + D(1.6) + '/>' +
      '<rect x="15.1" y="5.6" width="2.5" height="4.4" fill="{I}"/>' +
      '<path d="M3.6 12.4 12 5.4l8.4 7V20a1 1 0 0 1-1 1H4.6a1 1 0 0 1-1-1z" fill="{I}"/>' +
      '<rect x="10.1" y="14.4" width="3.8" height="6.6" rx=".7" fill="{C}"/><rect class="ga-blink" x="15.3" y="13.5" width="2.7" height="2.7" rx=".4" fill="{C}"/>' +
      '<rect x="6" y="13.5" width="2.7" height="2.7" rx=".4" fill="{C}"/>',
    'a-hotel':
      '<rect x="4.6" y="2.8" width="14.8" height="18.4" rx="1.2" fill="{I}"/>' +
      [5, 8.2, 11.4].map(function (y, r) { return [6.9, 10.9, 14.9].map(function (x, c) {
        return '<rect class="ga-win" x="' + x + '" y="' + y + '" width="2.2" height="2.1" rx=".3" fill="{C}"' + D(((r * 3 + c) * 0.37) % 2.2) + '/>'; }).join(''); }).join('') +
      '<rect x="9.9" y="15" width="4.2" height="6.2" rx=".6" fill="{C}"/><rect x="3" y="20.4" width="18" height="1.4" rx=".7" fill="{I}"/>',
    'a-bed':
      '<text class="ga-z" x="13.5" y="9.4" font-size="4.6" font-weight="800" font-family="system-ui,sans-serif" fill="{I}">z</text>' +
      '<text class="ga-z" x="16" y="7.4" font-size="4" font-weight="800" font-family="system-ui,sans-serif" fill="{I}"' + D(.9) + '>z</text>' +
      '<text class="ga-z" x="18.4" y="5.4" font-size="3.4" font-weight="800" font-family="system-ui,sans-serif" fill="{I}"' + D(1.8) + '>z</text>' +
      '<rect x="2.6" y="9.4" width="2.3" height="11.2" rx=".7" fill="{I}"/><rect x="2.6" y="14.2" width="18.8" height="4.2" rx="1.1" fill="{I}"/>' +
      '<rect x="19.2" y="17" width="2.2" height="3.6" rx=".6" fill="{I}"/><rect x="5.8" y="11.3" width="5.4" height="2.7" rx="1.3" fill="{I}"/>',
    'a-shower':
      '<path d="M5.5 21V6.4a3.4 3.4 0 0 1 3.4-3.4h3.4a3.4 3.4 0 0 1 3.4 3.4v1" fill="none" stroke="{I}" stroke-width="2" stroke-linecap="round"/>' +
      '<path d="M11.6 7.2h8.2l-1.3 2.8h-5.6z" fill="{I}"/>' +
      [12.6, 14.4, 16.2, 18].map(function (x, i) { return '<rect class="ga-drop" x="' + x + '" y="11.2" width="1.1" height="2.6" rx=".55" fill="{I}"' + D(i * 0.27) + '/>'; }).join(''),
    'a-kitchen':
      '<path class="ga-steam" d="M8.6 6.6c-1-1.1 1-2.1 0-3.3" fill="none" stroke="{I}" stroke-width="1.3" stroke-linecap="round"/>' +
      '<path class="ga-steam" d="M12 6.3c-1-1.1 1-2.1 0-3.3" fill="none" stroke="{I}" stroke-width="1.3" stroke-linecap="round"' + D(.7) + '/>' +
      '<path class="ga-steam" d="M15.4 6.6c-1-1.1 1-2.1 0-3.3" fill="none" stroke="{I}" stroke-width="1.3" stroke-linecap="round"' + D(1.4) + '/>' +
      '<g class="ga-lid"><rect x="4.4" y="9.1" width="15.2" height="1.7" rx=".85" fill="{I}"/><rect x="10.9" y="7.5" width="2.2" height="1.9" rx=".7" fill="{I}"/></g>' +
      '<path d="M5 11.6h14v5.6a3.2 3.2 0 0 1-3.2 3.2H8.2A3.2 3.2 0 0 1 5 17.2z" fill="{I}"/>' +
      '<rect x="2.2" y="12.4" width="3.4" height="1.7" rx=".85" fill="{I}"/><rect x="18.4" y="12.4" width="3.4" height="1.7" rx=".85" fill="{I}"/>',
    'a-bath':
      [10.5, 14, 17].map(function (x, i) { return '<circle class="ga-bubble" cx="' + x + '" cy="10.2" r="' + (1.3 - i * 0.2) + '" fill="none" stroke="{I}" stroke-width="1"' + D(i * 0.6) + '/>'; }).join('') +
      '<path d="M5.4 12.2V6.6a2 2 0 0 1 4 0" fill="none" stroke="{I}" stroke-width="1.7" stroke-linecap="round"/>' +
      '<path d="M2.6 12.2h18.8v2.4a5.6 5.6 0 0 1-5.6 5.6H8.2a5.6 5.6 0 0 1-5.6-5.6z" fill="{I}"/>' +
      '<rect x="6" y="19.4" width="1.6" height="2.2" rx=".6" fill="{I}"/><rect x="16.4" y="19.4" width="1.6" height="2.2" rx=".6" fill="{I}"/>',
    'a-food':
      '<g class="ga-wig1"><path d="M6.6 3v6.2a2.3 2.3 0 0 0 4.6 0V3M8.9 3v18" fill="none" stroke="{I}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></g>' +
      '<g class="ga-wig2"><path d="M15.6 21V3c2.4 1.6 3.4 4.8 3.4 8.6h-3.4" fill="{I}" stroke="{I}" stroke-width="1.4" stroke-linejoin="round" stroke-linecap="round"/></g>',
    'a-coffee':
      '<path class="ga-steam" d="M7.6 8c-1-1.1 1-2.1 0-3.3" fill="none" stroke="{I}" stroke-width="1.3" stroke-linecap="round"/>' +
      '<path class="ga-steam" d="M10.6 7.6c-1-1.1 1-2.1 0-3.3" fill="none" stroke="{I}" stroke-width="1.3" stroke-linecap="round"' + D(.7) + '/>' +
      '<path class="ga-steam" d="M13.6 8c-1-1.1 1-2.1 0-3.3" fill="none" stroke="{I}" stroke-width="1.3" stroke-linecap="round"' + D(1.4) + '/>' +
      '<path d="M4 10h13v4.6A4.6 4.6 0 0 1 12.4 19.2H8.6A4.6 4.6 0 0 1 4 14.6z" fill="{I}"/>' +
      '<path d="M17 11.6h1.4a2.4 2.4 0 0 1 0 4.8H16.4" fill="none" stroke="{I}" stroke-width="1.7"/><rect x="2.8" y="20" width="15.4" height="1.6" rx=".8" fill="{I}"/>',
    'a-wifi':
      '<circle cx="12" cy="18.4" r="1.7" fill="{I}"/>' +
      ['M8.4 14.8a5.1 5.1 0 0 1 7.2 0', 'M5.4 11.8a9.3 9.3 0 0 1 13.2 0', 'M2.4 8.8a13.6 13.6 0 0 1 19.2 0'].map(function (d, i) {
        return '<path class="ga-wf" d="' + d + '" fill="none" stroke="{I}" stroke-width="2.1" stroke-linecap="round"' + D(i * 0.3) + '/>'; }).join(''),
    'a-elevator':
      '<rect x="5" y="2.6" width="14" height="18.8" rx="1.6" fill="{I}"/>' +
      '<path class="ga-up" d="M12 5.2l3.4 4H8.6z" fill="{C}"/><path class="ga-up" d="M12 18.8l3.4-4H8.6z" fill="{C}"' + D(.8) + '/>' +
      '<rect x="7.6" y="11.3" width="8.8" height="1.4" rx=".7" fill="{C}"/>',
    'a-pool':
      '<path d="M8 2.8v9M14.4 2.8v9M8 5.8h6.4M8 8.8h6.4" fill="none" stroke="{I}" stroke-width="1.7" stroke-linecap="round"/>' +
      '<path class="ga-wave" d="M-2 15.2c2 0 2-1.7 4-1.7s2 1.7 4 1.7 2-1.7 4-1.7 2 1.7 4 1.7 2-1.7 4-1.7 2 1.7 4 1.7 2-1.7 4-1.7" fill="none" stroke="{I}" stroke-width="1.9" stroke-linecap="round"/>' +
      '<path class="ga-wave" d="M-2 19.4c2 0 2-1.7 4-1.7s2 1.7 4 1.7 2-1.7 4-1.7 2 1.7 4 1.7 2-1.7 4-1.7 2 1.7 4 1.7 2-1.7 4-1.7" fill="none" stroke="{I}" stroke-width="1.9" stroke-linecap="round"' + D(.5) + '/>',
    'a-parking':
      '<g class="ga-beat"><path d="M8.2 20.4V3.8h5.4a4.6 4.6 0 0 1 0 9.2H8.2" fill="none" stroke="{I}" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></g>',
    'a-tv':
      '<path d="M8.8 2.4l3.2 2.6 3.2-2.6" fill="none" stroke="{I}" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<rect x="2.4" y="5" width="19.2" height="12.8" rx="1.6" fill="{I}"/><rect class="ga-tv" x="4.3" y="6.9" width="15.4" height="9" rx=".7" fill="{C}"/>' +
      '<path d="M8.6 21.2h6.8M12 17.8v3.4" fill="none" stroke="{I}" stroke-width="1.8" stroke-linecap="round"/>',
    'a-bell':
      '<path class="ga-up" d="M2.4 9.6l1.8 1.3M21.6 9.6l-1.8 1.3M3.6 6.4l1.4 1.6M20.4 6.4L19 8" fill="none" stroke="{I}" stroke-width="1.4" stroke-linecap="round"/>' +
      '<g class="ga-ring"><path d="M4.4 17.4a7.6 7.6 0 0 1 15.2 0z" fill="{I}"/><circle cx="12" cy="8.3" r="1.4" fill="{I}"/></g>' +
      '<rect x="2.6" y="18.2" width="18.8" height="2.2" rx="1.1" fill="{I}"/>',
    'a-gym':
      '<g class="ga-lift"><rect x="4.4" y="11.2" width="15.2" height="1.6" rx=".6" fill="{I}"/>' +
      '<rect x="2.6" y="7.6" width="2.6" height="8.8" rx=".9" fill="{I}"/><rect x="5.6" y="9" width="1.9" height="6" rx=".7" fill="{I}"/>' +
      '<rect x="18.8" y="7.6" width="2.6" height="8.8" rx=".9" fill="{I}"/><rect x="16.5" y="9" width="1.9" height="6" rx=".7" fill="{I}"/></g>',
    'a-sun':
      '<g class="ga-spin">' + [0, 45, 90, 135, 180, 225, 270, 315].map(function (a) {
        return '<line x1="12" y1="2.2" x2="12" y2="4.6" transform="rotate(' + a + ' 12 12)" stroke="{I}" stroke-width="2" stroke-linecap="round"/>'; }).join('') + '</g>' +
      '<circle cx="12" cy="12" r="4.8" fill="{I}"/>',
    'a-sofa':
      '<g class="ga-cush"><rect x="5" y="6.6" width="14" height="6.6" rx="2" fill="{I}"/><rect x="11.6" y="7.6" width=".8" height="4.6" rx=".4" fill="{C}"/></g>' +
      '<rect x="2.6" y="11.6" width="18.8" height="5.4" rx="2.2" fill="{I}"/><rect x="4.6" y="17" width="1.8" height="2.6" rx=".6" fill="{I}"/>' +
      '<rect x="17.6" y="17" width="1.8" height="2.6" rx=".6" fill="{I}"/>',
    'a-door':
      '<rect x="5.6" y="2.8" width="12.8" height="18.4" rx="1" fill="none" stroke="{I}" stroke-width="1.8"/>' +
      '<g class="ga-door"><rect x="7" y="4.2" width="10" height="15.6" rx=".4" fill="{I}"/><circle cx="14.8" cy="12.4" r="1" fill="{C}"/></g>' +
      '<rect x="3.4" y="20.4" width="17.2" height="1.4" rx=".7" fill="{I}"/>',
    'a-info':
      '<circle class="ga-hopdot" cx="12" cy="6.2" r="2.2" fill="{I}"/><rect x="10.5" y="10.2" width="3" height="10" rx="1.5" fill="{I}"/>',
    'a-star':
      '<path class="ga-twinkle" d="M12 3.2l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.5l-5.2 2.8 1-5.8-4.3-4.1 5.9-.8z" fill="{I}"/>' +
      '<circle class="ga-up" cx="20" cy="4" r="1" fill="{I}"/><circle class="ga-up" cx="4" cy="19.4" r=".9" fill="{I}"' + D(.7) + '/>'
  };
  var ANIM_CSS = [
    '.ga-smoke,.ga-z,.ga-bubble,.ga-lid,.ga-wig1,.ga-wig2,.ga-beat,.ga-ring,.ga-door,.ga-twinkle,.ga-hopdot{transform-box:fill-box}',
    '.ga-smoke{animation:gaSmoke 2.4s ease-out infinite;transform-origin:center;opacity:0}',
    '@keyframes gaSmoke{0%{opacity:0;transform:translate(0,0) scale(.6)}20%{opacity:.9}100%{opacity:0;transform:translate(1.6px,-5px) scale(1.5)}}',
    '.ga-win{animation:gaWin 2.2s steps(1) infinite}.ga-blink{animation:gaWin 2.6s steps(1) infinite}',
    '@keyframes gaWin{0%{opacity:1}50%{opacity:.35}}',
    '.ga-z{animation:gaZ 2.7s ease-out infinite;transform-origin:center;opacity:0}',
    '@keyframes gaZ{0%{opacity:0;transform:translate(0,0) scale(.6)}25%{opacity:1}100%{opacity:0;transform:translate(2.4px,-5px) scale(1.15)}}',
    '.ga-drop{animation:gaDrop 1.05s linear infinite;opacity:0}',
    '@keyframes gaDrop{0%{opacity:0;transform:translateY(-1px)}15%{opacity:1}100%{opacity:0;transform:translateY(8px)}}',
    '.ga-steam{animation:gaSteam 2.1s ease-out infinite;opacity:0}',
    '@keyframes gaSteam{0%{opacity:0;transform:translateY(2px)}30%{opacity:.95}100%{opacity:0;transform:translateY(-4px)}}',
    '.ga-lid{animation:gaLid 1.2s ease-in-out infinite;transform-origin:50% 100%}',
    '@keyframes gaLid{0%,55%,100%{transform:none}65%{transform:translateY(-1.1px) rotate(-5deg)}75%{transform:translateY(-.6px) rotate(4deg)}85%{transform:none}}',
    '.ga-bubble{animation:gaBubble 2s ease-out infinite;transform-origin:center;opacity:0}',
    '@keyframes gaBubble{0%{opacity:0;transform:translateY(1px) scale(.6)}30%{opacity:1}100%{opacity:0;transform:translateY(-6px) scale(1.25)}}',
    '.ga-wig1,.ga-wig2{animation:gaWig 1.4s ease-in-out infinite;transform-origin:50% 100%}.ga-wig2{animation-direction:reverse}',
    '@keyframes gaWig{0%,100%{transform:rotate(-8deg)}50%{transform:rotate(8deg)}}',
    '.ga-wf{animation:gaWf 1.8s ease-in-out infinite}@keyframes gaWf{0%,100%{opacity:.25}40%{opacity:1}}',
    '.ga-up{animation:gaUpD 1.6s ease-in-out infinite}@keyframes gaUpD{0%,100%{opacity:1}50%{opacity:.2}}',
    '.ga-wave{animation:gaWave 1.6s ease-in-out infinite alternate}@keyframes gaWave{to{transform:translateX(-4px)}}',
    '.ga-beat{animation:gaBeat 1.3s ease-in-out infinite;transform-origin:center}',
    '@keyframes gaBeat{0%,100%{transform:scale(1)}15%{transform:scale(1.14)}30%{transform:scale(1)}45%{transform:scale(1.08)}}',
    '.ga-tv{animation:gaTv 2.4s steps(1) infinite}@keyframes gaTv{0%{opacity:1}12%{opacity:.55}24%{opacity:1}60%{opacity:.75}70%{opacity:1}}',
    '.ga-ring{animation:gaRing 1.6s ease-in-out infinite;transform-origin:50% 100%}',
    '@keyframes gaRing{0%,40%,100%{transform:none}50%{transform:rotate(-13deg)}60%{transform:rotate(10deg)}70%{transform:rotate(-6deg)}80%{transform:rotate(3deg)}}',
    '.ga-lift{animation:gaLift 1.6s ease-in-out infinite}@keyframes gaLift{0%,100%{transform:translateY(2.6px)}50%{transform:translateY(-2.6px)}}',
    '.ga-spin{animation:gaSpin 9s linear infinite;transform-origin:12px 12px}@keyframes gaSpin{to{transform:rotate(360deg)}}',
    '.ga-cush{animation:gaCush 1.8s ease-in-out infinite}@keyframes gaCush{0%,100%{transform:none}50%{transform:translateY(-1px)}}',
    '.ga-door{animation:gaDoor 3.2s ease-in-out infinite;transform-origin:0% 50%}@keyframes gaDoor{0%,20%,100%{transform:scaleX(1)}45%,65%{transform:scaleX(.3)}}',
    '.ga-hopdot{animation:gaHopDot 1.2s ease-in-out infinite}@keyframes gaHopDot{0%,100%{transform:translateY(0)}50%{transform:translateY(-2.6px)}}',
    '.ga-twinkle{animation:gaTw 2.4s ease-in-out infinite;transform-origin:center}@keyframes gaTw{0%,100%{transform:scale(1) rotate(0)}50%{transform:scale(1.12) rotate(18deg)}}',
    '@media (prefers-reduced-motion:reduce){[class^="ga-"],[class*=" ga-"]{animation-duration:6s}}'
  ].join('\n');

  // ───────── puni oblici (Street View / Matterport stil) — 24×24, naprijed = gore ─────────
  // f: puna površina · e: puna sa rupom (evenodd) · r: prsten (samo linija) · d: disk (providna sredina + rub) · c: stepenaste strelice (tok)
  var SHAPES = {
    'arrow':   { f: 'M12 .9l9.6 10.2h-5.9V23H8.3V11.1H2.4z' },
    'nav':     { f: 'M12 1.2l9.3 20.6L12 16.6l-9.3 5.2z' },
    'chevron': { f: 'M12 3.2l10 10.2-3.6 3.5L12 10.4l-6.4 6.5L2 13.4z' },
    'chev2':   { c: ['M12 12.4l9 8.6-3.2 3L12 18.5 6.2 24 3 21z', 'M12 1.5l9 8.6-3.2 3L12 7.6 6.2 13.1 3 10.1z'] },
    'chev3':   { c: ['M12 16.4l7.6 6.4-2.7 2.3L12 21l-4.9 4.1-2.7-2.3z', 'M12 8.8l7.6 6.4-2.7 2.3L12 13.4l-4.9 4.1-2.7-2.3z', 'M12 1.2l7.6 6.4-2.7 2.3L12 5.8 7.1 9.9 4.4 7.6z'] },
    'turn-r':  { f: 'M6.5 23V12.5A6 6 0 0 1 12.5 6.5h3.5V2l7 7-7 7v-4.5h-3.5a1 1 0 0 0-1 1V23z' },
    'turn-l':  { f: 'M17.5 23V12.5a6 6 0 0 0-6-6H8V2L1 9l7 7v-4.5h3.5a1 1 0 0 1 1 1V23z' },
    'uturn':   { f: 'M4.5 23V9.5a7 7 0 0 1 14 0V14H22l-5.5 8-5.5-8h3.5V9.5a3 3 0 0 0-6 0V23z' },
    'stairs-s':{ f: 'M2 22v-5h5v-5h5V7h5V2h5v20z' },
    'steps':   { f: 'M8.6 2.5c1.9 0 2.9 2.3 2.9 5.1s-1.2 5.6-2.8 5.6-3-2.9-3-5.6.9-5.1 2.9-5.1zM6.9 14.6h3.6v2.6a1.8 1.8 0 0 1-3.6 0zM15.4 6.8c1.9 0 2.9 2.3 2.9 5.1s-1.2 5.6-2.8 5.6-3-2.9-3-5.6.9-5.1 2.9-5.1zM13.7 18.9h3.6v2.2a1.8 1.8 0 0 1-3.6 0z' },
    'disc':    { d: 1 },
    'ring':    { r: 1 },
    'target-s':{ e: 'M12 1.5a10.5 10.5 0 1 0 0 21a10.5 10.5 0 1 0 0-21zM12 5.2a6.8 6.8 0 1 1 0 13.6a6.8 6.8 0 1 1 0-13.6zM12 8.6a3.4 3.4 0 1 0 0 6.8a3.4 3.4 0 1 0 0-6.8z' },
    'dot-s':   { f: 'M12 4a8 8 0 1 0 0 16a8 8 0 1 0 0-16z' },
    'diamond': { f: 'M12 1.5L22.5 12 12 22.5 1.5 12z' },
    'hex':     { f: 'M12 1.5l9.1 5.25v10.5L12 22.5l-9.1-5.25V6.75z' },
    'plus-s':  { f: 'M9.4 2h5.2v7.4H22v5.2h-7.4V22H9.4v-7.4H2V9.4h7.4z' },
    'star-s':  { f: 'M12 1.6l3.2 6.6 7.2 1-5.2 5.1 1.2 7.2L12 18.1l-6.4 3.4 1.2-7.2L1.6 9.2l7.2-1z' },
    'info-s':  { e: 'M12 1.5a10.5 10.5 0 1 0 0 21a10.5 10.5 0 1 0 0-21zM10.6 10h2.8v8h-2.8zM12 5.3a1.7 1.7 0 1 0 0 3.4a1.7 1.7 0 1 0 0-3.4z' },
    'pin-s':   { e: 'M12 1.2a7.8 7.8 0 0 0-7.8 7.8c0 5.8 7.8 14 7.8 14s7.8-8.2 7.8-14A7.8 7.8 0 0 0 12 1.2zM12 5.8a3.2 3.2 0 1 1 0 6.4a3.2 3.2 0 1 1 0-6.4z' },
    'play-s':  { e: 'M12 1.5a10.5 10.5 0 1 0 0 21a10.5 10.5 0 1 0 0-21zM9.6 7.2v9.6l7.6-4.8z' },
    'warn-s':  { e: 'M12 1.8L23.2 21.6H.8zM10.7 8.6h2.6v6.4h-2.6zM12 16.4a1.4 1.4 0 1 0 0 2.8a1.4 1.4 0 1 0 0-2.8z' },
    'home-s':  { f: 'M12 1.8L1.2 11.2h3.3V22h6v-6.5h3V22h6V11.2h3.3z' },
    'door-s':  { e: 'M4.5 22.5V3a1.5 1.5 0 0 1 1.5-1.5h12A1.5 1.5 0 0 1 19.5 3v19.5zM14.6 10.8a1.3 1.3 0 1 0 0 2.6a1.3 1.3 0 1 0 0-2.6z' }
  };
  function shapeSvg(name, color) {
    if (PFLOOR[name]) return '<span class="ipz-tile f" style="' + palStyle(premPal(color)) + '">' + premFloorSvg(name) + '</span>';
    var sh = SHAPES[name] || SHAPES.arrow, col = colorCss(color);
    var edge = color === 'dark' ? 'rgba(255,255,255,.55)' : 'rgba(0,0,0,.38)';
    var body;
    if (sh.f) body = '<path class="f" d="' + sh.f + '" fill="' + col + '" stroke="' + edge + '" stroke-width=".6" stroke-linejoin="round"/>';
    else if (sh.e) body = '<path class="f" d="' + sh.e + '" fill="' + col + '" fill-rule="evenodd" stroke="' + edge + '" stroke-width=".5" stroke-linejoin="round"/>';
    else if (sh.c) body = sh.c.map(function (d, i) {
      return '<path class="f fl" style="animation-delay:' + (i * 0.22 - 1.3).toFixed(2) + 's" d="' + d + '" fill="' + col + '" stroke="' + edge + '" stroke-width=".6" stroke-linejoin="round"/>';
    }).join('');
    else if (sh.r) body = '<circle class="st" cx="12" cy="12" r="9" fill="none" stroke="' + col + '" stroke-width="3.4"/>' +
      '<circle cx="12" cy="12" r="10.9" fill="none" stroke="' + edge + '" stroke-width=".5"/><circle cx="12" cy="12" r="7.1" fill="none" stroke="' + edge + '" stroke-width=".5"/>';
    else body = '<circle class="f" cx="12" cy="12" r="10" fill="' + col + '" fill-opacity=".32"/>' +
      '<circle class="st" cx="12" cy="12" r="10" fill="none" stroke="' + col + '" stroke-width="1.9"/>' +
      '<circle cx="12" cy="12" r="11.1" fill="none" stroke="' + edge + '" stroke-width=".45"/>';
    return '<svg viewBox="0 0 24 24">' + body + '</svg>';
  }

  // homografija: kvadrat B×B px → četvorougao na ekranu (TL, TR, BR, BL)  [Heckbert]
  function quadMatrix(B, p) {
    var x0 = p[0][0], y0 = p[0][1], x1 = p[1][0], y1 = p[1][1], x2 = p[2][0], y2 = p[2][1], x3 = p[3][0], y3 = p[3][1];
    var dx1 = x1 - x2, dx2 = x3 - x2, dy1 = y1 - y2, dy2 = y3 - y2, sx = x0 - x1 + x2 - x3, sy = y0 - y1 + y2 - y3;
    var den = dx1 * dy2 - dx2 * dy1;
    if (Math.abs(den) < 1e-9) return null;
    var g = (sx * dy2 - dx2 * sy) / den, h = (dx1 * sy - sx * dy1) / den;
    var a = x1 - x0 + g * x1, b = x3 - x0 + h * x3, d = y1 - y0 + g * y1, e = y3 - y0 + h * y3;
    return 'matrix3d(' + [a / B, d / B, 0, g / B, b / B, e / B, 0, h / B, 0, 0, 1, 0, x0, y0, 0, 1].join(',') + ')';
  }

  // homografija za pravougaonik Bw×Bh (premium natpisi nisu kvadratni)
  function quadMatrix2(Bw, Bh, p) {
    var x0 = p[0][0], y0 = p[0][1], x1 = p[1][0], y1 = p[1][1], x2 = p[2][0], y2 = p[2][1], x3 = p[3][0], y3 = p[3][1];
    var dx1 = x1 - x2, dx2 = x3 - x2, dy1 = y1 - y2, dy2 = y3 - y2, sx = x0 - x1 + x2 - x3, sy = y0 - y1 + y2 - y3;
    var den = dx1 * dy2 - dx2 * dy1;
    if (Math.abs(den) < 1e-9) return null;
    var g = (sx * dy2 - dx2 * sy) / den, h = (dx1 * sy - sx * dy1) / den;
    var a = x1 - x0 + g * x1, b = x3 - x0 + h * x3, d = y1 - y0 + g * y1, e = y3 - y0 + h * y3;
    return 'matrix3d(' + [a / Bw, d / Bw, 0, g / Bw, b / Bh, e / Bh, 0, h / Bh, 0, 0, 1, 0, x0, y0, 0, 1].join(',') + ')';
  }

  // ═════════════ PREMIUM OZNAKE (01.12.2026) — strelice na podu, natpisi, ikone za restorane ═════════════
  // folder ovog skripta (fontovi stoje pored njega u /static/)
  var SCRIPT_BASE = ((document.currentScript && document.currentScript.src) || '').replace(/[?#].*$/, '').replace(/[^\/]*$/, '');
  // palete: c = glavna, c2 = odsjaj, edge = tanka ivica, glass = staklo, icn = boja ikone, txt = tekst, rim = metalni rub,
  //         ci = znak na punoj boji, plq = podloga table
  var PLQ_DARK = 'linear-gradient(160deg,rgba(28,22,16,.94),rgba(12,10,8,.94))';
  function tone(c, hi, lo, ci) {
    return { c: c, c2: hi, edge: 'rgba(255,248,236,.55)', glass: 'rgba(14,12,11,.6)', icn: hi, txt: '#f7f1e8',
             rim: 'linear-gradient(140deg,' + hi + ',' + lo + ' 45%,' + hi + ' 72%,' + lo + ')', ci: ci || '#fff', plq: PLQ_DARK };
  }
  var PREM_C = {
    gold: { c: '#d6b26e', c2: '#fbeed0', edge: 'rgba(255,248,230,.6)', glass: 'rgba(16,13,10,.58)', icn: '#e2c387', txt: '#f5efe4',
            rim: 'linear-gradient(140deg,#f6e7c4,#a8823f 45%,#f1d9a0 70%,#8f6c33)', ci: '#17130e', plq: PLQ_DARK },
    white: { c: '#f6f3ee', c2: '#ffffff', edge: 'rgba(0,0,0,.35)', glass: 'rgba(18,18,20,.45)', icn: '#ffffff', txt: '#ffffff',
             rim: 'linear-gradient(140deg,#fff,#cfcac2 50%,#fff)', ci: '#17130e', plq: PLQ_DARK },
    graphite: { c: '#1c1c20', c2: '#4a4a52', edge: 'rgba(255,255,255,.7)', glass: 'rgba(250,248,244,.74)', icn: '#1c1c20', txt: '#1c1c20',
                rim: 'linear-gradient(140deg,#3a3a40,#0e0e10 50%,#55555c)', ci: '#ffffff',
                plq: 'linear-gradient(160deg,rgba(252,250,246,.96),rgba(230,226,218,.96))' },
    voli: tone('#d7141e', '#ff7a7f', '#8c0a10'),
    bordo: tone('#8e2338', '#e6a2b0', '#4d0f1c'),
    copper: tone('#c4753f', '#f6cfae', '#7d3d18', '#2a150a'),
    rose: tone('#d9a08b', '#fbe3d8', '#9a6250', '#2c1810'),
    emerald: tone('#1f8a64', '#9fe3c6', '#0b4433'),
    navy: tone('#2b4c8f', '#b5c8f0', '#13234a'),
    sage: tone('#8a9a63', '#dfe7c9', '#4e5a34', '#1d2212'),
    orange: tone('#ff7a2e', '#ffc9a3', '#9a3f0c', '#2a1204')
  };
  PREM_C.dark = PREM_C.graphite;
  // drugi set natpisa: acc = tamni ton za svijetli papir, glow = boja neona, lt = boja krede
  (function () {
    var ACC = { gold: '#8a6a2f', white: '#5f5a52', graphite: '#1c1c20', voli: '#b5121b', bordo: '#7a1d30', copper: '#9a5428', rose: '#9a6250',
                emerald: '#16704f', navy: '#22407c', sage: '#5d6b3c', orange: '#b8501a' };
    var GLOW = { gold: '#e8b85c', white: '#eef2ff', graphite: '#dfe4ff' }, LT = { gold: '#f1d9a0', white: '#ffffff', graphite: '#e4e2dc' };
    for (var k in PREM_C) { var p = PREM_C[k]; p.acc = ACC[k] || p.c; p.glow = GLOW[k] || p.c; p.lt = LT[k] || p.c2; }
  })();
  // bilo koja boja (#rrggbb, boja brenda, stare boje) → paleta
  function hexPal(hex) {
    var r = parseInt(hex.substr(1, 2), 16), g = parseInt(hex.substr(3, 2), 16), b = parseInt(hex.substr(5, 2), 16);
    var mix = function (t) {
      return '#' + [r, g, b].map(function (v) { var x = Math.round(v + (255 - v) * t).toString(16); return x.length < 2 ? '0' + x : x; }).join('');
    };
    var light = (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.62;
    var dk = '#' + [r, g, b].map(function (v) { var x = Math.round(v * 0.75).toString(16); return x.length < 2 ? '0' + x : x; }).join('');
    return { c: hex, c2: mix(0.55), edge: 'rgba(255,255,255,.6)', glass: 'rgba(14,12,12,.6)', icn: light ? hex : '#ffffff', txt: '#ffffff',
             rim: 'linear-gradient(140deg,' + mix(0.6) + ',' + hex + ' 50%,' + mix(0.35) + ')', ci: light ? '#17130e' : '#ffffff', plq: PLQ_DARK,
             acc: dk, glow: hex, lt: mix(0.5) };
  }
  var BRAND = null, PAL_CACHE = {};
  function premPal(color) {
    if (color === 'brand') return BRAND ? hexPal(BRAND) : PREM_C.gold;
    if (PREM_C[color]) return PREM_C[color];
    var hx = colorCss(color);
    if (hx.charAt(0) !== '#') return PREM_C.gold;
    return PAL_CACHE[hx] || (PAL_CACHE[hx] = hexPal(hx));
  }
  function palStyle(p) {
    return '--c:' + p.c + ';--c2:' + p.c2 + ';--edge:' + p.edge + ';--glass:' + p.glass + ';--icn:' + p.icn + ';--txt:' + p.txt +
      ';--rim:' + p.rim + ';--ci:' + p.ci + ';--plq:' + p.plq + ';--acc:' + p.acc + ';--glow:' + p.glow + ';--lt:' + p.lt;
  }
  function setPalVars(node, p) {
    ['c', 'c2', 'edge', 'glass', 'icn', 'txt', 'rim', 'ci', 'plq', 'acc', 'glow', 'lt'].forEach(function (k) { node.style.setProperty('--' + k, p[k]); });
  }

  // ikone za restorane / ugostiteljstvo (24×24, tanka linija)
  var RIC = {
    'r-restoran': 'M7 3v5.5a2 2 0 0 0 4 0V3M9 3v18M17.2 3c-1.8 1.2-2.7 3.6-2.7 6.6V13h2.7v8',
    'r-vino': 'M8 3h8l-.5 5a3.5 3.5 0 0 1-7 0zM12 11.6V20.2M8.6 20.6h6.8',
    'r-bar': 'M4.5 4.5h15L12 13zM12 13v7.2M8.6 20.6h6.8M15.8 4.5l1.9-2.1M9 7.6h.01',
    'r-kafa': 'M5 9.5h11v4.5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5zM16 11h1.4a2.4 2.4 0 0 1 0 4.8H16M8.8 3.6c0 1.1-.9 1.5-.9 2.6M12.2 3.6c0 1.1-.9 1.5-.9 2.6',
    'r-terasa': 'M3.2 11.5a8.8 8.8 0 0 1 17.6 0zM12 11.5v9.3M8.6 20.8h6.8M12 2.7v.1',
    'r-kuhinja': 'M7 14.5a3.8 3.8 0 0 1-.4-7.6 5.4 5.4 0 0 1 10.8 0A3.8 3.8 0 0 1 17 14.5zM7 14.5V20h10v-5.5M7 17.2h10',
    'r-vip': 'M3.5 8.2l4.2 3.6L12 5l4.3 6.8 4.2-3.6-1.8 9.8H5.3zM5.3 20.6h13.4',
    'r-wc': 'M12 3.5v17M6.5 5.2a1.5 1.5 0 1 0 0 .01M17.5 5.2a1.5 1.5 0 1 0 0 .01M4.6 9h3.8v5.2h-.9V20H5.5v-5.8h-.9zM17.5 9l2.4 6.4h-1.5V20h-1.8v-4.6h-1.5z',
    // muški / ženski toalet (09.12.2026, UI/UX alat, varijanta A — cijela silueta kao „Toalet“)
    'r-wc-m': 'M12 2.6a1.9 1.9 0 1 0 0 3.8a1.9 1.9 0 1 0 0-3.8zM8.8 8.4h6.4v7.2h-1.4V21h-3.6v-5.4H8.8zM12 15.8V21',
    'r-wc-z': 'M12 2.6a1.9 1.9 0 1 0 0 3.8a1.9 1.9 0 1 0 0-3.8zM10.2 8.4h3.6l3 7.6H7.2zM10.6 16.2V21M13.4 16.2V21',
    'r-recepcija': 'M4 17h16M5.5 17a6.5 6.5 0 0 1 13 0M12 10.5V8.6M10.2 8.2h3.6M3 20.2h18',
    'r-meni': 'M4 5.5A1.5 1.5 0 0 1 5.5 4H11v16H5.5A1.5 1.5 0 0 1 4 18.5zM20 5.5A1.5 1.5 0 0 0 18.5 4H13v16h5.5a1.5 1.5 0 0 0 1.5-1.5zM6.6 8.2h2.4M15 8.2h2.4M6.6 11.2h2.4M15 11.2h2.4',
    'r-djeca': 'M12 3a5.4 5.4 0 0 1 5.4 5.4c0 3.6-2.9 6.4-5.4 6.4S6.6 12 6.6 8.4A5.4 5.4 0 0 1 12 3zM11 14.8l1 1.4 1-1.4M12 16.2c-.8 1.5.8 2.6 0 4.6',
    'r-parking': 'M7 3.5h10a3.5 3.5 0 0 1 3.5 3.5v10a3.5 3.5 0 0 1-3.5 3.5H7A3.5 3.5 0 0 1 3.5 17V7A3.5 3.5 0 0 1 7 3.5zM10 16.6V7.8h3a2.6 2.6 0 0 1 0 5.2h-3',
    'r-ulaz': 'M10 4.5h8.5v15H10M3.5 12h10M10.5 9l3 3-3 3',
    'r-izlaz': 'M14 4.5H5.5v15H14M10 12h10M17 9l3 3-3 3',
    'r-lift': 'M5 3.5h14v17H5zM8.6 10.2l2-2.5 2 2.5M11.4 13.8l2 2.5 2-2.5',
    'r-stepenice': 'M3.5 19.5h4v-4h4v-4h4v-4h5',
    'r-info': 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM12 10.8v5.8M12 7.6v.1',
    'r-muzika': 'M9 18V5.6l11-2.1V16M9 18a2.5 2.5 0 1 1-5 0a2.5 2.5 0 1 1 5 0zM20 16a2.5 2.5 0 1 1-5 0a2.5 2.5 0 1 1 5 0z',
    'r-proslava': 'M4 20.6h16M5 20.6v-7h14v7M5 16.6c2.3 1.4 4.7 1.4 7 0s4.7-1.4 7 0M12 13.6V10.2M12 7.4c-.9-.8-.9-1.9 0-3 .9 1.1.9 2.2 0 3z',
    'r-rostilj': 'M12 21a6 6 0 0 0 6-6c0-4-3.5-5.5-3.5-9.5C12 7 10.5 9 10.5 11.2 9.2 10.6 8.6 9.4 8.6 8.2 6.9 10 6 12.4 6 15a6 6 0 0 0 6 6z',
    'r-desert': 'M8 10.5h8L12 21zM7.5 10.5a4.5 4.5 0 0 1 9 0M12 3.5v1.5',
    'r-pogled': 'M3 18h18M6.5 18a5.5 5.5 0 0 1 11 0M12 6.5V4.5M5.6 9.6 4.2 8.2M18.4 9.6l1.4-1.4M3 14.5h1.5M19.5 14.5H21',
    'r-wifi': 'M2.5 9a14 14 0 0 1 19 0M5.5 12.3a9.5 9.5 0 0 1 13 0M8.6 15.5a5 5 0 0 1 6.8 0M12 19v.1',
    // dron (08.12.2026, UI/UX alat): kvadkopter odozgo — rotori sa elisama, da se ne miješa sa znakom ⌘
    'r-dron': 'M5.5 3a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5zM18.5 3a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5zM5.5 16a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5zM18.5 16a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5zM3.8 4.2l3.4 2.6M16.8 4.2l3.4 2.6M3.8 17.2l3.4 2.6M16.8 17.2l3.4 2.6M7.3 7.3L9.6 9.6M16.7 7.3l-2.3 2.3M7.3 16.7l2.3-2.3M16.7 16.7l-2.3-2.3M10.6 9.4h2.8a1.2 1.2 0 0 1 1.2 1.2v2.8a1.2 1.2 0 0 1-1.2 1.2h-2.8a1.2 1.2 0 0 1-1.2-1.2v-2.8a1.2 1.2 0 0 1 1.2-1.2z'
  };
  function premIcon(name, ink, w) {
    var d = RIC[name] || ICONS[name];
    if (d == null || name === 'dot') d = name === 'dot' ? 'M12 9.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5z' : RIC['r-info'];
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + d + '" fill="none" stroke="' + (ink || 'var(--icn)') +
      '" stroke-width="' + (w || 1.6) + '" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  }

  // strelice na podu (pogled odozgo, naprijed = gore, 100×100); k = koliko su veće od starih
  var PUID = 0;
  var PFLOOR = {
    'p-aura': { k: 1.45, f: function (u) {
      return '<defs><radialGradient id="' + u + 'g"><stop offset="0" stop-color="var(--c)" stop-opacity=".55"/><stop offset=".6" stop-color="var(--c)" stop-opacity=".12"/><stop offset="1" stop-color="var(--c)" stop-opacity="0"/></radialGradient>' +
        '<linearGradient id="' + u + 'a" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--c2)"/><stop offset="1" stop-color="var(--c)"/></linearGradient></defs>' +
        '<circle class="bre" cx="50" cy="50" r="49" fill="url(#' + u + 'g)"/>' +
        '<circle cx="50" cy="50" r="31" fill="var(--glass)" stroke="var(--edge)" stroke-width="1.4"/>' +
        '<circle class="rip" cx="50" cy="50" r="31" fill="none" stroke="var(--c)" stroke-width="2.2"/>' +
        '<circle class="rip d2" cx="50" cy="50" r="31" fill="none" stroke="var(--c)" stroke-width="2.2"/>' +
        '<path d="M50 29.5l15.5 24.5-15.5-7-15.5 7z" fill="url(#' + u + 'a)" stroke="var(--edge)" stroke-width=".8" stroke-linejoin="round"/>';
    } },
    'p-komet': { k: 1.15, f: function (u) {
      var sh = 'M50 6l17 26H57.5L54 92h-8l-3.5-60H33z';
      return '<defs><linearGradient id="' + u + 'b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--c2)"/><stop offset=".35" stop-color="var(--c)"/><stop offset="1" stop-color="var(--c)" stop-opacity="0"/></linearGradient>' +
        '<linearGradient id="' + u + 's" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".85"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>' +
        '<clipPath id="' + u + 'c"><path d="' + sh + '"/></clipPath></defs>' +
        '<path d="' + sh + '" fill="var(--c)" opacity=".28" transform="translate(0 2)" style="filter:blur(3px)"/>' +
        '<path d="' + sh + '" fill="url(#' + u + 'b)" stroke="var(--edge)" stroke-width=".7" stroke-linejoin="round"/>' +
        '<g clip-path="url(#' + u + 'c)"><rect class="sweep" x="30" y="20" width="40" height="26" fill="url(#' + u + 's)"/></g>';
    } },
    'p-kaskada': { k: 1.1, f: function () {
      var ch = function (y, i) {
        return '<path class="seq" style="animation-delay:' + (i * 0.3 - 1.8).toFixed(1) + 's" d="M28 ' + (y + 14) + 'L50 ' + y + 'l22 14" fill="none" stroke="var(--c)" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>';
      };
      return '<ellipse cx="50" cy="52" rx="30" ry="44" fill="var(--glass)" opacity=".55"/>' +
        '<ellipse cx="50" cy="52" rx="30" ry="44" fill="none" stroke="var(--edge)" stroke-width=".9" opacity=".7"/>' + ch(66, 0) + ch(45, 1) + ch(24, 2);
    } },
    'p-orbita': { k: 1.3, f: function (u) {
      return '<defs><linearGradient id="' + u + 'o" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="var(--c)" stop-opacity="0"/><stop offset="1" stop-color="var(--c2)"/></linearGradient></defs>' +
        '<circle cx="50" cy="50" r="34" fill="var(--glass)" opacity=".7"/>' +
        '<circle cx="50" cy="50" r="34" fill="none" stroke="var(--edge)" stroke-width="1.2" opacity=".6"/>' +
        '<g class="spin"><path d="M50 16a34 34 0 0 1 34 34" fill="none" stroke="url(#' + u + 'o)" stroke-width="4" stroke-linecap="round"/><circle cx="84" cy="50" r="3.2" fill="var(--c2)"/></g>' +
        '<path d="M50 4l9 11H41z" fill="var(--c)"/>' +
        '<path d="M50 33l12 19-12-5.5L38 52z" fill="var(--c)" stroke="var(--edge)" stroke-width=".7" stroke-linejoin="round"/>';
    } },
    'p-staza': { k: 1.15, f: function () {
      var dot = function (y, r, i) { return '<circle class="seq" style="animation-delay:' + (i * 0.22 - 1.8).toFixed(2) + 's" cx="50" cy="' + y + '" r="' + r + '" fill="var(--c)"/>'; };
      return '<path d="M50 90V30" stroke="var(--edge)" stroke-width=".8" stroke-dasharray="1.5 3" opacity=".6"/>' +
        dot(90, 3.2, 0) + dot(76, 3.8, 1) + dot(62, 4.4, 2) + dot(48, 5, 3) +
        '<path class="seq" style="animation-delay:-.92s" d="M50 10l15 22-15-6.5L35 32z" fill="var(--c)" stroke="var(--edge)" stroke-width=".8" stroke-linejoin="round"/>';
    } },
    'p-linija': { k: 1.1, f: function () {
      var a = 'M50 8l24 28H60v52H40V36H26z';
      return '<path class="glow" d="' + a + '" fill="none" stroke="var(--c)" stroke-width="7" stroke-linejoin="round" opacity=".35" style="filter:blur(3px)"/>' +
        '<path d="' + a + '" fill="var(--glass)" fill-opacity=".35" stroke="var(--c)" stroke-width="2.2" stroke-linejoin="round"/>' +
        '<path d="M50 15.5l16 18.7H56v47.6H44V34.2H34z" fill="none" stroke="var(--c2)" stroke-width=".8" stroke-linejoin="round" opacity=".8"/>';
    } },
    'p-krug': { k: 1.35, f: function () {
      return '<circle class="rip" cx="50" cy="50" r="40" fill="none" stroke="var(--c)" stroke-width="1.6"/>' +
        '<circle class="rip d2" cx="50" cy="50" r="40" fill="none" stroke="var(--c)" stroke-width="1.6"/>' +
        '<circle cx="50" cy="50" r="30" fill="var(--glass)" stroke="var(--edge)" stroke-width="1.2"/>' +
        '<circle cx="50" cy="50" r="22" fill="none" stroke="var(--c)" stroke-width="3"/>' +
        '<circle class="bre" cx="50" cy="50" r="7" fill="var(--c2)"/>';
    } },
    'p-skret': { k: 1.1, f: function (u) {
      return '<defs><linearGradient id="' + u + 't" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="var(--c)" stop-opacity=".15"/><stop offset=".55" stop-color="var(--c)"/><stop offset="1" stop-color="var(--c2)"/></linearGradient></defs>' +
        '<path d="M38 92V50a18 18 0 0 1 18-18h8V18l24 24-24 24V52h-8a2 2 0 0 0-2 2v38z" fill="url(#' + u + 't)" stroke="var(--edge)" stroke-width=".8" stroke-linejoin="round"/>';
    } },
    'p-skret-l': { k: 1.1, f: function (u) { return '<g transform="matrix(-1 0 0 1 100 0)">' + PFLOOR['p-skret'].f(u) + '</g>'; } }
  };
  function premFloorSvg(name) {
    var pf = PFLOOR[name] || PFLOOR['p-aura'];
    return '<svg class="ipm" viewBox="0 0 100 100" aria-hidden="true">' + pf.f('ipm' + (++PUID)) + '</svg>';
  }
  // premium natpisi (vrsta „icon“, style = p-med | p-pill | p-plq | p-dot)
  var PSTYLES = { 'p-med': 1, 'p-pill': 1, 'p-plq': 1, 'p-dot': 1 };
  var escT = function (x) { return String(x == null ? '' : x).replace(/[&<>"']/g, function (ch) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]; }); };
  // ── drugi premium set natpisa (08.12.2026): 16 oblika, svi mogu u ogledalo (o.flip) ──
  // u ogledalu se cijeli natpis okrene (strelica i strana zamijene mjesta), a dijelovi .nf se vrate nazad pa tekst ostaje čitljiv
  var PNEW = { 'p-post': 1, 'p-arch': 1, 'p-label': 1, 'p-neon': 1, 'p-flag': 1, 'p-chalk': 1, 'p-line': 1, 'p-ribbon': 1,
               'p-num': 1, 'p-stamp': 1, 'p-totem': 1, 'p-card': 1, 'p-dist': 1, 'p-oval': 1, 'p-text': 1, 'p-deco': 1 };
  for (var pk in PNEW) PSTYLES[pk] = 1;
  var FLIPS = { 'p-pill': 1 }; for (var fk2 in PNEW) FLIPS[fk2] = 1;      // natpisi koji imaju smjer
  function iconD(name) {
    var d = RIC[name] || ICONS[name];
    return d == null || name === 'dot' ? RIC['r-info'] : d;
  }
  function sic(name, ink, w, px) {
    return '<svg viewBox="0 0 24 24" aria-hidden="true" style="width:' + px + 'px;height:' + px + 'px"><path d="' + iconD(name) +
      '" fill="none" stroke="' + (ink || 'var(--icn)') + '" stroke-width="' + (w || 1.6) + '" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  }
  function arSvg(action, px) {
    var d = action === 'url' ? 'M7 17L17 7M9 7h8v8' : 'M5 12h14M13 6l6 6-6 6';
    return '<span class="ar" style="width:' + px + 'px;height:' + px + 'px"><svg viewBox="0 0 24 24" aria-hidden="true" style="width:100%;height:100%">' +
      '<path d="' + d + '" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg></span>';
  }
  // strelica koja pokazuje NAZAD — ka mjestu na koje se natpis odnosi (tačka kod linije, zid kod zastavice)
  function arBack(px) {
    return '<span class="ar bk" style="width:' + px + 'px;height:' + px + 'px"><svg viewBox="0 0 24 24" aria-hidden="true" style="width:100%;height:100%">' +
      '<path d="M19 12H5M11 6l-6 6 6 6" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg></span>';
  }
  function premSign2(style, icon, label, sub, action, o) {
    o = o || {};
    action = action || 'scene';
    var lab = escT(label || (action === 'info' ? 'Info' : 'Dalje'));
    var em = sub != null && sub !== '' ? sub : (label ? ({ scene: 'Dalje', url: 'Link' }[action] || '') : '');
    em = escT(em);
    var go = action === 'scene' || action === 'url';                     // strelica samo kad vodi negdje
    var ar = function (px) { return go ? arSvg(action, px) : ''; };
    var tx = '<span class="nf tx">' + (em ? '<em>' + em + '</em>' : '') + '<b>' + lab + '</b></span>';
    var num = escT(o.num || '');
    var u = 'ipz' + (++PUID);
    var h = '';
    switch (style) {
      case 'p-post':
        h = '<span class="sh"></span><div class="pl"><div class="in"><span class="nf ci">' + sic(icon, 'var(--ci)', 1.8, 20) + '</span>' + tx + ar(18) + '</div></div>'; break;
      case 'p-arch':
        h = '<div class="in gl rimx"><span class="nf ico">' + sic(icon, 'var(--icn)', 1.6, 24) + '</span>' + tx +
          (go ? '<span class="rw"><i></i>' + ar(18) + '<i></i></span>' : '') + '</div>'; break;
      case 'p-label':
        h = '<svg class="frm" viewBox="0 0 206 128" aria-hidden="true" style="position:absolute;left:0;top:0;width:206px;height:128px"><defs><linearGradient id="' + u + 'p" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fbf5e8"/><stop offset="1" stop-color="#e9dcc2"/></linearGradient></defs>' +
          '<path d="M12 0H194L206 12V116L194 128H12L0 116V12Z" fill="url(#' + u + 'p)"/>' +
          '<path d="M14 6H192L200 14V114L192 122H14L6 114V14Z" fill="none" stroke="var(--acc)" stroke-width="1.2"/>' +
          '<path d="M17 10H189L196 17V111L189 118H17L10 111V17Z" fill="none" stroke="var(--acc)" stroke-width=".6" opacity=".7"/></svg>' +
          '<div class="in"><span class="nf tx">' + (em ? '<em>' + em + '</em>' : '') + '<b>' + lab + '</b>' +
          '<svg class="orn" viewBox="0 0 92 10" aria-hidden="true" style="width:92px;height:10px"><path d="M2 5H38M54 5H90" stroke="var(--acc)" stroke-width=".9"/><path d="M46 1L50 5 46 9 42 5Z" fill="var(--acc)"/></svg></span></div>' + ar(16); break;
      case 'p-neon':
        h = '<div class="bp">' + tx + ar(24) + '</div>'; break;
      case 'p-flag':
        h = '<span class="mt"></span><span class="rod"></span><span class="chn" style="left:30px"></span><span class="chn" style="right:22px"></span>' +
          // strelica pokazuje ka zidu sa kog zastavica visi (tamo je ulaz) — 08.12.2026
          '<div class="pi gl rimx">' + (go ? arBack(18) : '') + '<span class="nf ico">' + sic(icon, 'var(--icn)', 1.6, 22) + '</span>' + tx + '</div>'; break;
      case 'p-chalk':
        h = '<svg class="hk" viewBox="0 0 70 22" aria-hidden="true" style="width:70px;height:22px"><path d="M6 21L35 3L64 21" fill="none" stroke="#8a6a46" stroke-width="1.4"/><circle cx="35" cy="3" r="2.6" fill="#c9a36a"/></svg>' +
          '<div class="fr"><div class="bd"><span class="nf tx">' + (em ? '<em>' + em + '</em>' : '') + '<b>' + lab + '</b>' +
          '<svg class="ul" viewBox="0 0 84 8" aria-hidden="true" style="width:84px;height:8px"><path d="M2 5c12-3 22 1 34-1s26-2 46 0" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg></span>' +
          (go ? '<span class="ar ch" style="width:40px;height:20px"><svg viewBox="0 0 40 20" aria-hidden="true" style="width:100%;height:100%"><path d="M3 11c9-2 20-2 32-1M27 4c3 2 6 4 9 6-3 2-6 4-8 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></span>' : '') +
          '</div></div>'; break;
      case 'p-line':
        h = '<span class="dt"></span><svg class="ln" viewBox="0 0 64 40" aria-hidden="true" style="width:64px;height:40px"><path d="M0 38H26L50 6H64" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>' +
          // strelica pokazuje nazad, ka svijetlećoj tački (08.12.2026 — Nikola: „treba da pokazuje u pravcu tačke“)
          '<div class="bx gl">' + (go ? arBack(18) : '') + tx + '</div>'; break;
      case 'p-ribbon':
        h = '<div class="md gl rimx"><span class="nf">' + sic(icon, 'var(--icn)', 1.5, 36) + '</span></div>' +
          '<div class="rbw"><div class="rb"><span class="nf"><b>' + lab + '</b></span>' + ar(16) + '</div></div>' + (em ? '<span class="nf"><em>' + em + '</em></span>' : ''); break;
      case 'p-num':
        h = '<div class="in gl rimx"><span class="nf num">' + (num || '1') + '</span><span class="dv"></span>' + tx + ar(18) + '</div>'; break;
      case 'p-stamp':
        var t = ((label || 'Dalje') + ' • ' + (sub || (label ? 'Dalje' : '')) + ' • ').replace(/ • {1,2}• $/, ' • ').toUpperCase();
        if (t.length < 22) t = t + t;
        h = '<div class="nf disc gl"><svg viewBox="0 0 134 134" aria-hidden="true" style="width:134px;height:134px"><defs><path id="' + u + 'c" d="M67 67m-49 0a49 49 0 1 1 98 0a49 49 0 1 1-98 0"/></defs>' +
          '<circle cx="67" cy="67" r="64" fill="none" stroke="var(--c)" stroke-width="1.6"/><circle cx="67" cy="67" r="60" fill="none" stroke="var(--c)" stroke-width=".6" opacity=".6"/>' +
          '<circle cx="67" cy="67" r="38" fill="none" stroke="var(--c)" stroke-width=".8" stroke-dasharray="1.5 3"/>' +
          '<text font-family="IgniSans,system-ui,sans-serif" font-weight="700" font-size="10.5" letter-spacing="2.4" fill="var(--icn)"><textPath href="#' + u + 'c" textLength="300" lengthAdjust="spacing">' + escT(t) + '</textPath></text>' +
          '<circle cx="67" cy="67" r="27" fill="var(--c)"/><g transform="translate(53 53) scale(1.17)"><path d="' + iconD(icon) + '" fill="none" stroke="var(--ci)" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></g></svg></div>' +
          (go ? '<span class="pt"></span>' : ''); break;
      case 'p-totem':
        h = '<div class="in gl rimx"><span class="nf ico">' + sic(icon, 'var(--icn)', 1.6, 22) + '</span><span class="nf tx"><b>' + lab + '</b>' + (em ? '<em>' + em + '</em>' : '') + '</span>' +
          (go ? '<span class="ac">' + ar(18) + '</span>' : '') + '</div>'; break;
      case 'p-card':
        h = '<span class="nf tl">' + sic(icon, 'var(--ci)', 1.6, 28) + '</span>' + tx + (go ? '<span class="cv">' + ar(16) + '</span>' : '<span class="cv0"></span>'); break;
      case 'p-dist':
        h = '<span class="nf ci">' + sic(icon, 'var(--ci)', 1.8, 20) + '</span>' + tx +
          (go || num ? '<span class="ds">' + ar(18) + (num ? '<span class="nf m">' + num + ' m</span>' : '') + '</span>' : ''); break;
      case 'p-oval':
        h = '<div class="ov gl rimx"><span class="dm a"></span><span class="dm b"></span>' + tx + ar(16) + '</div>'; break;
      case 'p-text':
        h = tx + '<span class="rl"><i></i>' + (go ? ar(20) : '') + '</span>'; break;
      case 'p-deco':
        var C = function (x, y, sx, sy) { return '<g transform="translate(' + x + ' ' + y + ') scale(' + sx + ' ' + sy + ')"><path d="M0 18V0H18M4 14V4H14M8 10V8H10" fill="none" stroke="currentColor" stroke-width="1"/></g>'; };
        h = '<svg class="dc" viewBox="0 0 226 116" aria-hidden="true" style="position:absolute;left:0;top:0;width:226px;height:116px"><rect x="5.5" y="5.5" width="215" height="105" fill="none" stroke="currentColor" stroke-width=".8" opacity=".55"/>' +
          C(10, 10, 1, 1) + C(216, 10, -1, 1) + C(10, 106, 1, -1) + C(216, 106, -1, -1) + '</svg>' +
          '<div class="in">' + tx + (go ? '<span class="rw"><i></i>' + ar(16) + '<i></i></span>' : '') + '</div>'; break;
    }
    var extra = style === 'p-dist' ? ' gl rimx' : '';
    return '<div class="ipz-s ipz-' + style.slice(2) + extra + dirCls(o.flip) + '">' + h + '</div>';
  }
  // smjer natpisa: 0 = desno, 1 = lijevo (ogledalo), 2 = pravo (strelica gore; 09.12.2026)
  function dirCls(f) { return f == 2 ? ' ipz-u' : (f ? ' ipz-l' : ''); }
  function premSignHtml(style, icon, label, sub, action, o) {
    if (PNEW[style]) return premSign2(style, icon, label, sub, action, o);
    if (style === 'p-dot') return '<div class="ipz-dot"></div>';
    if (style === 'p-pill') {
      var em = sub != null && sub !== '' ? sub : ({ scene: 'Dalje', info: 'Info', url: 'Link' }[action || 'scene'] || '');
      var ar = action === 'url' ? 'M7 17L17 7M9 7h8v8' : (action === 'info' || action === 'none' ? '' : 'M5 12h14M13 6l6 6-6 6');
      return '<div class="ipz-pill' + dirCls(o && o.flip) + '"><span class="ci">' + premIcon(icon, 'var(--ci)', 1.8) + '</span><span class="tx">' +
        (em ? '<em>' + escT(em) + '</em>' : '') + '<b>' + escT(label || 'Dalje') + '</b></span>' +
        (ar ? '<svg class="ar" viewBox="0 0 24 24" aria-hidden="true"><path d="' + ar + '" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>' : '') + '</div>';
    }
    if (style === 'p-plq') return '<div class="ipz-plq">' + premIcon(icon, 'var(--c)') + '<b>' + escT(label || 'Naziv') + '</b>' + (sub ? '<small>' + escT(sub) + '</small>' : '') + '</div>';
    return '<div class="ipz-med">' + premIcon(icon) + '</div>';
  }
  // za sličice u editoru (van panorame): kompletan znak sa paletom
  function premTile(kind, name, color, opt) {
    opt = opt || {};
    var st = palStyle(premPal(color));
    if (kind === 'floor') return '<span class="ipz-tile f" style="' + st + '">' + premFloorSvg(name) + '</span>';
    return '<span class="ipz-tile s ps-' + name + '" style="' + st + '">' + premSignHtml(name, opt.icon || 'r-restoran', opt.label, opt.sub, opt.action, { flip: opt.flip, num: opt.num }) + '</span>';
  }
  var PREM_CSS = [
    '@font-face{font-family:"IgniSerif";src:url("' + SCRIPT_BASE + 'igni-serif.woff?v=2") format("woff");font-weight:500 700;font-style:normal;font-display:swap}',
    '@font-face{font-family:"IgniSans";src:url("' + SCRIPT_BASE + 'igni-sans.woff") format("woff");font-weight:500 800;font-style:normal;font-display:swap}',
    '.ipm{width:100%;height:100%;display:block;overflow:visible}',
    '.ipm .bre{animation:ipmBreath 3.6s ease-in-out infinite;transform-box:fill-box;transform-origin:center}',
    '.ipm .rip{animation:ipmRipple 3.2s cubic-bezier(.2,.7,.3,1) infinite;transform-box:fill-box;transform-origin:center}',
    '.ipm .rip.d2{animation-delay:-1.6s}',
    '.ipm .seq{animation:ipmSeq 1.8s ease-in-out infinite}',
    '.ipm .spin{animation:ipmSpin 3.4s linear infinite;transform-box:view-box;transform-origin:50px 50px}',
    '.ipm .sweep{animation:ipmSweep 2.6s cubic-bezier(.45,0,.2,1) infinite}',
    '.ipm .glow{animation:ipmGlow 2.8s ease-in-out infinite}',
    '@keyframes ipmBreath{0%,100%{opacity:.55;transform:scale(.94)}50%{opacity:1;transform:scale(1.04)}}',
    '@keyframes ipmRipple{0%{opacity:.85;transform:scale(.72)}100%{opacity:0;transform:scale(1.38)}}',
    '@keyframes ipmSeq{0%,100%{opacity:.18}35%{opacity:1}70%{opacity:.18}}',
    '@keyframes ipmSpin{to{transform:rotate(360deg)}}',
    '@keyframes ipmSweep{0%{transform:translateY(70px)}60%,100%{transform:translateY(-70px)}}',
    '@keyframes ipmGlow{0%,100%{opacity:.45}50%{opacity:1}}',
    /* natpisi */
    '.ipz-med,.ipz-pill,.ipz-plq,.ipz-dot{font-family:"IgniSans",system-ui,-apple-system,"Segoe UI",sans-serif;box-sizing:border-box}',
    '.ipz-med{position:relative;width:64px;height:64px;border-radius:50%;display:grid;place-items:center;background:var(--glass);backdrop-filter:blur(10px) saturate(1.2);-webkit-backdrop-filter:blur(10px) saturate(1.2);box-shadow:0 10px 28px rgba(0,0,0,.45),inset 0 1px 0 rgba(255,255,255,.18)}',
    '.ipz-med::before,.ipz-pill::before{content:"";position:absolute;inset:0;border-radius:inherit;padding:1.6px;background:var(--rim);-webkit-mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);-webkit-mask-composite:xor;mask-composite:exclude;pointer-events:none}',
    '.ipz-pill::before{padding:1.4px}',
    '.ipz-med::after{content:"";position:absolute;inset:-1px;border-radius:50%;border:1.5px solid var(--c);opacity:0;animation:ipzRing 3s cubic-bezier(.2,.7,.3,1) infinite;pointer-events:none}',
    '.ipz-med svg{width:30px;height:30px;display:block}',
    '@keyframes ipzRing{0%{opacity:.7;transform:scale(1)}100%{opacity:0;transform:scale(1.55)}}',
    '.ipz-pill{position:relative;display:inline-flex;align-items:center;gap:10px;padding:6px 16px 6px 6px;border-radius:999px;background:var(--glass);backdrop-filter:blur(12px) saturate(1.2);-webkit-backdrop-filter:blur(12px) saturate(1.2);color:var(--txt);box-shadow:0 10px 30px rgba(0,0,0,.45),inset 0 1px 0 rgba(255,255,255,.16);white-space:nowrap}',
    '.ipz-pill .ci{width:36px;height:36px;border-radius:50%;display:grid;place-items:center;background:var(--c);flex:none}',
    '.ipz-pill .ci svg{width:20px;height:20px;display:block}',
    '.ipz-pill .tx{display:block;text-align:left}',
    '.ipz-pill b{display:block;font-family:"IgniSerif","Cormorant Garamond",Georgia,"Times New Roman",serif;font-size:21px;font-weight:600;letter-spacing:.01em;line-height:1.15}',
    '.ipz-pill em{font-style:normal;font-size:10.5px;letter-spacing:.18em;text-transform:uppercase;color:var(--c);display:block;font-weight:700;margin-bottom:-2px;line-height:1.3}',
    '.ipz-pill .ar{width:18px;height:18px;margin-left:2px;animation:ipzNudge 2.2s ease-in-out infinite;flex:none}',
    '@keyframes ipzNudge{0%,100%{transform:translateX(0)}50%{transform:translateX(4px)}}',
    '.ipz-plq{position:relative;width:190px;padding:16px 16px 14px;border-radius:6px;background:var(--plq);color:var(--txt);text-align:center;box-shadow:0 16px 36px rgba(0,0,0,.5)}',
    '.ipz-plq::before{content:"";position:absolute;inset:5px;border:1px solid var(--c);border-radius:3px;opacity:.75;pointer-events:none}',
    '.ipz-plq svg{width:26px;height:26px;display:block;margin:0 auto}',
    '.ipz-plq b{display:block;font-family:"IgniSerif","Cormorant Garamond",Georgia,"Times New Roman",serif;font-size:24px;font-weight:600;line-height:1.1;margin-top:6px;overflow-wrap:anywhere}',
    '.ipz-plq small{display:block;font-size:10.5px;letter-spacing:.2em;text-transform:uppercase;color:var(--c);margin-top:4px;font-weight:700}',
    '.ipz-dot{position:relative;width:22px;height:22px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#fff,var(--c) 55%,var(--c));background:radial-gradient(circle at 35% 30%,#fff,var(--c) 55%,color-mix(in srgb,var(--c) 70%,#000));box-shadow:0 0 0 4px rgba(255,255,255,.16),0 0 22px var(--c)}',
    '.ipz-dot::before,.ipz-dot::after{content:"";position:absolute;inset:-4px;border-radius:50%;border:1.5px solid var(--c);animation:ipzRing 2.8s cubic-bezier(.2,.7,.3,1) infinite;pointer-events:none}',
    '.ipz-dot::after{animation-delay:-1.4s}',
    '.ipz-s{position:relative;display:inline-block;color:var(--txt);font-family:"IgniSans",system-ui,-apple-system,"Segoe UI",sans-serif;font-size:16px;line-height:1.15;text-align:left;isolation:isolate;box-sizing:border-box;white-space:nowrap}',
    '.ipz-s *{box-sizing:border-box}',
    '.ipz-s .nf{display:inline-block}',
    '.ipz-l{transform:scaleX(-1)}',
    /* pravo (09.12.2026): raspored kao „desno“, a strelica se okrene gore i lagano „diše“ gore-dolje */
    '.ipz-u .ar svg{transform:rotate(-90deg)}',
    '.ipz-u .ar.bk svg{transform:rotate(90deg)}',
    '.ipz-s.ipz-u .ar,.ipz-s.ipz-u .ar.bk{animation-name:ipzNudgeU}',
    '@keyframes ipzNudgeU{0%,100%{transform:translateY(0)}50%{transform:translateY(-4px)}}',
    '.ipz-pill.ipz-u svg.ar{transform:rotate(-90deg);animation-name:ipzNudgeUP}',
    '@keyframes ipzNudgeUP{0%,100%{transform:rotate(-90deg) translateX(0)}50%{transform:rotate(-90deg) translateX(4px)}}',
    '.ipz-stamp.ipz-u{flex-direction:column-reverse;gap:8px}',
    '.ipz-stamp.ipz-u .pt{transform:rotate(-90deg);animation-name:ipzNudgeUP}',
    '.ipz-post.ipz-u .pl{clip-path:polygon(8px 0,calc(100% - 8px) 0,100% 8px,100% calc(100% - 8px),calc(100% - 8px) 100%,8px 100%,0 calc(100% - 8px),0 8px)}',
    '.ipz-post.ipz-u .in{padding:0 20px 0 12px;clip-path:polygon(7.4px 0,calc(100% - 7.4px) 0,100% 7.4px,100% calc(100% - 7.4px),calc(100% - 7.4px) 100%,7.4px 100%,0 calc(100% - 7.4px),0 7.4px)}',
    '.ipz-text.ipz-u .rl{justify-content:center}.ipz-text.ipz-u .rl i{display:none}',
    '.ipz-l .nf{transform:scaleX(-1)}',
    '.ipz-s svg{display:block;overflow:visible}',
    '.ipz-s em{display:block;font:700 10.5px/1.3 "IgniSans",system-ui,-apple-system,"Segoe UI",sans-serif;letter-spacing:.18em;text-transform:uppercase;font-style:normal;color:var(--icn)}',
    '.ipz-s b{display:block;font:600 21px/1.12 "IgniSerif","Cormorant Garamond",Georgia,"Times New Roman",serif;letter-spacing:.01em}',
    '.ipz-s .ar{display:inline-block;flex:none;animation:ipzNudge 2.2s ease-in-out infinite}',
    '.ipz-s.rimx::before,.ipz-s .rimx::before{content:"";position:absolute;inset:0;border-radius:inherit;padding:1.6px;background:var(--rim);-webkit-mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);-webkit-mask-composite:xor;mask-composite:exclude;pointer-events:none}',
    '.ipz-s.gl,.ipz-s .gl{background:var(--glass);backdrop-filter:blur(12px) saturate(1.2);-webkit-backdrop-filter:blur(12px) saturate(1.2)}',
    '.ipz-post .sh{position:absolute;inset:8px 0 -6px 6px;background:rgba(0,0,0,.45);filter:blur(9px);z-index:-1;border-radius:6px}',
    '.ipz-post .pl{padding:1.6px;background:var(--rim);clip-path:polygon(0 0,calc(100% - 26px) 0,100% 50%,calc(100% - 26px) 100%,0 100%)}',
    '.ipz-post .in{display:flex;align-items:center;gap:12px;height:60px;padding:0 34px 0 12px;background:var(--plq);clip-path:polygon(0 0,calc(100% - 25.4px) 0,100% 50%,calc(100% - 25.4px) 100%,0 100%)}',
    '.ipz-post .ci{width:36px;height:36px;border-radius:50%;display:grid;place-items:center;background:var(--c)}',
    '.ipz-arch .in{position:relative;width:138px;box-shadow:0 14px 30px rgba(0,0,0,.45);border-radius:70px 70px 12px 12px;padding:22px 12px 14px;display:flex;flex-direction:column;align-items:center;gap:9px;text-align:center;white-space:normal}',
    '.ipz-arch .in::after{content:"";position:absolute;inset:6px;border:1px solid var(--c);opacity:.45;border-radius:62px 62px 6px 6px;pointer-events:none}',
    '.ipz-arch .ico{width:46px;height:46px;border-radius:50%;border:1px solid var(--c);display:grid;place-items:center}',
    '.ipz-arch .tx{display:block;overflow-wrap:anywhere}',
    '.ipz-arch .rw,.ipz-deco .rw{display:flex;align-items:center;gap:8px}',
    '.ipz-arch .rw i{width:20px;height:1px;background:var(--c);opacity:.7}',
    '.ipz-label{width:206px;height:128px;filter:drop-shadow(0 12px 18px rgba(0,0,0,.45))}',
    '.ipz-label .frm{z-index:-1}',
    '.ipz-label .in{height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:14px 22px 20px;text-align:center;color:#2a1c12;white-space:normal}',
    '.ipz-label .tx{display:block}',
    '.ipz-label em{color:var(--acc);letter-spacing:.26em}',
    '.ipz-label b{font-style:italic;font-size:27px;margin-top:2px;overflow-wrap:anywhere}',
    '.ipz-label .orn{margin:6px auto 0}',
    '.ipz-label .ar{position:absolute;right:15px;bottom:13px;color:var(--acc)}',
    '.ipz-neon .bp{display:flex;align-items:center;gap:16px;padding:12px 20px 12px 22px;border-radius:18px;background:rgba(8,8,10,.55);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);box-shadow:inset 0 0 0 1.5px color-mix(in srgb,var(--glow) 75%,transparent),inset 0 0 14px color-mix(in srgb,var(--glow) 35%,transparent),0 0 22px color-mix(in srgb,var(--glow) 40%,transparent)}',
    '.ipz-neon .tx{animation:ipzFl 7s linear infinite}',
    '.ipz-neon em,.ipz-neon b{color:color-mix(in srgb,var(--glow) 30%,#fff);text-shadow:0 0 2px rgba(255,255,255,.6),0 0 8px var(--glow),0 0 18px var(--glow),0 0 32px var(--glow)}',
    '.ipz-neon em{letter-spacing:.32em;font-weight:600}',
    '.ipz-neon b{font-style:italic;font-size:33px;font-weight:600}',
    '.ipz-neon .ar{color:color-mix(in srgb,var(--glow) 30%,#fff);filter:drop-shadow(0 0 3px var(--glow)) drop-shadow(0 0 9px var(--glow))}',
    '@keyframes ipzFl{0%,90%,100%{opacity:1}91%{opacity:.72}92.5%{opacity:1}94%{opacity:.8}95%{opacity:1}}',
    '.ipz-flag{padding:10px 12px 0 10px}',
    '.ipz-flag .mt{position:absolute;left:0;top:0;width:9px;height:32px;border-radius:3px;background:var(--rim);box-shadow:0 4px 8px rgba(0,0,0,.4)}',
    '.ipz-flag .rod{position:absolute;left:8px;right:4px;top:12px;height:4px;border-radius:2px;background:var(--rim)}',
    '.ipz-flag .rod::after{content:"";position:absolute;right:-4px;top:-3.5px;width:11px;height:11px;border-radius:50%;background:var(--rim)}',
    '.ipz-flag .chn{position:absolute;top:16px;width:1.5px;height:18px;background:var(--c)}',
    '.ipz-flag .pi{position:relative;margin-top:24px;display:flex;align-items:center;gap:11px;padding:10px 18px 10px 12px;border-radius:10px;box-shadow:0 14px 28px rgba(0,0,0,.45)}',
    '.ipz-flag .ico{width:38px;height:38px;border-radius:8px;display:grid;place-items:center;border:1px solid var(--c)}',
    '.ipz-chalk .hk{margin:0 auto -2px}',
    '.ipz-chalk .fr{padding:8px;border-radius:6px;background:linear-gradient(135deg,#7a5534,#4a3020 40%,#6b4a2e 70%,#3b2716);box-shadow:0 14px 30px rgba(0,0,0,.5),inset 0 0 0 1px rgba(255,255,255,.12)}',
    '.ipz-chalk .bd{min-width:178px;padding:14px 20px 12px;border-radius:2px;text-align:center;background:radial-gradient(60% 50% at 40% 40%,rgba(255,255,255,.08),transparent 70%),radial-gradient(40% 30% at 75% 75%,rgba(255,255,255,.05),transparent),#1c2320;box-shadow:inset 0 0 18px rgba(0,0,0,.6)}',
    '.ipz-chalk .tx{display:block}',
    '.ipz-chalk em{color:var(--lt);letter-spacing:.24em;opacity:.9}',
    '.ipz-chalk b{font-style:italic;font-size:31px;color:rgba(255,255,255,.9);text-shadow:0 0 1px rgba(255,255,255,.5);margin-top:2px}',
    '.ipz-chalk .ul{margin:2px auto 4px;color:var(--lt)}',
    '.ipz-chalk .ar{color:rgba(255,255,255,.85)}',
    '.ipz-line{display:flex;align-items:flex-start;padding:16px 0 0 6px}',
    '.ipz-line .dt{position:relative;flex:none;width:16px;height:16px;margin-top:30px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#fff,var(--c) 60%);box-shadow:0 0 0 4px rgba(255,255,255,.16),0 0 16px var(--c)}',
    '.ipz-line .dt::after{content:"";position:absolute;inset:-5px;border-radius:50%;border:1.5px solid var(--c);animation:ipzRg 2.8s cubic-bezier(.2,.7,.3,1) infinite;animation-delay:-1.2s}',
    '@keyframes ipzRg{0%{opacity:.8;transform:scale(1)}100%{opacity:0;transform:scale(2)}}',
    '.ipz-line .ln{flex:none;margin-top:-2px;color:var(--c)}',
    '.ipz-s .ar.bk{animation-name:ipzNudgeL}',
    '.ipz-line .ar.bk,.ipz-flag .ar.bk{color:var(--icn)}',
    '@keyframes ipzNudgeL{0%,100%{transform:translateX(0)}50%{transform:translateX(-4px)}}',
    '.ipz-line .bx{position:relative;display:flex;align-items:center;gap:12px;margin-top:-14px;padding:9px 16px 9px 14px;border-left:2px solid var(--c);border-radius:0 10px 10px 0;box-shadow:0 12px 26px rgba(0,0,0,.4)}',
    '.ipz-ribbon{display:inline-flex;flex-direction:column;align-items:center;padding:0 22px}',
    '.ipz-ribbon .md{position:relative;z-index:1;width:84px;height:84px;border-radius:50%;display:grid;place-items:center;box-shadow:0 12px 26px rgba(0,0,0,.45)}',
    '.ipz-ribbon .md::after{content:"";position:absolute;inset:6px;border-radius:50%;border:1px dashed var(--c);opacity:.6}',
    '.ipz-ribbon .rbw{position:relative;z-index:2;margin-top:-18px;filter:drop-shadow(0 8px 10px rgba(0,0,0,.4))}',
    '.ipz-ribbon .rbw::before,.ipz-ribbon .rbw::after{content:"";position:absolute;top:9px;width:34px;height:32px;background:color-mix(in srgb,var(--c) 55%,#000);z-index:-1}',
    '.ipz-ribbon .rbw::before{left:-20px;clip-path:polygon(0 0,100% 0,100% 100%,0 100%,12px 50%)}',
    '.ipz-ribbon .rbw::after{right:-20px;clip-path:polygon(0 0,100% 0,calc(100% - 12px) 50%,100% 100%,0 100%)}',
    '.ipz-ribbon .rb{display:flex;align-items:center;gap:10px;padding:7px 18px;color:var(--ci);background:linear-gradient(180deg,color-mix(in srgb,var(--c) 70%,#fff),var(--c) 45%,color-mix(in srgb,var(--c) 80%,#000))}',
    '.ipz-ribbon .rb b{font-size:19px}',
    '.ipz-ribbon em{margin-top:10px;text-shadow:0 1px 6px rgba(0,0,0,.7)}',
    '.ipz-num .in{position:relative;display:flex;align-items:center;gap:14px;padding:8px 18px 8px 16px;border-radius:12px;box-shadow:0 14px 30px rgba(0,0,0,.45)}',
    '.ipz-num .num{font:600 52px/1 "IgniSerif","Cormorant Garamond",Georgia,"Times New Roman",serif;font-variant-numeric:lining-nums;background:var(--rim);-webkit-background-clip:text;background-clip:text;color:transparent;letter-spacing:-.01em}',
    '.ipz-num .dv{width:1px;height:46px;background:var(--c);opacity:.6}',
    '.ipz-stamp{display:inline-flex;align-items:center;gap:5px}',
    '.ipz-stamp .disc{width:134px;height:134px;border-radius:50%;box-shadow:0 14px 30px rgba(0,0,0,.45)}',
    '.ipz-stamp .pt{width:14px;height:24px;background:var(--rim);clip-path:polygon(0 0,100% 50%,0 100%);animation:ipzNudge 2.2s ease-in-out infinite}',
    '.ipz-totem .in{position:relative;width:104px;display:flex;flex-direction:column;align-items:center;gap:10px;padding:18px 10px 14px;border-radius:12px;text-align:center;box-shadow:0 14px 30px rgba(0,0,0,.45);white-space:normal}',
    '.ipz-totem .in::after{content:"";position:absolute;inset:5px;border:1px solid var(--c);opacity:.35;border-radius:7px;pointer-events:none}',
    '.ipz-totem .ico{width:42px;height:42px;border-radius:50%;border:1px solid var(--c);display:grid;place-items:center}',
    '.ipz-totem .tx{display:block;overflow-wrap:anywhere}',
    '.ipz-totem b{font-size:19px}',
    '.ipz-totem em{margin-top:4px;font-size:9.5px}',
    '.ipz-totem .ac{width:34px;height:34px;border-radius:50%;display:grid;place-items:center;background:var(--c);color:var(--ci)}',
    '.ipz-card{display:flex;align-items:stretch;min-width:238px;border-radius:12px;overflow:hidden;background:#faf7f1;color:#1f1a14;box-shadow:0 14px 32px rgba(0,0,0,.45)}',
    '.ipz-card .tl{flex:none;width:60px;display:grid;place-items:center;background:var(--c);border-right:1px solid rgba(0,0,0,.08)}',
    '.ipz-card .tx{flex:1;padding:12px 10px 12px 14px;align-self:center}',
    '.ipz-card em{color:var(--acc)}',
    '.ipz-card b{font-size:22px}',
    '.ipz-card .cv{flex:none;align-self:center;width:34px;height:34px;margin-right:12px;border-radius:50%;display:grid;place-items:center;border:1px solid rgba(0,0,0,.14);color:var(--acc)}',
    '.ipz-card .cv0{width:6px}',
    '.ipz-dist{display:inline-flex;align-items:center;gap:10px;padding:6px;border-radius:999px;box-shadow:0 10px 30px rgba(0,0,0,.45)}',
    '.ipz-dist .ci{width:38px;height:38px;border-radius:50%;display:grid;place-items:center;background:var(--c)}',
    '.ipz-dist .tx{padding-right:4px}',
    '.ipz-dist .ds{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;min-width:50px;height:44px;padding:0 6px;border-radius:999px;background:color-mix(in srgb,var(--c) 20%,transparent);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--c) 55%,transparent);color:var(--icn)}',
    '.ipz-dist .m{font:700 11px/1 "IgniSans",system-ui,-apple-system,"Segoe UI",sans-serif;letter-spacing:.06em;white-space:nowrap}',
    '.ipz-oval .ov{position:relative;width:212px;height:108px;border-radius:50%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:5px;text-align:center;box-shadow:0 14px 30px rgba(0,0,0,.45)}',
    '.ipz-oval .ov.rimx::before{padding:2.2px}',
    '.ipz-oval .ov::after{content:"";position:absolute;inset:7px;border-radius:50%;border:1px solid var(--c);opacity:.55;pointer-events:none}',
    '.ipz-oval .tx{display:block}',
    '.ipz-oval b{font-size:24px}',
    '.ipz-oval .dm{position:absolute;top:50%;width:8px;height:8px;margin-top:-4px;background:var(--rim);transform:rotate(45deg)}',
    '.ipz-oval .dm.a{left:-4px}.ipz-oval .dm.b{right:-4px}',
    '.ipz-oval .ar{color:var(--icn)}',
    '.ipz-text{padding:14px 26px 12px}',
    '.ipz-text::before{content:"";position:absolute;inset:-8px -14px;background:radial-gradient(closest-side,var(--glass),var(--glass) 45%,transparent);z-index:-1}',
    '.ipz-text .tx{display:block}',
    '.ipz-text em{color:var(--icn);letter-spacing:.3em}',
    '.ipz-text b{font-size:36px;font-weight:500;margin-top:2px;text-shadow:0 2px 14px rgba(0,0,0,.35)}',
    '.ipz-text .rl{display:flex;align-items:center;margin-top:6px;color:var(--c)}',
    '.ipz-text .rl i{flex:1;height:1.5px;background:linear-gradient(90deg,transparent,var(--c));margin-right:-4px}',
    '.ipz-deco{width:226px;height:116px;border-radius:3px;background:var(--plq);color:var(--txt);box-shadow:0 16px 36px rgba(0,0,0,.5)}',
    '.ipz-deco .dc{color:var(--c)}',
    '.ipz-deco .in{position:relative;height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;text-align:center;padding:0 24px;white-space:normal}',
    '.ipz-deco .tx{display:block}',
    '.ipz-deco b{font-size:20px;text-transform:uppercase;letter-spacing:.14em}',
    '.ipz-deco em{margin-top:3px}',
    '.ipz-deco .rw{color:var(--c)}',
    '.ipz-deco .rw i{width:30px;height:1px;background:currentColor;opacity:.7}',
    '.ipz-pill.ipz-l .ci,.ipz-pill.ipz-l .tx{transform:scaleX(-1)}',
    '.ipv .prem .ipz-s .ar svg,.ipv .prem .ipz-s svg.frm,.ipv .prem .ipz-s svg.dc{width:100%;height:100%}',
    '.ipv .pst .ipv-ico-l{display:none!important}',
    '.ipv .prem.mnt .ipz-s.gl,.ipv .prem.mnt .ipz-s .gl{backdrop-filter:none;-webkit-backdrop-filter:none;background:color-mix(in srgb,var(--glass) 72%,#000 28%)}',
    '.ipv .prem.mnt .ipz-neon .bp{backdrop-filter:none;-webkit-backdrop-filter:none;background:rgba(8,8,10,.7)}',
    '.a-still .ipz-s *,.a-still .ipz-s *::after{animation:none!important}',
    '.a-still .ipz-line .dt::after{opacity:0}',
    /* sličice u editoru */
    '.ipz-tile.fit{position:absolute;left:50%;top:50%;width:auto;height:auto;transform:translate(-50%,-50%) scale(var(--k,.5))}',
    '.ipz-tile{display:grid;place-items:center;width:100%;height:100%}',
    '.ipz-tile.f .ipm{width:86%;height:86%}',
    /* u panorami */
    '.ipv .prem.k-icon .ipv-ico-m{width:auto;height:auto}',
    '.ipv .prem.k-icon .ipv-ico-b{width:max-content;height:auto;display:block;border-radius:0;background:none;border:0;box-shadow:none}',
    '.ipv .prem.k-icon.ps-p-dot .ipv-ico-b{padding:7px}',
    '.ipv .prem .ipz-med svg{width:30px;height:30px}.ipv .prem .ipz-pill .ci svg{width:20px;height:20px}',
    '.ipv .prem .ipz-pill svg.ar{width:18px;height:18px}.ipv .prem .ipz-plq svg{width:26px;height:26px}',
    '.ipv .prem.k-floor .ipv-ico-b{filter:drop-shadow(0 2px 2px rgba(0,0,0,.22))}',
    '.ipv .prem.mnt .ipz-med,.ipv .prem.mnt .ipz-pill{backdrop-filter:none;-webkit-backdrop-filter:none;background:var(--glass);background:color-mix(in srgb,var(--glass) 72%,#000 28%)}',
    '.ipv .prem.k-icon:hover .ipv-ico-b{scale:1.05}',
    '.ipv .prem.k-floor:hover .ipv-ico-b{scale:1.08;filter:brightness(1.18) drop-shadow(0 0 6px var(--c))}',
    '.ipv .prem.k-icon:hover .ipz-med,.ipv .prem.k-icon:hover .ipz-pill{box-shadow:0 12px 34px rgba(0,0,0,.5),0 0 0 4px rgba(255,255,255,.08),0 0 24px var(--c)}',
    '.ipv .prem .ipv-ico-l{padding:5px 11px;font:700 10.5px/1.25 "IgniSans",system-ui,sans-serif;letter-spacing:.16em;text-transform:uppercase;color:var(--txt);background:rgba(10,8,6,.62);box-shadow:0 6px 18px rgba(0,0,0,.35);border:1px solid rgba(255,255,255,.1)}',
    '.ipv .prem.c-graphite .ipv-ico-l,.ipv .prem.c-dark .ipv-ico-l{background:rgba(250,248,244,.85);border-color:rgba(0,0,0,.08)}',
    '.ipv .ps-p-pill .ipv-ico-l,.ipv .ps-p-plq .ipv-ico-l{display:none!important}',
    '.ipv.edit .prem.k-icon.sel .ipv-ico-b{outline:0;filter:drop-shadow(0 0 2px #ffb36b) drop-shadow(0 0 6px #ffb36b)}',
    '.ipv.edit .prem.k-icon.broken .ipv-ico-b{outline:0;filter:drop-shadow(0 0 2px #ff5f5f) drop-shadow(0 0 5px #ff5f5f)}',
    /* animacija isključena */
    '.a-still .ipm *,.a-still .ipz-pill .ar,.a-still .ipz-med::after,.a-still .ipz-dot::before,.a-still .ipz-dot::after{animation:none!important}',
    '.a-still .ipz-med::after{opacity:0}',
    /* premium info kartica */
    '.ipv .ipv-card.prem{background:var(--plq);color:var(--txt);border:0;border-radius:10px;padding:22px 22px 18px;box-shadow:0 22px 60px rgba(0,0,0,.55)}',
    '.ipv .ipv-card.prem::before{content:"";position:absolute;inset:6px;border:1px solid var(--c);border-radius:6px;opacity:.6;pointer-events:none}',
    '.ipv .ipv-card.prem h4{font:600 27px/1.1 "IgniSerif","Cormorant Garamond",Georgia,serif;letter-spacing:.005em;margin:0 34px 8px 0}',
    '.ipv .ipv-card.prem h4::after{content:"";display:block;width:38px;height:1.5px;background:var(--c);margin-top:10px}',
    '.ipv .ipv-card.prem p{font:500 14.5px/1.6 "IgniSans",system-ui,sans-serif;color:var(--txt);opacity:.82}',
    '.ipv .ipv-card.prem a{background:var(--c);color:var(--ci);border-radius:999px;font:700 12px/1 "IgniSans",system-ui,sans-serif;letter-spacing:.12em;text-transform:uppercase;padding:11px 16px}',
    '.ipv .ipv-card.prem button{color:var(--txt);background:rgba(127,127,127,.16)}',
    '@media (prefers-reduced-motion:reduce){.ipm *,.ipz-pill .ar,.ipz-med::after,.ipz-dot::before,.ipz-dot::after,.ipz-s *,.ipz-s *::after{animation-duration:8s!important}}'
  ].join('\n');
  // fontovi stižu malo kasnije — tada se natpisi izmjere ponovo
  var FONT_V = 0, LIVE = [];
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { FONT_V++; LIVE.forEach(function (f) { f(); }); });
  function setBrand(hex) {
    BRAND = /^#[0-9a-f]{6}$/i.test(hex || '') ? hex.toLowerCase() : null;
    COLORS.brand = BRAND || '#d6b26e';
    LIVE.forEach(function (f) { f(); });
  }

  // ───────── stil (ubaci se jednom) ─────────
  var CSS = [
    '.ipv{overflow:hidden;background:#0b0d10;touch-action:none;user-select:none;-webkit-user-select:none;cursor:grab}',
    '.ipv.drag{cursor:grabbing}.ipv.draw{cursor:crosshair}',
    '.ipv canvas{position:absolute;inset:0;width:100%;height:100%;display:block}',
    '.ipv svg.ipv-svg{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;overflow:visible}',
    '.ipv .ipv-snap{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;opacity:0;transition:opacity .45s ease}',
    '.ipv .ipv-labels{position:absolute;inset:0;pointer-events:none}',
    /* vrata: nevidljiva dok miš ne pređe preko njih — tada blijedi kvadrat */
    '.ipv .hs{fill:rgba(255,255,255,0);stroke:rgba(255,255,255,0);stroke-width:2;stroke-linejoin:round;pointer-events:all;cursor:pointer;transition:fill .15s,stroke .15s}',
    '.ipv .hs:hover,.ipv .hs.hover{fill:var(--ipv-hover-fill,rgba(255,255,255,.22));stroke:var(--ipv-hover-stroke,rgba(255,255,255,.9))}',
    '@media (hover:none){.ipv .hs{fill:rgba(255,255,255,.10);stroke:rgba(255,255,255,.45)}}',
    /* editor: vrata se uvijek vide isprekidano */
    '.ipv.edit .hs{stroke:rgba(255,160,90,.75);stroke-dasharray:6 5;fill:rgba(255,122,46,.06)}',
    '.ipv.edit .hs.sel{stroke:#ffb36b;stroke-dasharray:none;fill:rgba(255,122,46,.20);stroke-width:2.5}',
    '.ipv.edit .hs.broken{stroke:#ff5f5f}',
    /* vrata sa izgledom: boja (--hc), popuna prije (--ho) i na hover (--hh), ivica (--e0/--e1), animacija */
    '.ipv .hs.dsty{fill:var(--hc);fill-opacity:var(--ho);stroke:var(--hc);stroke-opacity:var(--e0);transition:fill-opacity .18s,stroke-opacity .18s}',
    '.ipv .hs.dsty:hover,.ipv .hs.dsty.hover{fill:var(--hc);fill-opacity:var(--hh);stroke:var(--hc);stroke-opacity:var(--e1)}',
    '@media (hover:none){.ipv .hs.dsty{fill-opacity:max(var(--ho),calc(var(--hh) * .55));stroke-opacity:max(var(--e0),calc(var(--e1) * .5))}}',
    '.ipv .hs.dsty.a-pulse{animation:ipvdpulse 1.8s ease-in-out infinite}',
    '.ipv .hs.dsty.a-glow{animation:ipvdglow 1.8s ease-in-out infinite}',
    '.ipv .hs.dsty.a-blink{animation:ipvdblink 1.4s ease-in-out infinite}',
    '.ipv .hs.dsty.a-dash{stroke-opacity:max(var(--e0),.85);stroke-dasharray:12 9;stroke-width:2.5;animation:ipvddash 1s linear infinite}',
    '.ipv .hs.dsty:hover,.ipv .hs.dsty.hover{animation-play-state:paused}',
    '@keyframes ipvdpulse{0%,100%{fill-opacity:var(--ho)}50%{fill-opacity:max(var(--hh),calc(var(--ho) + .18))}}',
    '@keyframes ipvdglow{0%,100%{filter:drop-shadow(0 0 0 var(--hc))}50%{filter:drop-shadow(0 0 8px var(--hc)) drop-shadow(0 0 3px var(--hc))}}',
    '@keyframes ipvdblink{0%,100%{opacity:1}50%{opacity:.25}}',
    '@keyframes ipvddash{to{stroke-dashoffset:-21}}',
    /* u editoru: vrata se i dalje vide (narandžasta isprekidana ivica), izabrana pokazuju pravi izgled */
    '.ipv.edit .hs.dsty{stroke:rgba(255,160,90,.75);stroke-opacity:1;stroke-dasharray:6 5;stroke-width:2;fill-opacity:max(var(--ho),.06)}',
    '.ipv.edit .hs.dsty.sel{stroke:#ffb36b;stroke-dasharray:none;stroke-width:2.5;fill-opacity:var(--ho)}',
    '.ipv.edit .hs.dsty.sel.hover{fill-opacity:var(--hh)}',
    '.ipv.edit .hs.dsty.broken{stroke:#ff5f5f}',
    '.ipv .ipv-draft{fill:rgba(255,122,46,.18);stroke:#ffb36b;stroke-width:2;stroke-dasharray:6 4;pointer-events:none}',
    '.ipv .ipv-draft.open{fill:none}',
    '.ipv .ipv-v{fill:#fff;stroke:#ff7a2e;stroke-width:2.5;pointer-events:all;cursor:move}',
    '.ipv .ipv-v.first{fill:#ff7a2e;stroke:#fff}',
    '.ipv .ipv-v:hover{r:8}',
    '.ipv .ipv-grid{fill:none;stroke:rgba(0,255,200,.55);stroke-width:1;pointer-events:none}',
    '.ipv .ipv-grid.h{stroke:rgba(0,255,200,.95);stroke-width:1.6}',
    /* natpis iznad vrata */
    '.ipv .ipv-lab{position:absolute;left:0;top:0;transform:translate(-50%,-100%);pointer-events:auto;cursor:pointer;white-space:nowrap;',
    '  padding:6px 12px 6px 10px;border-radius:999px;background:rgba(12,14,17,.72);color:#fff;font:600 14px/1.2 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;',
    '  letter-spacing:.2px;box-shadow:0 4px 16px rgba(0,0,0,.35);backdrop-filter:blur(4px);-webkit-backdrop-filter:blur(4px);border:1px solid rgba(255,255,255,.18);transition:background .15s,border-color .15s}',
    '.ipv .ipv-lab::before{content:"";display:inline-block;width:7px;height:7px;margin-right:8px;border-radius:50%;background:var(--ipv-accent,#ff7a2e);vertical-align:1px;box-shadow:0 0 0 3px rgba(255,122,46,.25)}',
    '.ipv .ipv-lab:hover,.ipv .ipv-lab.hover{background:rgba(12,14,17,.9);border-color:rgba(255,255,255,.55)}',
    '.ipv.edit .ipv-lab.sel{border-color:#ffb36b}',
    '.ipv .ipv-load{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;pointer-events:none;color:#cfd3d8;font:500 14px system-ui,sans-serif;gap:10px;opacity:0;transition:opacity .2s}',
    '.ipv .ipv-load.on{opacity:1}',
    '.ipv .ipv-load i{width:18px;height:18px;border-radius:50%;border:2px solid rgba(255,255,255,.2);border-top-color:#ff7a2e;animation:ipvspin .8s linear infinite}',
    '@keyframes ipvspin{to{transform:rotate(360deg)}}',
    '.ipv .ipv-err{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:#ffb3b3;font:500 14px system-ui,sans-serif;padding:20px;text-align:center}',
    /* oznake: kontejner (hover) → ravan (pozicija / perspektiva) → znak (animacije) */
    '.ipv .ipv-ico{position:absolute;left:0;top:0;width:0;height:0}',
    '.ipv .ipv-ico-m{position:absolute;left:0;top:0;transform-origin:0 0;pointer-events:auto;cursor:pointer;will-change:transform}',
    '.ipv .ipv-ico-b{position:relative;width:100%;height:100%;border-radius:50%;display:grid;place-items:center;box-sizing:border-box;transition:scale .15s,box-shadow .15s;color:var(--c)}',
    '.ipv .ipv-ico-b svg{width:56%;height:56%;overflow:visible;transition:transform .2s}',
    '.ipv .s-badge .ipv-ico-b{background:var(--c);border:var(--bw) solid rgba(255,255,255,.92);box-shadow:0 4px 14px rgba(0,0,0,.35)}',
    '.ipv .s-badge.c-white .ipv-ico-b,.ipv .s-badge.c-yellow .ipv-ico-b{border-color:rgba(0,0,0,.2)}',
    '.ipv .s-badge.c-dark .ipv-ico-b{border-color:rgba(255,255,255,.6)}',
    '.ipv .s-ring .ipv-ico-b{background:rgba(12,14,18,.34);border:calc(var(--bw) * 1.5) solid var(--c);box-shadow:0 3px 12px rgba(0,0,0,.3)}',
    '.ipv .s-ring.c-dark .ipv-ico-b{border-color:rgba(14,16,20,.85);background:rgba(255,255,255,.18)}',
    '.ipv .s-bare .ipv-ico-b{background:transparent;border:0;filter:drop-shadow(0 2px 3px rgba(0,0,0,.55))}',
    '.ipv .s-bare .ipv-ico-b svg{width:80%;height:80%}',
    '.ipv .k-floor .ipv-ico-b{border-radius:0}.ipv .k-floor .ipv-ico-b svg{width:100%;height:100%}',
    '.ipv .k-floor .ipv-ico-b{filter:drop-shadow(0 3px 2px rgba(0,0,0,.3))}',
    '.ipv .mnt.s-badge .ipv-ico-b{box-shadow:0 2px 5px rgba(0,0,0,.28)}',
    '.ipv .ipv-ico:hover .ipv-ico-b{scale:1.13}',
    '.ipv .ipv-ico:not(.mnt).s-badge:hover .ipv-ico-b{box-shadow:0 6px 20px rgba(0,0,0,.45),0 0 0 5px rgba(255,255,255,.25)}',
    '.ipv .k-floor:hover .f{fill:var(--ipv-accent,#ff7a2e)}.ipv .k-floor:hover .st{stroke:var(--ipv-accent,#ff7a2e)}',
    '.ipv .k-floor .gh{position:absolute;inset:0;display:none;pointer-events:none}.ipv .k-floor .gh svg{width:100%;height:100%}',
    '.ipv .k-floor.a-pulse .gh.g1{display:block;animation:ipvpulse 1.8s ease-out infinite}',
    '.ipv .k-floor.a-ripple .gh{display:block;animation:ipvripple 2.6s ease-out infinite}.ipv .k-floor.a-ripple .gh.g2{animation-delay:-1.3s}',
    '.ipv .a-flow .fl{animation:ipvflow 1.3s ease-in-out infinite}',
    '.ipv .a-flow:not(.i-chev2):not(.i-chev3) .ipv-ico-b{animation:ipvbounce 1.3s ease-in-out infinite}',
    '@keyframes ipvflow{0%,100%{opacity:.22}45%{opacity:1}}',
    /* animacije */
    '.ipv .a-pulse .ipv-ico-b::after,.ipv .a-ripple .ipv-ico-b::after,.ipv .a-ripple .ipv-ico-b::before{content:"";position:absolute;inset:calc(var(--bw) * -1);border-radius:50%;border:var(--bw) solid var(--c);pointer-events:none}',
    '.ipv .s-badge.c-white .ipv-ico-b::after,.ipv .s-badge.c-white .ipv-ico-b::before{border-color:#fff}',
    '.ipv .a-pulse .ipv-ico-b::after{animation:ipvpulse 1.8s ease-out infinite}',
    '.ipv .a-ripple .ipv-ico-b::before{animation:ipvripple 2.6s ease-out infinite}',
    '.ipv .a-ripple .ipv-ico-b::after{animation:ipvripple 2.6s ease-out -1.3s infinite}',
    '.ipv .k-floor.a-pulse .ipv-ico-b::after,.ipv .k-floor.a-ripple .ipv-ico-b::after,.ipv .k-floor.a-ripple .ipv-ico-b::before{display:none}',
    '.ipv .a-breathe .ipv-ico-b{animation:ipvbreathe 2s ease-in-out infinite}',
    '.ipv .a-bounce .ipv-ico-b{animation:ipvbounce 1.3s ease-in-out infinite}',
    '.ipv .a-glow .ipv-ico-b{animation:ipvglow 1.8s ease-in-out infinite}',
    '.ipv .a-blink .ipv-ico-b{animation:ipvblink 1.4s ease-in-out infinite}',
    '@keyframes ipvpulse{0%{transform:scale(1);opacity:.9}100%{transform:scale(1.9);opacity:0}}',
    '@keyframes ipvripple{0%{transform:scale(1);opacity:.85}100%{transform:scale(2.6);opacity:0}}',
    '@keyframes ipvbreathe{0%,100%{transform:scale(1)}50%{transform:scale(1.14)}}',
    '@keyframes ipvbounce{0%,100%{translate:0 0}50%{translate:0 -26%}}',
    '@keyframes ipvglow{0%,100%{filter:drop-shadow(0 0 1px var(--c))}50%{filter:drop-shadow(0 0 9px var(--c)) drop-shadow(0 0 3px var(--c))}}',
    '@keyframes ipvblink{0%,100%{opacity:1}50%{opacity:.3}}',
    /* skakutanje sa sjenkom, ljuljanje, lebdenje, otkucaj, klatno */
    '.ipv .ipv-ico-sh{position:absolute;left:18%;width:64%;bottom:-16%;height:13%;border-radius:50%;background:radial-gradient(closest-side,rgba(0,0,0,.45),rgba(0,0,0,0));display:none;pointer-events:none}',
    '.ipv .a-hop .ipv-ico-sh{display:block;animation:ipvhopsh 1.5s ease-in-out infinite}',
    '.ipv .a-hop .ipv-ico-b{animation:ipvhop 1.5s ease-in-out infinite;transform-origin:50% 100%}',
    '@keyframes ipvhop{0%,100%{translate:0 0;scale:1 1}10%{translate:0 0;scale:1.08 .9}30%{translate:0 -34%;scale:.95 1.06}48%{translate:0 -42%;scale:1 1}66%{translate:0 0;scale:1.1 .88}76%{translate:0 -6%;scale:.98 1.03}86%{translate:0 0;scale:1 1}}',
    '@keyframes ipvhopsh{0%,10%,66%,100%{transform:scale(1);opacity:1}48%{transform:scale(.55);opacity:.45}}',
    '.ipv .a-wobble .ipv-ico-b{animation:ipvwob 1.6s ease-in-out infinite}',
    '@keyframes ipvwob{0%,100%{transform:rotate(0)}20%{transform:rotate(-10deg)}40%{transform:rotate(8deg)}60%{transform:rotate(-5deg)}80%{transform:rotate(3deg)}}',
    '.ipv .a-float .ipv-ico-b{animation:ipvfloat 3s ease-in-out infinite}',
    '@keyframes ipvfloat{0%,100%{transform:translateY(0)}50%{transform:translateY(-14%)}}',
    '.ipv .a-heartbeat .ipv-ico-b{animation:ipvbeat 1.4s ease-in-out infinite}',
    '@keyframes ipvbeat{0%,100%{transform:scale(1)}14%{transform:scale(1.16)}28%{transform:scale(1)}42%{transform:scale(1.1)}70%{transform:scale(1)}}',
    '.ipv .a-swing .ipv-ico-b{animation:ipvswing 2s ease-in-out infinite;transform-origin:50% -40%}',
    '@keyframes ipvswing{0%,100%{transform:rotate(-12deg)}50%{transform:rotate(12deg)}}',
    '.ipv .ipv-ico:hover .ipv-ico-b{animation-play-state:paused}',
    '.ipv .ipv-ico .ipv-ico-b svg[overflow]{width:66%;height:66%}',
    /* natpis oznake */
    '.ipv .ipv-ico-l{position:absolute;left:0;top:0;padding:4px 10px;border-radius:999px;background:rgba(12,14,17,.8);color:#fff;font:600 12.5px/1.2 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;white-space:nowrap;box-shadow:0 3px 12px rgba(0,0,0,.3);opacity:0;transition:opacity .15s;pointer-events:none}',
    '.ipv .ipv-ico.lab .ipv-ico-l,.ipv .ipv-ico:hover .ipv-ico-l{opacity:1}',
    '.ipv.edit .ipv-ico.sel .ipv-ico-b{outline:var(--ow) dashed #ffb36b;outline-offset:calc(var(--ow) * 1.3)}',
    '.ipv.edit .ipv-ico.sel .ipv-ico-m{cursor:move}',
    '.ipv.edit .ipv-ico.broken .ipv-ico-b{outline:var(--ow) solid #ff5f5f;outline-offset:calc(var(--ow) * 1.3)}',
    '.ipv.edit .ipv-ico.k-floor.sel .ipv-ico-b{outline:0;filter:drop-shadow(0 0 2px #ffb36b) drop-shadow(0 0 5px #ffb36b) drop-shadow(0 0 1px #fff)}',
    '.ipv.edit .ipv-ico.k-floor.broken .ipv-ico-b{outline:0;filter:drop-shadow(0 0 2px #ff5f5f) drop-shadow(0 0 4px #ff5f5f)}',
    '.ipv.edit .ipv-ico.k-floor.sel.broken .ipv-ico-b{filter:drop-shadow(0 0 2px #ffb36b) drop-shadow(0 0 5px #ff5f5f)}',
    /* info kartica */
    '.ipv .ipv-card{position:absolute;left:50%;bottom:24px;transform:translateX(-50%);width:min(420px,calc(100% - 28px));max-height:calc(100% - 48px);overflow:auto;z-index:20;',
    '  background:rgba(16,18,22,.92);color:#f2f3f5;border:1px solid rgba(255,255,255,.16);border-radius:16px;padding:18px 18px 16px;box-shadow:0 16px 50px rgba(0,0,0,.5);',
    '  backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);font:14px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;animation:ipvcard .2s ease}',
    '@keyframes ipvcard{from{opacity:0;transform:translate(-50%,10px)}}',
    '.ipv .ipv-card h4{margin:0 30px 6px 0;font-size:17px;font-weight:680}',
    '.ipv .ipv-card p{margin:0;white-space:pre-wrap;color:#d3d7dd}',
    '.ipv .ipv-card a{display:inline-flex;margin-top:12px;padding:8px 14px;border-radius:9px;background:var(--ipv-accent,#ff7a2e);color:#1a0d04;font-weight:650;text-decoration:none}',
    '.ipv .ipv-card button{position:absolute;right:10px;top:10px;width:30px;height:30px;border-radius:8px;border:0;background:rgba(255,255,255,.08);color:#fff;cursor:pointer;font-size:18px;line-height:1}',
    '.ipv .ipv-card button:hover{background:rgba(255,255,255,.18)}',
    '.ipv .ipv-hd{position:absolute;left:50%;bottom:16px;transform:translateX(-50%);z-index:7;display:none;align-items:center;gap:8px;padding:6px 12px;border-radius:999px;background:rgba(12,14,17,.75);color:#fff;font:600 12px system-ui,sans-serif;pointer-events:none}',
    '.ipv .ipv-hd.on{display:flex}',
    '.ipv .ipv-snap{transform-origin:50% 50%;z-index:5}',
    '.ipv .ipv-black{position:absolute;inset:0;background:#000;opacity:0;pointer-events:none;z-index:6}',
    '.ipv .ipv-load{z-index:7}',
    /* kompas */
    '.ipv .ipv-compass{position:absolute;right:14px;bottom:72px;width:60px;height:60px;z-index:8;cursor:pointer;border-radius:50%;',
    '  background:rgba(14,16,20,.62);border:1px solid rgba(255,255,255,.16);box-shadow:0 6px 20px rgba(0,0,0,.35);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);transition:transform .15s}',
    '.ipv .ipv-compass:hover{transform:scale(1.06)}',
    '.ipv .ipv-compass svg{width:100%;height:100%;display:block}',
    '.ipv .ipv-compass[hidden]{display:none}',
    '.ipv .ipv-hd i{width:12px;height:12px;border-radius:50%;border:2px solid rgba(255,255,255,.25);border-top-color:#ff7a2e;animation:ipvspin .8s linear infinite}',
    '@keyframes ipvspin{to{transform:rotate(360deg)}}'
  ].join('\n');
  function injectCss() {
    if (document.getElementById('ipv-css')) return;
    var s = document.createElement('style'); s.id = 'ipv-css'; s.textContent = CSS + '\n' + ANIM_CSS + '\n' + PREM_CSS;
    document.head.appendChild(s);
  }

  var VS = 'attribute vec2 aP; varying vec2 vP; void main(){ vP = aP; gl_Position = vec4(aP, 0.0, 1.0); }';
  var FS = [
    'precision highp float;',
    'uniform sampler2D uTex; uniform vec3 uF; uniform vec3 uR; uniform vec3 uU; uniform float uTx; uniform float uTy; uniform mat3 uRt;',
    /* puna rezolucija: do 8 pločica (kolone × redovi) */
    'uniform float uTiled; uniform vec2 uGrid; uniform vec2 uTileS; uniform vec2 uPadS;',
    'uniform sampler2D uT0; uniform sampler2D uT1; uniform sampler2D uT2; uniform sampler2D uT3;',
    'uniform sampler2D uT4; uniform sampler2D uT5; uniform sampler2D uT6; uniform sampler2D uT7;',
    'varying vec2 vP;',
    'void main(){',
    '  vec3 d = normalize(uF + vP.x * uTx * uR + vP.y * uTy * uU);',
    '  vec3 p = uRt * d;',
    '  float lon = atan(p.x, -p.z);',
    '  float lat = asin(clamp(p.y, -1.0, 1.0));',
    '  vec2 uv = vec2(lon * 0.15915494 + 0.5, 0.5 - lat * 0.31830989);',
    '  if (uTiled > 0.5) {',
    '    vec2 q = vec2(fract(uv.x), clamp(uv.y, 0.0, 0.99999));',
    '    vec2 cr = min(floor(q / uTileS), uGrid - 1.0);',
    '    vec2 lc = uPadS + (q - cr * uTileS) / uTileS * (1.0 - 2.0 * uPadS);',
    '    float i = cr.y * uGrid.x + cr.x;',
    '    vec4 c;',
    '    if (i < 0.5) c = texture2D(uT0, lc); else if (i < 1.5) c = texture2D(uT1, lc);',
    '    else if (i < 2.5) c = texture2D(uT2, lc); else if (i < 3.5) c = texture2D(uT3, lc);',
    '    else if (i < 4.5) c = texture2D(uT4, lc); else if (i < 5.5) c = texture2D(uT5, lc);',
    '    else if (i < 6.5) c = texture2D(uT6, lc); else c = texture2D(uT7, lc);',
    '    gl_FragColor = c;',
    '  } else gl_FragColor = texture2D(uTex, uv);',
    '}'
  ].join('\n');

  // pločice po nivoima: svaka pločica je dio sfere (mreža 16×16), uRect = lon0, lon1, lat0 (gore), lat1 (dolje) u radijanima
  var VS2 = [
    'attribute vec2 aG; uniform vec4 uRect; uniform vec4 uUV; uniform vec3 uF; uniform vec3 uR; uniform vec3 uU;',
    'uniform float uTx; uniform float uTy; uniform mat3 uRt; varying vec2 vT;',
    'void main(){',
    '  float lon = mix(uRect.x, uRect.y, aG.x), lat = mix(uRect.z, uRect.w, aG.y), c = cos(lat);',
    '  vec3 w = vec3(sin(lon) * c, sin(lat), -cos(lon) * c) * uRt;',     /* slika → prostor (ispravka horizonta) */
    '  float cz = dot(w, uF);',
    '  gl_Position = vec4(dot(w, uR) / uTx, dot(w, uU) / uTy, cz - 0.02, cz);',
    '  vT = vec2(mix(uUV.x, uUV.z, aG.x), mix(uUV.y, uUV.w, aG.y));',
    '}'
  ].join('\n');
  var FS2 = 'precision mediump float; uniform sampler2D uS; varying vec2 vT; void main(){ gl_FragColor = texture2D(uS, vT); }';
  // geometrija pločica (sredina i „poluprečnik“ svake pločice na sferi) — ista za sve panorame iste širine
  var GEO = {};
  function mrGeo(cols, rows) {
    var key = cols + 'x' + rows;
    if (GEO[key]) return GEO[key];
    var n = cols * rows, g = { cols: cols, rows: rows, n: n, c: [], rad: [] };
    for (var r = 0; r < rows; r++) for (var c = 0; c < cols; c++) {
      var lon0 = -180 + c * 360 / cols, lon1 = lon0 + 360 / cols, lat0 = 90 - r * 180 / rows, lat1 = lat0 - 180 / rows;
      var cen = norm(dirOf((lon0 + lon1) / 2, (lat0 + lat1) / 2)), mx = 0;
      for (var i = 0; i <= 4; i++) {
        var fl = lon0 + (lon1 - lon0) * i / 4, fa = lat0 + (lat1 - lat0) * i / 4;
        [[fl, lat0], [fl, lat1], [lon0, fa], [lon1, fa]].forEach(function (q) {
          mx = Math.max(mx, Math.acos(clamp(dot(cen, dirOf(q[0], q[1])), -1, 1)));
        });
      }
      // sredina geografskog pravougaonika nije uvijek u sredini na sferi (blizu polova) — malo rezerve
      g.c.push(cen); g.rad.push(mx * 1.05);
    }
    return (GEO[key] = g);
  }

  function create(el, opts) {
    opts = opts || {};
    injectCss();
    el.classList.add('ipv');
    if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
    var NS = 'http://www.w3.org/2000/svg';
    var canvas = document.createElement('canvas');
    var snap = document.createElement('canvas'); snap.className = 'ipv-snap';
    var svg = document.createElementNS(NS, 'svg'); svg.setAttribute('class', 'ipv-svg');
    var gGrid = document.createElementNS(NS, 'g'), gHs = document.createElementNS(NS, 'g'),
        gDraft = document.createElementNS(NS, 'g'), gHandles = document.createElementNS(NS, 'g');
    svg.appendChild(gGrid); svg.appendChild(gHs); svg.appendChild(gDraft); svg.appendChild(gHandles);
    var labels = document.createElement('div'); labels.className = 'ipv-labels';
    var loader = document.createElement('div'); loader.className = 'ipv-load'; loader.innerHTML = '<i></i><span>Učitavam panoramu…</span>';
    el.appendChild(canvas); el.appendChild(svg); el.appendChild(labels); el.appendChild(snap); el.appendChild(loader);

    var gl = canvas.getContext('webgl2', { preserveDrawingBuffer: true, antialias: false, alpha: false }) ||
             canvas.getContext('webgl', { preserveDrawingBuffer: true, antialias: false, alpha: false });
    var isGL2 = !!(gl && typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext);
    if (!gl) {
      var e = document.createElement('div'); e.className = 'ipv-err';
      e.textContent = 'Ovaj uređaj/browser ne podržava WebGL — 360 prikaz nije moguć.';
      el.appendChild(e);
    }

    // stanje
    var S = {
      yaw: 0, pitch: 0, fov: FOV_DEF, tilt: 0, roll: 0, pan: 0,
      R: [1, 0, 0, 0, 1, 0, 0, 0, 1], W: 1, H: 1, dpr: 1,
      compass: null,
      tex: null, texW: 0, full: null, fullTex: null, fullState: '', fullSeq: 0, loaded: false, hotspots: [], draft: null, handlesFor: null, grid: false,
      selected: null, listeners: {}, raf: 0, anim: null, loadSeq: 0
    };
    var prog, loc = {};
    if (gl) {
      var sh = function (type, src) {
        var s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
        return s;
      };
      prog = gl.createProgram();
      gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
      gl.linkProgram(prog); gl.useProgram(prog);
      ['uTex', 'uF', 'uR', 'uU', 'uTx', 'uTy', 'uRt', 'uTiled', 'uGrid', 'uTileS', 'uPadS', 'uT0', 'uT1', 'uT2', 'uT3', 'uT4', 'uT5', 'uT6', 'uT7']
        .forEach(function (n) { loc[n] = gl.getUniformLocation(prog, n); });
      var buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      var aP = gl.getAttribLocation(prog, 'aP'); gl.enableVertexAttribArray(aP);
      gl.vertexAttribPointer(aP, 2, gl.FLOAT, false, 0, 0);
      gl.uniform1i(loc.uTex, 0);
      for (var ti = 0; ti < 8; ti++) gl.uniform1i(loc['uT' + ti], ti + 1);
      gl.uniform1f(loc.uTiled, 0);
    }

    // ═════════ PLOČICE PO NIVOIMA (08.12.2026) — učita se samo ono što se vidi, u oštrini koju ekran traži ═════════
    var prog2 = null, loc2 = {}, gridBuf = null, gridIdx = null, gridCnt = 0, GRIDN = 16;
    if (gl) {
      prog2 = gl.createProgram();
      gl.attachShader(prog2, sh(gl.VERTEX_SHADER, VS2)); gl.attachShader(prog2, sh(gl.FRAGMENT_SHADER, FS2));
      gl.linkProgram(prog2);
      ['uRect', 'uUV', 'uF', 'uR', 'uU', 'uTx', 'uTy', 'uRt', 'uS'].forEach(function (n) { loc2[n] = gl.getUniformLocation(prog2, n); });
      loc2.aG = gl.getAttribLocation(prog2, 'aG');
      var gv = [], gi = [];
      for (var gy = 0; gy <= GRIDN; gy++) for (var gx = 0; gx <= GRIDN; gx++) gv.push(gx / GRIDN, gy / GRIDN);
      for (gy = 0; gy < GRIDN; gy++) for (gx = 0; gx < GRIDN; gx++) {
        var q0 = gy * (GRIDN + 1) + gx;
        gi.push(q0, q0 + 1, q0 + GRIDN + 1, q0 + 1, q0 + GRIDN + 2, q0 + GRIDN + 1);
      }
      gridBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, gridBuf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(gv), gl.STATIC_DRAW);
      gridIdx = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gridIdx); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(gi), gl.STATIC_DRAW);
      gridCnt = gi.length;
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    }
    var MOBILE = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '') || (navigator.maxTouchPoints > 1 && Math.min(screen.width, screen.height) < 900);
    function newMR(mr) {
      return { base: mr.base, at: mr.at || 0, tile: mr.tile || 512, pad: mr.pad || 0, levels: mr.levels.slice(),
               lv: mr.levels.map(function (w) { return { w: w, t: {} }; }), prev: null, inflight: 0, ntex: 0, frame: 0,
               max: MOBILE ? 72 : 160, wait: null, dead: false };
    }
    function mrFree(M) {
      if (!M || !gl) return;
      M.dead = true;
      if (M.prev) gl.deleteTexture(M.prev);
      M.lv.forEach(function (L) { for (var k in L.t) if (L.t[k].tex) gl.deleteTexture(L.t[k].tex); });
      M.prev = null; M.lv = []; M.ntex = 0;
    }
    function mrUrl(M, li, r, c) { return M.base + (li + 1) + '/' + r + '_' + c + '.jpg?v=' + M.at; }
    // nivo koji ekran traži (px po radijanu u sredini pogleda)
    function mrTarget(levels, tx) {
      var need = S.W * S.dpr / 2 / tx * 0.8;
      for (var i = 0; i < levels.length; i++) if (levels[i] / (2 * Math.PI) >= need) return i;
      return levels.length - 1;
    }
    // vidljive pločice nivoa: [{r, c, a (ugao od sredine pogleda)}]
    function mrVisible(geo, R, C, hd) {
      var out = [];
      for (var i = 0; i < geo.n; i++) {
        var c3 = geo.c[i], w = mv(R, c3), a = Math.acos(clamp(dot(w, C.f), -1, 1));
        if (a < geo.rad[i] + hd + 0.03) out.push({ r: Math.floor(i / geo.cols), c: i % geo.cols, a: a });
      }
      return out;
    }
    function drawRect(r, c, cols, rows, uv) {
      var lon0 = -Math.PI + c * 2 * Math.PI / cols, lat0 = Math.PI / 2 - r * Math.PI / rows;
      gl.uniform4f(loc2.uRect, lon0, lon0 + 2 * Math.PI / cols, lat0, lat0 - Math.PI / rows);
      gl.uniform4f(loc2.uUV, uv[0], uv[1], uv[2], uv[3]);
      gl.drawElements(gl.TRIANGLES, gridCnt, gl.UNSIGNED_SHORT, 0);
    }
    function drawMR(C) {
      var M = S.mr;
      gl.useProgram(prog2);
      gl.bindBuffer(gl.ARRAY_BUFFER, gridBuf);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gridIdx);
      if (aP !== loc2.aG) gl.disableVertexAttribArray(aP);
      gl.enableVertexAttribArray(loc2.aG);
      gl.vertexAttribPointer(loc2.aG, 2, gl.FLOAT, false, 0, 0);
      gl.uniform3fv(loc2.uF, C.f); gl.uniform3fv(loc2.uR, C.r); gl.uniform3fv(loc2.uU, C.u);
      gl.uniform1f(loc2.uTx, C.tx); gl.uniform1f(loc2.uTy, C.ty);
      gl.uniformMatrix3fv(loc2.uRt, false, S.R);
      gl.uniform1i(loc2.uS, 0);
      gl.activeTexture(gl.TEXTURE0);
      gl.clearColor(0.043, 0.051, 0.063, 1); gl.clear(gl.COLOR_BUFFER_BIT);
      var hd = Math.atan(Math.sqrt(C.tx * C.tx + C.ty * C.ty));
      M.frame++;
      // 1) mala slika (cijela panorama) — uvijek ispod
      var gp = mrGeo(8, 4);
      gl.bindTexture(gl.TEXTURE_2D, M.prev);
      mrVisible(gp, S.R, C, hd).forEach(function (v) { drawRect(v.r, v.c, 8, 4, [v.c / 8, v.r / 4, (v.c + 1) / 8, (v.r + 1) / 4]); });
      // 2) pločice od mutnijih ka oštrijim (oštrije se crtaju preko)
      var tgt = mrTarget(M.levels, C.tx), want = [], missing = 0, T = M.tile, P = M.pad, p = P / (T + 2 * P), uv = [p, p, 1 - p, 1 - p];
      for (var li = 0; li <= tgt; li++) {
        var L = M.lv[li], cols = L.w / T, rows = cols / 2, vis = mrVisible(mrGeo(cols, rows), S.R, C, hd);
        for (var k = 0; k < vis.length; k++) {
          var v = vis[k], key = v.r * cols + v.c, t = L.t[key];
          if (t && t.tex) { gl.bindTexture(gl.TEXTURE_2D, t.tex); drawRect(v.r, v.c, cols, rows, uv); t.used = M.frame; }
          else if (li === tgt) { missing++; if (!t || (t.state === 'err' && performance.now() > t.retry)) want.push({ li: li, r: v.r, c: v.c, key: key, a: v.a }); }
        }
      }
      mrRequest(M, want);
      if (M.wait && !missing) { var res = M.wait; M.wait = null; res(); }
    }
    function mrRequest(M, want) {
      want.sort(function (a, b) { return a.a - b.a; });
      for (var i = 0; i < want.length && M.inflight < 6; i++) (function (w) {
        var L = M.lv[w.li], t = L.t[w.key] = { state: 'load', used: M.frame }, img = new Image();
        M.inflight++;
        img.onload = function () {
          M.inflight--;
          if (M.dead) return;
          gl.activeTexture(gl.TEXTURE0);
          t.tex = texFrom(img, gl.CLAMP_TO_EDGE); t.state = 'ok'; M.ntex++;
          if (M.ntex > M.max) mrEvict(M);
          request();
        };
        img.onerror = function () { M.inflight--; t.state = 'err'; t.retry = performance.now() + 4000; if (!M.dead) request(); };
        img.src = mrUrl(M, w.li, w.r, w.c);
      })(want[i]);
    }
    function mrEvict(M) {                     // izbaci pločice koje se najduže nisu vidjele (memorija telefona)
      var all = [];
      M.lv.forEach(function (L, li) { for (var k in L.t) if (L.t[k].tex && li > 0 && L.t[k].used < M.frame) all.push([L, k]); });
      all.sort(function (a, b) { return a[0].t[a[1]].used - b[0].t[b[1]].used; });
      for (var i = 0; i < all.length && M.ntex > M.max * 0.8; i++) {
        gl.deleteTexture(all[i][0].t[all[i][1]].tex); delete all[i][0].t[all[i][1]]; M.ntex--;
      }
    }
    // učitavanje panorame sa pločicama: prvo mala slika, pa (do ~0,9 s) oštre pločice za početni pogled
    function loadMR(urls, o, seq, t0) {
      var M = newMR(urls.mr);
      return loadImage(M.base + 'p.jpg?v=' + M.at).then(function (img) {
        if (seq !== S.loadSeq) { M.dead = true; return; }
        clearTimeout(t0); loader.classList.remove('on');
        if (o.correction) setCorrection(o.correction);
        gl.activeTexture(gl.TEXTURE0);
        M.prev = texFrom(img, gl.CLAMP_TO_EDGE);
        var old = S.mr; S.mr = M; mrFree(old);
        if (o.view) setView(o.view);                  // posle S.mr — da zum vidi koliko je slika velika
        if (S.tex) { gl.deleteTexture(S.tex); S.tex = null; }
        S.texW = 0; S.loaded = true;
        emit('load', { quality: 'low' });
        request();
        return new Promise(function (resolve) {
          M.wait = function () { emit('load', { quality: 'high' }); resolve(); };
          setTimeout(function () { if (M.wait) { M.wait = null; resolve(); } }, o.waitMs != null ? o.waitMs : 900);
        });
      }, function () {
        if (seq !== S.loadSeq) return;
        var u2 = {}; for (var k in urls) if (k !== 'mr') u2[k] = urls[k];
        return u2.low ? loadLegacy(u2, o, seq, t0) : Promise.reject(new Error('Slika se ne može učitati.'));
      });
    }
    // unaprijed skini (u keš browsera) malu sliku susjedne panorame, a ako je dat pogled — i pločice za taj pogled
    var PF = [];
    function prefetch(mr, view, corr) {
      if (!mr || !mr.levels) return;
      var keep = function (src) { var im = new Image(); im.src = src; PF.push(im); if (PF.length > 80) PF.shift(); };
      var v = mr.at || 0;
      keep(mr.base + 'p.jpg?v=' + v);
      if (!view) return;
      var Rc = mul(rotX((corr && corr.tilt) || 0), rotZ((corr && corr.roll) || 0));
      var C = camOf(view.yaw || 0, view.pitch || 0, view.fov || S.fov), hd = Math.atan(Math.sqrt(C.tx * C.tx + C.ty * C.ty));
      var li = mrTarget(mr.levels, C.tx), cols = mr.levels[li] / (mr.tile || 512);
      mrVisible(mrGeo(cols, cols / 2), Rc, C, hd).sort(function (a, b) { return a.a - b.a; }).slice(0, 30)
        .forEach(function (t) { keep(mr.base + (li + 1) + '/' + t.r + '_' + t.c + '.jpg?v=' + v); });
    }

    var maxTex = gl ? gl.getParameter(gl.MAX_TEXTURE_SIZE) : 4096;
    var maxUnits = gl ? gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS) : 0;
    var hd = document.createElement('div'); hd.className = 'ipv-hd'; hd.innerHTML = '<i></i>Učitavam punu rezoluciju…';
    el.appendChild(hd);
    // kompas: S = sjever (crveno), okreće se sa pogledom; klik = okreni se ka sjeveru
    var cmp = document.createElement('div'); cmp.className = 'ipv-compass ipv-ui'; cmp.hidden = true; cmp.title = 'Kompas — klikni da pogledaš ka sjeveru';
    var ticks = '';
    for (var tk = 0; tk < 360; tk += 30) ticks += '<line x1="50" y1="7" x2="50" y2="' + (tk % 90 ? 12 : 15) + '" transform="rotate(' + tk + ' 50 50)" stroke="rgba(255,255,255,' + (tk % 90 ? '.35' : '.7') + ')" stroke-width="2" stroke-linecap="round"/>';
    cmp.innerHTML = '<svg viewBox="0 0 100 100"><path d="M50 1.5l5 6h-10z" fill="#ff7a2e"/>' +
      '<g class="rose">' + ticks +
      '<path d="M50 30L57 50H43z" fill="#ef4444"/><path d="M50 70L57 50H43z" fill="#e8eaee"/>' +
      '<circle cx="50" cy="50" r="3.5" fill="#16181c" stroke="#fff" stroke-width="1.4"/>' +
      '<g font-family="system-ui,sans-serif" font-weight="800" font-size="12" text-anchor="middle">' +
      '<text x="50" y="27" fill="#ff6b6b">S</text><text x="76" y="54.5" fill="rgba(255,255,255,.7)" font-size="10">I</text>' +
      '<text x="50" y="82" fill="rgba(255,255,255,.7)" font-size="10">J</text><text x="24" y="54.5" fill="rgba(255,255,255,.7)" font-size="10">Z</text></g></g></svg>';
    el.appendChild(cmp);
    var rose = cmp.querySelector('.rose');
    cmp.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
    cmp.addEventListener('click', function (e) {
      e.stopPropagation();
      if (S.compass == null) return;
      animateTo({ yaw: -S.compass, pitch: 0 }, 700); emit('compass', {});
    });

    function emit(name, data) { (S.listeners[name] || []).forEach(function (fn) { fn(data); }); }
    function updateR() { S.R = mul(mul(rotY(S.pan), rotX(S.tilt)), rotZ(S.roll)); }

    // kamera
    function cam() { return camOf(S.yaw, S.pitch, S.fov); }
    function camOf(yaw, pitch, fov) {
      var f = dirOf(yaw, pitch), r = [Math.cos(yaw * D2R), 0, Math.sin(yaw * D2R)], u = cross(r, f);
      var t = Math.tan(fov * D2R / 2), tx, ty;
      if (S.W >= S.H) { ty = t; tx = t * S.W / S.H; } else { tx = t; ty = t * S.H / S.W; }
      return { f: f, r: r, u: u, tx: tx, ty: ty };
    }
    function toCam(w, C) { return [dot(w, C.r), dot(w, C.u), dot(w, C.f)]; }
    function proj(c, C) { return [(c[0] / (c[2] * C.tx) + 1) / 2 * S.W, (1 - c[1] / (c[2] * C.ty)) / 2 * S.H]; }

    function resize() {
      var r = el.getBoundingClientRect();
      S.dpr = Math.min(window.devicePixelRatio || 1, 2);
      S.W = Math.max(1, r.width); S.H = Math.max(1, r.height);
      canvas.width = Math.round(S.W * S.dpr); canvas.height = Math.round(S.H * S.dpr);
      svg.setAttribute('viewBox', '0 0 ' + S.W + ' ' + S.H);
      request();
    }

    function request() { if (!S.raf) S.raf = requestAnimationFrame(render); }
    function render() {
      S.raf = 0;
      var C = cam();
      if (gl && S.mr && S.mr.prev) { gl.viewport(0, 0, canvas.width, canvas.height); drawMR(C); }
      else if (gl && S.tex) {
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.useProgram(prog);
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        if (loc2.aG != null && loc2.aG >= 0 && loc2.aG !== aP) gl.disableVertexAttribArray(loc2.aG);
        gl.enableVertexAttribArray(aP);
        gl.vertexAttribPointer(aP, 2, gl.FLOAT, false, 0, 0);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, S.tex);
        // puna rezolucija samo kad zum traži više detalja nego što ima obična slika
        var pxDeg = Math.min(S.W, S.H) * S.dpr / S.fov, baseW = Math.max(S.texW, Math.min(maxTex, 8192));
        var need = S.full && S.texW && pxDeg > baseW / 360 * 1.08;
        if (need && !S.fullState) loadFull();
        gl.uniform1f(loc.uTiled, need && S.fullState === 'ready' ? 1 : 0);
        gl.uniform3fv(loc.uF, C.f); gl.uniform3fv(loc.uR, C.r); gl.uniform3fv(loc.uU, C.u);
        gl.uniform1f(loc.uTx, C.tx); gl.uniform1f(loc.uTy, C.ty);
        gl.uniformMatrix3fv(loc.uRt, false, S.R);   // R (red po red) = Rᵀ za GLSL (kolona po kolona)
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
      drawOverlay(C);
      if (S.compass != null) {
        var hdg = ((S.yaw + S.compass) % 360 + 360) % 360;
        rose.setAttribute('transform', 'rotate(' + (-hdg).toFixed(1) + ' 50 50)');
        cmp.title = 'Gledaš: ' + Math.round(hdg) + '° (' + ['S', 'SI', 'I', 'JI', 'J', 'JZ', 'Z', 'SZ'][Math.round(hdg / 45) % 8] + ') — klikni da pogledaš ka sjeveru';
      }
    }

    // ───────── projekcija poligona (sa sječenjem iza kamere) ─────────
    var NEAR = 0.03;
    function densify(points, closed, inWorld) {
      var vs = points.map(function (p) { var d = dirOf(p[0], p[1]); return inWorld ? d : mv(S.R, d); });
      var out = [], n = vs.length, m = closed ? n : n - 1;
      for (var i = 0; i < m; i++) {
        var a = vs[i], b = vs[(i + 1) % n];
        var ang = Math.acos(clamp(dot(a, b), -1, 1)) * R2D, steps = Math.max(1, Math.min(48, Math.ceil(ang / 2)));
        for (var k = 0; k < steps; k++) out.push(slerp(a, b, k / steps));
      }
      if (!closed && n) out.push(vs[n - 1]);
      return out;
    }
    function clipClosed(cs) {        // Sutherland–Hodgman: zadrži z >= NEAR
      var out = [];
      for (var i = 0; i < cs.length; i++) {
        var A = cs[i], B = cs[(i + 1) % cs.length], ina = A[2] >= NEAR, inb = B[2] >= NEAR;
        if (ina) out.push(A);
        if (ina !== inb) {
          var t = (NEAR - A[2]) / (B[2] - A[2]);
          out.push([A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, NEAR]);
        }
      }
      return out;
    }
    function polyPath(points, closed, C, inWorld) {
      var cs = densify(points, closed, inWorld).map(function (w) { return toCam(w, C); });
      if (closed) {
        cs = clipClosed(cs);
        if (cs.length < 3) return '';
        return 'M' + cs.map(function (c) { var p = proj(c, C); return p[0].toFixed(1) + ',' + p[1].toFixed(1); }).join('L') + 'Z';
      }
      var d = '', pen = false;
      for (var i = 0; i < cs.length; i++) {
        var c = cs[i];
        if (c[2] >= NEAR) { var p = proj(c, C); d += (pen ? 'L' : 'M') + p[0].toFixed(1) + ',' + p[1].toFixed(1); pen = true; }
        else pen = false;
      }
      return d;
    }
    function screenOf(lon, lat, C) {       // tačka na slici -> ekran (ili null ako je iza)
      var c = toCam(mv(S.R, dirOf(lon, lat)), C || cam());
      if (c[2] < 0.05) return null;
      return proj(c, C || cam());
    }
    function labelAnchor(points) {
      var s = [0, 0, 0], maxLat = -90;
      points.forEach(function (p) { var d = dirOf(p[0], p[1]); s[0] += d[0]; s[1] += d[1]; s[2] += d[2]; if (p[1] > maxLat) maxLat = p[1]; });
      var ll = lonLatOf(s);
      return [ll[0], Math.min(89, maxLat + 1.5)];
    }

    // ───────── oznaka (ikona / strelica na podu) ─────────
    function drawMarker(h, C) {
      var e = h._ico, m, b, l;
      if (!e) {
        e = h._ico = document.createElement('div');
        e.setAttribute('data-hs', h.id);
        e.innerHTML = '<div class="ipv-ico-m"><i class="ipv-ico-sh"></i><div class="ipv-ico-b"></div></div><div class="ipv-ico-l"></div>';
        e.firstChild.setAttribute('data-hs', h.id);
        e.addEventListener('mouseenter', function () { emit('hover', { id: h.id, on: true }); }, true);
        e.addEventListener('mouseleave', function () { emit('hover', { id: h.id, on: false }); }, true);
        labels.appendChild(e);
      }
      m = e.firstChild; b = m.lastChild; l = e.lastChild;
      var fk = h.kind === 'floor';
      var mount = h.mount || (fk ? 'floor' : 'float');
      var pf = fk && PFLOOR[h.icon] ? PFLOOR[h.icon] : null;                 // premium strelica na podu
      var ps = !fk && PSTYLES[h.style] ? h.style : null;                      // premium natpis
      var prem = !!(pf || ps);
      var style = fk ? 'bare' : (h.style || 'badge');
      var icon = fk ? (SHAPES[h.icon] || pf ? h.icon : 'arrow') : (h.icon || 'info'), anim = h.anim || 'none', scale = h.scale || 1, rot = h.rot || 0;
      var key = (fk ? 'S' : 'I') + icon + '|' + h.color + '|' + style + (prem ? '|' + (BRAND || '') + '|' + (ps ? (h.label || '') + '|' + (h.sub || '') + '|' + (h.action || '') + '|' + (h.flip == 2 ? 2 : (h.flip ? 1 : 0)) + '|' + (h.num || '') : '') : '');
      if (b._key !== key) {
        b._key = key; b._sz = null;
        if (pf) b.innerHTML = premFloorSvg(icon);
        else if (ps) b.innerHTML = premSignHtml(ps, icon, h.label, h.sub, h.action, { flip: h.flip, num: h.num });
        else if (fk) { var sv = shapeSvg(icon, h.color); b.innerHTML = sv + '<i class="gh g1">' + sv + '</i><i class="gh g2">' + sv + '</i>'; }
        else b.innerHTML = iconSvg(icon, h.color, style);
        b.style.setProperty('--c', colorCss(h.color));
        if (prem) setPalVars(e, premPal(h.color));
      }
      e.className = 'ipv-ico k-' + (fk ? 'floor' : 'icon') + ' i-' + icon + ' c-' + (COLORS[h.color] ? h.color : 'x') + ' s-' + style +
        ' a-' + anim + ' m-' + mount + (mount !== 'float' ? ' mnt' : '') + (h.labelAlways ? ' lab' : '') +
        (prem ? ' prem' + (ps ? ' ps-' + ps + (PNEW[ps] ? ' pst' : '') : '') : '') +
        (h.id === S.selected ? ' sel' : '') + (h.cls ? ' ' + h.cls : '');
      m.style.opacity = h.opacity != null ? h.opacity : 1;
      if (l.textContent !== (h.label || '')) l.textContent = h.label || '';
      l.style.display = h.label ? '' : 'none';
      // sakrivena oznaka (van pogleda) ostaje u stranici, samo nevidljiva — animacija teče dalje i ne kreće ispočetka
      var hide = function () { e.style.visibility = 'hidden'; };
      var q = h.points && h.points[0]; if (!q) return hide();
      var w = mv(S.R, dirOf(q[0], q[1])), lab;
      // premium natpis: prirodna veličina (px) se izmjeri jednom
      var bw = 100, bh = 100;
      if (ps) {
        if (!b._sz || b._szv !== FONT_V) {
          m.style.transform = 'none'; m.style.width = m.style.height = '';
          b._sz = [Math.max(10, b.offsetWidth), Math.max(10, b.offsetHeight)]; b._szv = FONT_V;
        }
        bw = b._sz[0]; bh = b._sz[1];
      }
      if (mount === 'float') {
        var c0 = toCam(w, C); if (c0[2] < 0.05) return hide();
        var sp = proj(c0, C);
        if (sp[0] < -160 || sp[0] > S.W + 160 || sp[1] < -160 || sp[1] > S.H + 160) return hide();
        m.style.setProperty('--bw', '2px'); m.style.setProperty('--ow', '3px');
        if (ps) {
          b.style.transform = '';
          m.style.width = bw + 'px'; m.style.height = bh + 'px';
          m.style.transform = 'translate(' + (sp[0] - bw * scale / 2).toFixed(1) + 'px,' + (sp[1] - bh * scale / 2).toFixed(1) + 'px) scale(' + scale + ')';
          if (b.firstChild) b.firstChild.style.transform = '';
          b.style.rotate = '';
          lab = [sp[0], sp[1] + bh * scale / 2 + 6];
        } else {
          var px = (fk ? 46 : 40) * scale * (pf ? pf.k : 1);
          m.style.width = m.style.height = px + 'px';
          m.style.transform = 'translate(' + (sp[0] - px / 2).toFixed(1) + 'px,' + (sp[1] - px / 2).toFixed(1) + 'px)';
          if (b.firstChild) b.firstChild.style.transform = (!fk && rot) ? 'rotate(' + rot + 'deg)' : '';
          b.style.rotate = (fk && rot) ? rot + 'deg' : '';
          lab = [sp[0], sp[1] + px / 2 + 7];
        }
      } else {
        var P, Rv, Uv, HW, HH;
        if (mount === 'floor') {
          if (w[1] > -0.06) return hide();                      // iznad horizonta nema poda
          var t = -1 / w[1]; P = [w[0] * t, -1, w[2] * t];
          var hl = Math.sqrt(P[0] * P[0] + P[2] * P[2]) || 1, fx = P[0] / hl, fz = P[2] / hl;
          var ra = rot * D2R, ca = Math.cos(ra), sa = Math.sin(ra);
          var Fx = fx * ca - fz * sa, Fz = fx * sa + fz * ca;
          Uv = [Fx, 0, Fz]; Rv = [-Fz, 0, Fx];
          var dk = Math.min(1.6, Math.max(0.7, hl / 2.2));
          if (ps) { HW = bw / 2 * 0.0062 * scale * dk; HH = bh / 2 * 0.0062 * scale * dk; }
          else HW = HH = (fk ? 0.3 : 0.17) * scale * dk * (pf ? pf.k : 1);
        } else {                                                // na zidu
          P = w;
          var nl = Math.sqrt(w[0] * w[0] + w[2] * w[2]), n0 = nl > 1e-3 ? [-w[0] / nl, 0, -w[2] / nl] : [0, 0, 1];
          var wa = (h.wall || 0) * D2R, cw = Math.cos(wa), sw = Math.sin(wa);
          var n = [cw * n0[0] + sw * n0[2], 0, -sw * n0[0] + cw * n0[2]];
          var R0 = [n[2], 0, -n[0]], U0 = [0, 1, 0], rr = (ps ? 0 : rot) * D2R, cr = Math.cos(rr), sr = Math.sin(rr);
          Rv = [cr * R0[0] - sr * U0[0], cr * R0[1] - sr * U0[1], cr * R0[2] - sr * U0[2]];
          Uv = [cr * U0[0] + sr * R0[0], cr * U0[1] + sr * R0[1], cr * U0[2] + sr * R0[2]];
          if (ps) { HW = bw / 2 * 0.001 * scale; HH = bh / 2 * 0.001 * scale; }
          else HW = HH = (fk ? 0.04 : 0.033) * scale * (pf ? pf.k : 1);
        }
        var corner = function (su, sv) {
          return [P[0] + su * Rv[0] * HW + sv * Uv[0] * HH, P[1] + su * Rv[1] * HW + sv * Uv[1] * HH, P[2] + su * Rv[2] * HW + sv * Uv[2] * HH];
        };
        var cs = [corner(-1, 1), corner(1, 1), corner(1, -1), corner(-1, -1)], scr = [], maxY = -1e9;
        for (var i = 0; i < 4; i++) {
          var cc = toCam(cs[i], C); if (cc[2] < 0.03) return hide();
          var pp = proj(cc, C); scr.push(pp); if (pp[1] > maxY) maxY = pp[1];
        }
        var cP = toCam(P, C), spP = proj(cP, C);
        if (spP[0] < -300 || spP[0] > S.W + 300 || spP[1] < -300 || spP[1] > S.H + 300) return hide();
        // OŠTRINA: browser iscrta oznaku u njenoj veličini (px), pa je tek onda razvuče u perspektivu.
        // Kad je oznaka blizu kamere razvuče se 3–5×, pa se vide pikseli → crtamo je u većoj osnovi (K = 1, 2, 4, 8).
        var side = 0;
        for (var si = 0; si < 4; si++) side = Math.max(side, Math.hypot(scr[si][0] - scr[(si + 1) % 4][0], scr[si][1] - scr[(si + 1) % 4][1]));
        var need = side * Math.min(2, window.devicePixelRatio || 1) / Math.max(bw, bh), K = b._K || 1;
        if (K < need || K > need * 4) { K = 1; while (K < need && K < 8) K *= 2; }
        K = Math.max(1, Math.min(K, Math.floor(1600 / Math.max(bw, bh)) || 1));
        b._K = K;
        var BW = bw * K, BH = bh * K;
        var M = quadMatrix2(BW, BH, scr); if (!M) return hide();
        m.style.width = BW + 'px'; m.style.height = BH + 'px';
        m.style.setProperty('--bw', (5 * K) + 'px'); m.style.setProperty('--ow', (6 * K) + 'px');
        m.style.transform = M;
        if (b.firstChild) b.firstChild.style.transform = '';
        b.style.rotate = '';
        if (ps) { b.style.transformOrigin = '0 0'; b.style.transform = K > 1 ? 'scale(' + K + ')' : ''; }
        lab = [spP[0], maxY + 7];
      }
      e.style.visibility = '';
      l.style.transform = 'translate(' + lab[0].toFixed(1) + 'px,' + lab[1].toFixed(1) + 'px) translate(-50%,0)';
    }

    function el2(tag, attrs) { var e = document.createElementNS(NS, tag); for (var k in attrs) e.setAttribute(k, attrs[k]); return e; }

    function drawOverlay(C) {
      // mreža za nivelisanje (u prostoru, ne na slici)
      gGrid.innerHTML = '';
      if (S.grid) {
        var hz = []; for (var x = -180; x <= 180; x += 3) hz.push([x, 0]);
        var d0 = polyPath(hz, false, C, true); if (d0) gGrid.appendChild(el2('path', { d: d0, 'class': 'ipv-grid h' }));
        for (var m = -165; m <= 180; m += 15) {
          var mer = []; for (var y = -80; y <= 80; y += 4) mer.push([m, y]);
          var dm = polyPath(mer, false, C, true); if (dm) gGrid.appendChild(el2('path', { d: dm, 'class': 'ipv-grid' }));
        }
        [-30, 30].forEach(function (lat) {
          var par = []; for (var x2 = -180; x2 <= 180; x2 += 3) par.push([x2, lat]);
          var dp = polyPath(par, false, C, true); if (dp) gGrid.appendChild(el2('path', { d: dp, 'class': 'ipv-grid' }));
        });
      }
      // vrata
      var seen = {};
      S.hotspots.forEach(function (h) {
        seen[h.id] = 1;
        if (h.kind && h.kind !== 'door') { drawMarker(h, C); return; }
        var d = h.points && h.points.length >= 3 ? polyPath(h.points, true, C) : '';
        var p = h._path;
        if (!p) {
          p = h._path = el2('path', {});
          p.setAttribute('data-hs', h.id);
          p.addEventListener('mouseenter', function () { if (h._lab) h._lab.classList.add('hover'); emit('hover', { id: h.id, on: true }); });
          p.addEventListener('mouseleave', function () { if (h._lab) h._lab.classList.remove('hover'); emit('hover', { id: h.id, on: false }); });
          gHs.appendChild(p);
        }
        var styled = h.doorStyle;
        p.setAttribute('class', 'hs' + (styled ? ' dsty a-' + (h.anim || 'none') : '') + (h.id === S.selected ? ' sel' : '') + (h.cls ? ' ' + h.cls : ''));
        if (styled) {
          var e0 = h.edge === 'always' ? 0.9 : 0, e1 = h.edge === 'none' ? 0 : 0.9;
          p.style.setProperty('--hc', colorCss(h.color));
          p.style.setProperty('--ho', h.opacity); p.style.setProperty('--hh', h.opacityH);
          p.style.setProperty('--e0', e0); p.style.setProperty('--e1', e1);
        }
        p.setAttribute('d', d || 'M0,0');
        p.style.display = d ? '' : 'none';
        // natpis
        var lab = h._lab;
        if (h.label) {
          if (!lab) {
            lab = h._lab = document.createElement('div'); lab.className = 'ipv-lab';
            lab.setAttribute('data-hs', h.id);
            lab.addEventListener('mouseenter', function () { if (h._path) h._path.classList.add('hover'); });
            lab.addEventListener('mouseleave', function () { if (h._path) h._path.classList.remove('hover'); });
            labels.appendChild(lab);
          }
          if (lab.textContent !== h.label) lab.textContent = h.label;
          lab.className = 'ipv-lab' + (h.id === S.selected ? ' sel' : '') + (lab.classList.contains('hover') ? ' hover' : '');
          var a = labelAnchor(h.points), sp = d ? screenOf(a[0], a[1], C) : null;
          if (sp && sp[0] > -200 && sp[0] < S.W + 200 && sp[1] > -100 && sp[1] < S.H + 200) {
            lab.style.display = '';
            lab.style.transform = 'translate(' + sp[0].toFixed(1) + 'px,' + (sp[1] - 6).toFixed(1) + 'px) translate(-50%,-100%)';
          } else lab.style.display = 'none';
        } else if (lab) { lab.remove(); h._lab = null; }
      });
      // uklonjena vrata
      Array.prototype.slice.call(gHs.children).forEach(function (p) { if (!seen[p.getAttribute('data-hs')]) p.remove(); });
      Array.prototype.slice.call(labels.children).forEach(function (l) { if (!seen[l.getAttribute('data-hs')]) l.remove(); });
      S.hotspots.forEach(function (h) {
        if ((!h.kind || h.kind === 'door') && h._ico) { h._ico.remove(); h._ico = null; }
        if (h.kind && h.kind !== 'door') {
          if (h._path) { h._path.remove(); h._path = null; }
          if (h._lab) { h._lab.remove(); h._lab = null; }
        }
      });

      // nacrt (crtanje novih vrata)
      gDraft.innerHTML = '';
      if (S.draft && S.draft.points.length) {
        var pts = S.draft.points.slice();
        if (S.draft.cursor) pts.push(S.draft.cursor);
        var closed = pts.length >= 3;
        var dd = polyPath(pts, closed, C);
        if (dd) gDraft.appendChild(el2('path', { d: dd, 'class': 'ipv-draft' + (closed ? '' : ' open') }));
        S.draft.points.forEach(function (q, i) {
          var sp2 = screenOf(q[0], q[1], C);
          if (sp2) gDraft.appendChild(el2('circle', { cx: sp2[0], cy: sp2[1], r: i === 0 ? 7 : 5, 'class': 'ipv-v' + (i === 0 ? ' first' : ''), 'data-draft': i }));
        });
      }
      // ručice za pomjeranje tačaka izabranih vrata
      gHandles.innerHTML = '';
      if (S.handlesFor) {
        var hh = null; S.hotspots.forEach(function (x) { if (x.id === S.handlesFor) hh = x; });
        if (hh && (!hh.kind || hh.kind === 'door')) hh.points.forEach(function (q, i) {
          var sp3 = screenOf(q[0], q[1], C);
          if (sp3) gHandles.appendChild(el2('circle', { cx: sp3[0], cy: sp3[1], r: 6, 'class': 'ipv-v', 'data-v': i }));
        });
      }
    }

    // ───────── ekran -> slika ─────────
    function screenToWorld(x, y) {
      var C = cam(), sx = x / S.W * 2 - 1, sy = 1 - y / S.H * 2;
      return norm([C.f[0] + sx * C.tx * C.r[0] + sy * C.ty * C.u[0],
                   C.f[1] + sx * C.tx * C.r[1] + sy * C.ty * C.u[1],
                   C.f[2] + sx * C.tx * C.r[2] + sy * C.ty * C.u[2]]);
    }
    function screenToPano(x, y) { return lonLatOf(mtv(S.R, screenToWorld(x, y))); }
    function panoToWorld(lon, lat) { var ll = lonLatOf(mv(S.R, dirOf(lon, lat))); return { yaw: ll[0], pitch: ll[1] }; }
    function local(e) { var r = el.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }

    // ───────── miš / prst ─────────
    var ptrs = {}, drag = null, pinch = null, vel = { y: 0, p: 0, t: 0 }, inertiaRaf = 0;
    el.addEventListener('pointerdown', function (e) {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      if (e.target.closest && (e.target.closest('.ipv-ui') || e.target.closest('button'))) return;
      cancelAnimationFrame(inertiaRaf); stopAnim();
      ptrs[e.pointerId] = local(e);
      try { el.setPointerCapture(e.pointerId); } catch (x) { /* */ }
      var ids = Object.keys(ptrs);
      if (ids.length === 2) {
        var a = ptrs[ids[0]], b = ptrs[ids[1]];
        pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), fov: S.fov }; drag = null; return;
      }
      var t = e.target, vIdx = t.getAttribute && t.getAttribute('data-v');
      var icoEl = t.closest && t.closest('.ipv-ico');
      if (vIdx == null && icoEl && S.handlesFor && icoEl.getAttribute('data-hs') === S.handlesFor) vIdx = '0';
      drag = {
        x: ptrs[e.pointerId][0], y: ptrs[e.pointerId][1], yaw: S.yaw, pitch: S.pitch, moved: false, id: e.pointerId,
        target: t, handle: vIdx != null ? parseInt(vIdx, 10) : null,
        hs: t.getAttribute ? (t.getAttribute('data-hs') || null) : null, lx: 0, ly: 0, lt: performance.now()
      };
      drag.lx = drag.x; drag.ly = drag.y;
    });
    el.addEventListener('pointermove', function (e) {
      var p = local(e);
      if (S.draft && !drag) { S.draft.cursor = screenToPano(p[0], p[1]); request(); }
      if (!(e.pointerId in ptrs)) return;
      ptrs[e.pointerId] = p;
      if (pinch) {
        var ids = Object.keys(ptrs); if (ids.length < 2) return;
        var a = ptrs[ids[0]], b = ptrs[ids[1]], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        setView({ fov: pinch.fov * pinch.d / Math.max(10, d) }); return;
      }
      if (!drag || drag.id !== e.pointerId) return;
      var dx = p[0] - drag.x, dy = p[1] - drag.y;
      if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 4) return;
      drag.moved = true;
      if (drag.handle != null) {
        var ll = screenToPano(p[0], p[1]);
        emit('handle', { id: S.handlesFor, index: drag.handle, lon: ll[0], lat: ll[1], done: false });
        return;
      }
      el.classList.add('drag');
      var C = cam(), degX = 2 * Math.atan(C.tx) * R2D / S.W, degY = 2 * Math.atan(C.ty) * R2D / S.H;
      setView({ yaw: drag.yaw - dx * degX, pitch: drag.pitch + dy * degY });
      var now = performance.now(), dt = Math.max(1, now - drag.lt);
      vel = { y: -(p[0] - drag.lx) * degX / dt, p: (p[1] - drag.ly) * degY / dt, t: now };
      drag.lx = p[0]; drag.ly = p[1]; drag.lt = now;
    });
    function endPtr(e) {
      if (!(e.pointerId in ptrs)) return;
      var p = ptrs[e.pointerId];
      delete ptrs[e.pointerId];
      if (pinch) { if (Object.keys(ptrs).length < 2) pinch = null; drag = null; return; }
      if (!drag || drag.id !== e.pointerId) return;
      var d = drag; drag = null; el.classList.remove('drag');
      if (d.handle != null) {
        if (d.moved) { var ll = screenToPano(p[0], p[1]); emit('handle', { id: S.handlesFor, index: d.handle, lon: ll[0], lat: ll[1], done: true }); }
        return;
      }
      if (d.moved) {                       // inercija
        if (performance.now() - vel.t < 60 && opts.inertia !== false) {
          var vy = vel.y, vp = vel.p, last = performance.now();
          var step = function () {
            var now = performance.now(), dt = now - last; last = now;
            vy *= Math.pow(0.9, dt / 16); vp *= Math.pow(0.9, dt / 16);
            if (Math.abs(vy) + Math.abs(vp) < 0.002) return;
            setView({ yaw: S.yaw + vy * dt, pitch: S.pitch + vp * dt });
            inertiaRaf = requestAnimationFrame(step);
          };
          inertiaRaf = requestAnimationFrame(step);
        }
        return;
      }
      // klik bez pomjeranja
      var ll2 = screenToPano(p[0], p[1]);
      var hsId = d.hs || (d.target && d.target.closest && d.target.closest('[data-hs]') && d.target.closest('[data-hs]').getAttribute('data-hs'));
      if (d.target && d.target.getAttribute && d.target.getAttribute('data-draft') === '0') { emit('draftclose', {}); return; }
      emit('click', { lon: ll2[0], lat: ll2[1], x: p[0], y: p[1], hotspot: hsId || null });
    }
    el.addEventListener('pointerup', endPtr);
    el.addEventListener('pointercancel', function (e) { delete ptrs[e.pointerId]; drag = null; pinch = null; el.classList.remove('drag'); });
    el.addEventListener('pointerleave', function () { if (S.draft && S.draft.cursor) { S.draft.cursor = null; request(); } });
    el.addEventListener('dblclick', function (e) { var p = local(e); emit('dblclick', { x: p[0], y: p[1] }); });
    el.addEventListener('wheel', function (e) {
      e.preventDefault(); stopAnim();
      setView({ fov: S.fov * Math.pow(1.0015, e.deltaY) });
    }, { passive: false });

    // ───────── pogled ─────────
    function setView(v) {
      if (v.yaw != null) S.yaw = wrapLon(v.yaw);
      if (v.pitch != null) S.pitch = clamp(v.pitch, -89, 89);
      if (v.fov != null) S.fov = clamp(v.fov, fovLo(), FOV_MAX);
      request(); emit('view', getView());
    }
    // najjači zum: dok najoštriji nivo pločica ne bude ~4× uvećan na ekranu (najviše do 1°, nikad manje zuma od 30°).
    // 09.12.2026 samo za panorame preko 16384 px; 14.12.2026 za SVE sa pločicama (Nikola: HD panorame sa M4E od 16384 px
    // ostajale na 30° — to je bilo manje od 1:1). Bez pločica (stare / još se prave) ostaje 30°.
    // fov je vertikalni, a gustina se mjeri horizontalno.
    function fovLo() {
      var M = S.mr, top = M && M.levels && M.levels.length ? M.levels[M.levels.length - 1] : 0;
      if (!top) return FOV_MIN;
      var W = S.W || 1200, H = S.H || 750, tx = Math.PI * W * (S.dpr || 1) / (top * 4), t = W >= H ? tx * H / W : tx;
      return Math.max(1, Math.min(FOV_MIN, 2 * Math.atan(t) * 180 / Math.PI));
    }
    function getView() { return { yaw: S.yaw, pitch: S.pitch, fov: S.fov }; }
    function stopAnim() { if (S.anim) { cancelAnimationFrame(S.anim.raf); var r = S.anim.resolve; S.anim = null; r(); } }
    function animateTo(v, ms, easeFn) {
      stopAnim();
      var ez = easeFn || ease;
      return new Promise(function (resolve) {
        var y0 = S.yaw, p0 = S.pitch, f0 = S.fov;
        var dy = wrapLon((v.yaw != null ? v.yaw : y0) - y0), p1 = v.pitch != null ? v.pitch : p0, f1 = v.fov != null ? v.fov : f0;
        var t0 = performance.now(); ms = ms || 500;
        S.anim = { resolve: resolve, raf: 0 };
        var step = function (now) {
          if (!S.anim) return;
          var k = ez(Math.min(1, (now - t0) / ms));
          setView({ yaw: y0 + dy * k, pitch: p0 + (p1 - p0) * k, fov: f0 + (f1 - f0) * k });
          if (k < 1) S.anim.raf = requestAnimationFrame(step); else { S.anim = null; resolve(); }
        };
        S.anim.raf = requestAnimationFrame(step);
      });
    }
    function setCorrection(c) {
      if (c.tilt != null) S.tilt = +c.tilt || 0;
      if (c.roll != null) S.roll = +c.roll || 0;
      if (c.pan != null) S.pan = +c.pan || 0;
      updateR(); request();
    }

    // ───────── učitavanje slike ─────────
    function loadImage(url) {
      return new Promise(function (resolve, reject) {
        var img = new Image();
        img.onload = function () { resolve(img); };
        img.onerror = function () { reject(new Error('Slika se ne može učitati: ' + url)); };
        img.src = url;
      });
    }
    function texFrom(src, wrapS) {
      var t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, src);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrapS);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return t;
    }
    function dropFull() {
      S.fullSeq++;
      if (S.fullTex && gl) S.fullTex.forEach(function (t) { gl.deleteTexture(t); });
      S.fullTex = null; S.fullState = ''; hd.classList.remove('on');
      if (gl) gl.uniform1f(loc.uTiled, 0);
    }
    // pločice pune rezolucije — učitaju se tek kad se zumira (štedi internet i memoriju)
    function loadFull() {
      var F = S.full, n = F.cols * F.rows;
      if (!gl || n > 8 || maxUnits < n + 1 || F.tw + 2 * F.pad > maxTex || F.th + 2 * F.pad > maxTex) { S.fullState = 'off'; return; }
      S.fullState = 'loading'; var seq = ++S.fullSeq;
      var t0 = setTimeout(function () { if (seq === S.fullSeq && S.fullState === 'loading') hd.classList.add('on'); }, 400);
      Promise.all(F.urls.map(loadImage)).then(function (imgs) {
        if (seq !== S.fullSeq) return;
        S.fullTex = imgs.map(function (im, i) { gl.activeTexture(gl.TEXTURE1 + i); return texFrom(im, gl.CLAMP_TO_EDGE); });
        gl.activeTexture(gl.TEXTURE0);
        gl.uniform2f(loc.uGrid, F.cols, F.rows);
        gl.uniform2f(loc.uTileS, 1 / F.cols, 1 / F.rows);
        gl.uniform2f(loc.uPadS, F.pad / (F.tw + 2 * F.pad), F.pad / (F.th + 2 * F.pad));
        S.fullState = 'ready'; clearTimeout(t0); hd.classList.remove('on');
        emit('load', { quality: 'full' }); request();
      }).catch(function () { if (seq === S.fullSeq) { S.fullState = 'off'; clearTimeout(t0); hd.classList.remove('on'); } });
    }
    function upload(img) {
      if (!gl) return;
      var src = img;
      if (img.width > maxTex) {                         // slabiji uređaj: smanji na ono što GPU podržava
        var c = document.createElement('canvas'); c.width = maxTex; c.height = maxTex / 2;
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); src = c;
      }
      gl.activeTexture(gl.TEXTURE0);
      var t = texFrom(src, isGL2 ? gl.REPEAT : gl.CLAMP_TO_EDGE);
      if (S.tex) gl.deleteTexture(S.tex);
      S.tex = t; S.texW = src.width; S.loaded = true;
      request();
    }
    /* load({low, high}, {view, correction})  — prvo brza (low) slika, pa oštra (high) u pozadini */
    function load(urls, o) {
      o = o || {};
      var seq = ++S.loadSeq;
      if (typeof urls === 'string') urls = { low: urls };
      dropFull(); S.full = null;
      loader.classList.toggle('on', !S.loaded);
      var t0 = setTimeout(function () { if (seq === S.loadSeq) loader.classList.add('on'); }, 250);
      if (urls.mr && urls.mr.levels && gl) return loadMR(urls, o, seq, t0);
      return loadLegacy(urls, o, seq, t0);
    }
    function loadLegacy(urls, o, seq, t0) {
      return loadImage(urls.low).then(function (img) {
        if (seq !== S.loadSeq) return;
        clearTimeout(t0); loader.classList.remove('on');
        if (S.mr) { mrFree(S.mr); S.mr = null; }
        if (o.correction) setCorrection(o.correction);
        if (o.view) setView(o.view);
        upload(img);
        emit('load', { quality: 'low' });
        if (urls.full && urls.full.urls && urls.full.urls.length) S.full = urls.full;
        if (urls.high && urls.high !== urls.low) {
          loadImage(urls.high).then(function (big) {
            if (seq === S.loadSeq) { upload(big); emit('load', { quality: 'high' }); }
          }).catch(function () { /* ostaje brza verzija */ });
        }
      }).catch(function (err) {
        clearTimeout(t0); loader.classList.remove('on');
        emit('error', err);
        throw err;
      });
    }
    /* ───────── PRELAZI između panorama ─────────
       walk  = hod naprijed (zum ka vratima → nova soba se „otvori“)    fly   = uletanje (stara slika poleti ka kameri)
       fade  = pretapanje                                                 black = kroz crno (klasično zatamnjenje)
       blur  = zamućenje                                                  slide = klizanje u stranu (prema smjeru vrata)
       none  = odmah, bez efekta */
    // aim = „Let naprijed“ (08.12.2026): kao hod naprijed, ali se prije prelaza pogled nagne pravo ka oznaci (i dolje — za dron)
    var EFFECTS = ['walk', 'aim', 'fly', 'fade', 'black', 'blur', 'slide', 'none'];
    var blk = document.createElement('div'); blk.className = 'ipv-black'; el.appendChild(blk);
    var easeOut = function (t) { return 1 - Math.pow(1 - t, 3); };
    var wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
    function transition(fn, o) {
      o = o || {};
      var eff = EFFECTS.indexOf(o.effect) >= 0 ? o.effect : 'walk', dir = o.dir || 1;
      if (eff === 'aim') eff = 'walk';                   // sam prelaz (ulazak u novu sobu) je isti kao hod naprijed
      if (eff === 'none' || !S.loaded) return Promise.resolve(fn());
      var ctx = snap.getContext('2d');
      snap.width = canvas.width; snap.height = canvas.height;
      try { ctx.drawImage(canvas, 0, 0); } catch (x) { /* */ }
      snap.style.transition = 'none'; snap.style.transform = ''; snap.style.filter = ''; snap.style.opacity = '1';
      var pre = Promise.resolve();
      if (eff === 'black') {
        blk.style.transition = 'opacity .3s ease'; blk.style.opacity = '1';
        pre = wait(320);
      }
      return pre.then(fn).then(function () {
        var v = getView();
        // pokret nove sobe
        // nova soba se pojavi malo ŠIRA pa se uvećava do normalne — pokret ide naprijed do kraja
        // (08.12.2026: ranije se pojavljivala uvećana pa se smanjivala, što je izgledalo kao korak unazad)
        if (eff === 'walk') { setView({ fov: Math.min(FOV_MAX, v.fov * 1.22) }); animateTo({ fov: v.fov }, 900, easeOut); }
        else if (eff === 'fly') { setView({ fov: Math.min(FOV_MAX, v.fov * 1.35) }); animateTo({ fov: v.fov }, 800, easeOut); }
        else if (eff === 'blur') { setView({ fov: Math.min(FOV_MAX, v.fov * 1.1) }); animateTo({ fov: v.fov }, 800, easeOut); }
        else if (eff === 'slide') { setView({ yaw: v.yaw + 22 * dir }); animateTo({ yaw: v.yaw }, 700, easeOut); }
        requestAnimationFrame(function () { requestAnimationFrame(function () {
          var st = snap.style;
          if (eff === 'walk') { st.transition = 'opacity .6s ease, transform .6s ease'; st.transform = 'scale(1.18)'; st.opacity = '0'; }
          else if (eff === 'fly') { st.transition = 'opacity .55s ease, transform .6s cubic-bezier(.4,0,.2,1), filter .6s ease'; st.transform = 'scale(2.2)'; st.filter = 'blur(6px)'; st.opacity = '0'; }
          else if (eff === 'fade') { st.transition = 'opacity .8s ease'; st.opacity = '0'; }
          else if (eff === 'blur') { st.transition = 'opacity .85s ease, filter .85s ease'; st.filter = 'blur(22px)'; st.opacity = '0'; }
          else if (eff === 'slide') { st.transition = 'opacity .65s ease, transform .65s cubic-bezier(.4,0,.2,1)'; st.transform = 'translateX(' + (-dir * 55) + '%)'; st.opacity = '0'; }
          else if (eff === 'black') { st.transition = 'none'; st.opacity = '0'; blk.style.transition = 'opacity .5s ease'; blk.style.opacity = '0'; }
        }); });
      }, function (err) { snap.style.opacity = '0'; blk.style.opacity = '0'; throw err; });
    }
    /* Prolazak kroz vrata/oznaku: okreni se ka tački (lon, lat na slici), pa prelaz u novu sobu (fn) */
    function travel(pt, effect, fn) {
      var eff = EFFECTS.indexOf(effect) >= 0 ? effect : 'walk';
      var w = panoToWorld(pt.lon, pt.lat), v = getView();
      var dyaw = wrapLon(w.yaw - v.yaw), dir = dyaw >= 0 ? 1 : -1;
      // pogled se okreće ka znaku samo lijevo-desno, a po visini se vrati u ravan pogled naprijed
      // (08.12.2026: ranije se spuštao ka strelici na podu, pa je prelaz izgledao kao pad u pod)
      var pitch = 0, pre;
      if (eff === 'none') pre = Promise.resolve();
      else if (eff === 'walk') pre = animateTo({ yaw: w.yaw, pitch: pitch, fov: Math.max(32, v.fov * 0.6) }, 560);
      else if (eff === 'aim') pre = animateTo({ yaw: w.yaw, pitch: Math.max(-75, Math.min(70, w.pitch)), fov: Math.max(FOV_MIN, v.fov * 0.5) }, 720);
      else if (eff === 'fly') pre = animateTo({ yaw: w.yaw, pitch: pitch, fov: Math.max(40, v.fov * 0.85) }, 380);
      else if (eff === 'slide') pre = Promise.resolve();
      else pre = animateTo({ yaw: w.yaw, pitch: pitch }, 380);
      return pre.then(function () { return transition(fn, { effect: eff, dir: dir }); });
    }

    // posmatraj veličinu
    // boja brenda / fontovi se promijenili → oznake se iscrtaju ponovo
    var live = function () { S.hotspots.forEach(function (h) { if (h._ico) h._ico.firstChild.lastChild._key = null; }); request(); };
    LIVE.push(live);
    var ro = window.ResizeObserver ? new ResizeObserver(resize) : null;
    if (ro) ro.observe(el); else window.addEventListener('resize', resize);
    resize();

    return {
      el: el,
      load: load, transition: transition, travel: travel,
      setView: setView, getView: getView, animateTo: animateTo, stopAnimation: stopAnim,
      prefetch: prefetch,
      setCorrection: setCorrection, getCorrection: function () { return { tilt: S.tilt, roll: S.roll, pan: S.pan }; },
      setHotspots: function (list) {
        var old = {}; S.hotspots.forEach(function (h) { old[h.id] = h; });
        S.hotspots = (list || []).map(function (h) {
          var o = old[h.id] || {};
          return { id: String(h.id), kind: h.kind || 'door', points: h.points || [], label: h.label || '', cls: h.cls || '',
                   icon: h.icon || 'info', color: h.color || 'orange', labelAlways: !!h.labelAlways, rot: h.rot || 0,
                   mount: h.mount || 'float', scale: h.scale || ({ s: 0.75, m: 1, l: 1.3 }[h.size] || 1), wall: h.wall || 0,
                   anim: h.anim || 'none', style: h.style || 'badge', opacity: h.opacity != null ? h.opacity : 1,
                   doorStyle: (h.kind || 'door') === 'door' && h.opacityH != null, opacityH: h.opacityH, edge: h.edge || 'hover',
                   sub: h.sub || '', action: h.action || 'scene', flip: h.flip == 2 ? 2 : !!h.flip, num: h.num || '',
                   _path: o._path, _lab: o._lab, _ico: o._ico };
        });
        request();
      },
      select: function (id) { S.selected = id == null ? null : String(id); request(); },
      setHandles: function (id) { S.handlesFor = id == null ? null : String(id); request(); },
      setDraft: function (d) { S.draft = d ? { points: d.points || [], cursor: null } : null; el.classList.toggle('draw', !!d); request(); },
      getDraft: function () { return S.draft ? S.draft.points.slice() : null; },
      setGrid: function (on) { S.grid = !!on; request(); },
      setEditMode: function (on) { el.classList.toggle('edit', !!on); },
      /* kompas: offset = smjer (stepeni od sjevera) kad je yaw 0; null = sakrij */
      setCompass: function (off) {
        S.compass = off == null || isNaN(off) ? null : +off;
        cmp.hidden = S.compass == null; request();
      },
      showInfo: function (o) {
        var old = el.querySelector('.ipv-card'); if (old) old.remove();
        if (!o) return;
        var c = document.createElement('div'); c.className = 'ipv-card' + (o.prem ? ' prem' : '');
        if (o.prem) setPalVars(c, premPal(o.color));
        var escH = function (x) { return String(x || '').replace(/[&<>"']/g, function (ch) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]; }); };
        c.innerHTML = '<button aria-label="Zatvori">×</button>' + (o.title ? '<h4>' + escH(o.title) + '</h4>' : '') +
          (o.text ? '<p>' + escH(o.text) + '</p>' : '') +
          (o.url ? '<a href="' + escH(o.url) + '" target="_blank" rel="noopener">' + escH(o.linkText || 'Otvori link') + ' ↗</a>' : '');
        c.querySelector('button').onclick = function () { c.remove(); };
        c.addEventListener('pointerdown', function (ev) { ev.stopPropagation(); });
        el.appendChild(c);
      },
      hideInfo: function () { var old = el.querySelector('.ipv-card'); if (old) old.remove(); },
      screenToPano: screenToPano, panoToWorld: panoToWorld,
      worldToPano: function (yaw, pitch) { var ll = lonLatOf(mtv(S.R, dirOf(yaw, pitch))); return { lon: ll[0], lat: ll[1] }; },
      on: function (name, fn) { (S.listeners[name] = S.listeners[name] || []).push(fn); },
      refresh: request, resize: resize,
      destroy: function () { if (ro) ro.disconnect(); cancelAnimationFrame(S.raf); if (S.mr) { mrFree(S.mr); S.mr = null; } el.innerHTML = ''; var i = LIVE.indexOf(live); if (i >= 0) LIVE.splice(i, 1); }
    };
  }

  /* Centar vrata (prosjek tačaka) — za zum prema vratima pri prelazu */
  function polygonCenter(points) {
    var s = [0, 0, 0];
    points.forEach(function (p) { var d = dirOf(p[0], p[1]); s[0] += d[0]; s[1] += d[1]; s[2] += d[2]; });
    var ll = lonLatOf(s); return { lon: ll[0], lat: ll[1] };
  }

  global.IgniPano = { create: create, polygonCenter: polygonCenter, wrap: wrapLon, FOV_DEF: FOV_DEF,
                      ICONS: ICONS, ANIM_ICONS: ANIM_ICONS, COLORS: COLORS, iconSvg: iconSvg, colorCss: colorCss, SHAPES: SHAPES, shapeSvg: shapeSvg,
                      /* premium (01.12.2026) */
                      RIC: RIC, PFLOOR: PFLOOR, PSTYLES: PSTYLES, PNEW: PNEW, FLIPS: FLIPS, PREM_C: PREM_C, premTile: premTile, premPal: premPal, setBrand: setBrand,
                      getBrand: function () { return BRAND; }, injectCss: injectCss,
                      /* pravac (yaw, pitch) → tačka na slici neke DRUGE panorame sa njenom ispravkom horizonta (09.12.2026, strelica nazad) */
                      worldToPanoOf: function (yaw, pitch, c) {
                        c = c || {}; var R = mul(mul(rotY(+c.pan || 0), rotX(+c.tilt || 0)), rotZ(+c.roll || 0)), ll = lonLatOf(mtv(R, dirOf(yaw, pitch)));
                        return { lon: ll[0], lat: ll[1] };
                      },
                      isPrem: function (h) { return !!(h && ((h.kind === 'floor' && PFLOOR[h.icon]) || (h.kind === 'icon' && PSTYLES[h.style]))); } };
})(window);
