/* Virtuelna tura IGNI — editor panorame (faza 3, 23.10.2026; oznake 23.10.2026)
   Vrata (crtanje, natpis, cilj, pomjeranje tačaka), oznake (strelice, strelica na podu, info, link),
   početni pogled, horizont, smjer na tlocrtu, Pregled.
   30.10.2026: smjer na tlocrtu se računa sam iz strelica (server, plan_src auto/manual; ručno ostaje kao opcija),
   kvačica „Strelica na Google mapi“ kod svake strelice koja vodi u drugu panoramu (podrazumijevano uključena).
   01.12.2026: PREMIUM oznake (9 animiranih strelica na podu, medaljon, kapsula, tabla, tačka, 23 ikone za restorane,
   premium boje + boja brenda ture); bočni bar preuređen: „＋ Strelica“ (jedan klik), „Dodaj…“ (Premium / Klasične / Prolaz),
   forma u sekcijama (Na klik · Natpis · Izgled · Položaj), „Napravi strelicu nazad“, „Isti izgled na sve strelice“. */
(function () {
  'use strict';
  var P = document.body.getAttribute('data-prefix');
  var TID = parseInt(document.body.getAttribute('data-tour-id'), 10);
  var SID0 = parseInt(document.body.getAttribute('data-scene-id'), 10);
  var $ = function (id) { return document.getElementById(id); };
  var GRID_W = 1600, GRID_H = 1000;
  var BIG = window.innerWidth >= 900 && !(window.matchMedia && matchMedia('(pointer:coarse)').matches);

  // ───────── pomoćno ─────────
  function api(method, path, body) {
    var opt = { method: method, credentials: 'same-origin', headers: { 'X-Tura': '1' } };
    if (body !== undefined) { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body); }
    return fetch(P + '/api' + path, opt).then(function (r) {
      if (r.status === 401) { location.href = P + '/login'; return new Promise(function () {}); }
      return r.json().catch(function () { return { ok: false, error: 'Greška servera (' + r.status + ').' }; });
    }, function () { return { ok: false, error: 'Nema veze sa serverom.' }; });
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  var toastT;
  function toast(msg, kind, act) {
    var t = $('toast'); t.textContent = msg; t.className = 'toast show ' + (kind || 'ok');
    if (act) {                                       // dugme u poruci (npr. „Idi i provjeri“)
      var b = document.createElement('button'); b.type = 'button'; b.className = 'toast-act'; b.textContent = act.txt;
      b.onclick = function () { t.className = 'toast ' + (kind || 'ok'); act.fn(); };
      t.appendChild(document.createTextNode(' ')); t.appendChild(b);
    }
    clearTimeout(toastT); toastT = setTimeout(function () { t.className = 'toast ' + (kind || 'ok'); }, act ? 7000 : 2600);
  }
  function r1(x) { return Math.round(x * 10) / 10; }

  // modal (samo potvrde)
  var modalSubmit = null, CANCEL_TXT = $('mCancel').textContent;
  function confirmBox(title, sub, okText, fn) {
    $('mTitle').textContent = title; $('mSub').textContent = sub || ''; $('mSub').hidden = !sub;
    $('mBody').innerHTML = ''; $('mErr').hidden = true;
    $('mOk').textContent = okText; $('mOk').className = 'btn danger'; $('mOk').disabled = false;
    modalSubmit = fn; $('modalBack').hidden = false; setTimeout(function () { $('mOk').focus(); }, 30);
  }
  // pitanje sa Da / Ne (dugme nije crveno) — 09.12.2026
  function askBox(title, sub, okText, noText, fn) {
    confirmBox(title, sub, okText, fn);
    $('mOk').className = 'btn primary'; $('mCancel').textContent = noText || 'Ne';
  }
  function closeModal() { $('modalBack').hidden = true; modalSubmit = null; $('mCancel').textContent = CANCEL_TXT; }
  $('mCancel').onclick = closeModal;
  $('modalBack').addEventListener('mousedown', function (e) { if (e.target === $('modalBack')) closeModal(); });
  $('modal').addEventListener('submit', function (e) {
    e.preventDefault(); if (!modalSubmit) return; $('mOk').disabled = true;
    Promise.resolve(modalSubmit()).then(function (res) {
      if (res === true) closeModal(); else { if (typeof res === 'string') { $('mErr').textContent = res; $('mErr').hidden = false; } $('mOk').disabled = false; }
    });
  });

  // ───────── stanje ─────────
  var T = null;            // cijela tura (etaže, panorame, vrata)
  var cur = null;          // trenutna panorama
  var mode = 'edit';       // edit | preview
  var sel = null;          // izabrana vrata (id)
  var drawing = null;      // { points: [], redrawId?, pendingTarget? }
  var pendingBack = null;  // nakon prelaza: napravi povratna vrata prema ovoj panorami
  var placing = null;      // { kind: 'icon'|'floor', icon } — čeka klik u panorami

  // ───────── katalog oznaka ─────────
  var SH_ARROWS = ['arrow', 'nav', 'chevron', 'chev2', 'chev3', 'turn-l', 'turn-r', 'uturn', 'stairs-s', 'steps'];
  var SH_SHAPES = ['disc', 'ring', 'target-s', 'dot-s', 'diamond', 'hex', 'plus-s', 'star-s', 'info-s', 'pin-s', 'play-s', 'warn-s', 'home-s', 'door-s'];
  var pre = function (a) { return a.map(function (x) { return 's:' + x; }); };
  var AN_ICONS = ['a-house', 'a-hotel', 'a-bed', 'a-shower', 'a-kitchen', 'a-bath', 'a-sofa', 'a-door', 'a-elevator', 'a-food',
                  'a-coffee', 'a-pool', 'a-gym', 'a-sun', 'a-parking', 'a-wifi', 'a-tv', 'a-bell', 'a-info', 'a-star'];
  var AN_COLOR = { 'a-house': 'orange', 'a-hotel': 'blue', 'a-bed': 'purple', 'a-shower': 'blue', 'a-kitchen': 'red', 'a-bath': 'blue',
                   'a-sofa': 'green', 'a-door': 'orange', 'a-elevator': 'dark', 'a-food': 'red', 'a-coffee': 'orange', 'a-pool': 'blue',
                   'a-gym': 'dark', 'a-sun': 'yellow', 'a-parking': 'blue', 'a-wifi': 'green', 'a-tv': 'dark', 'a-bell': 'yellow',
                   'a-info': 'orange', 'a-star': 'yellow' };
  var AN_NAV = ['a-house', 'a-hotel', 'a-bed', 'a-shower', 'a-kitchen', 'a-bath', 'a-sofa', 'a-door', 'a-elevator', 'a-food', 'a-pool', 'a-gym', 'a-sun'];
  var MK_GROUPS = {
    mkGridAnim: AN_ICONS,
    mkGridSArrows: pre(SH_ARROWS),
    mkGridSShapes: pre(SH_SHAPES),
    mkGridArrows: ['arrow-up', 'arrow-ur', 'arrow-right', 'arrow-down', 'arrow-left', 'arrow-ul', 'chevron-up', 'chevrons-up', 'stairs-up', 'stairs-down'],
    mkGridDots: ['dot', 'circle', 'target', 'info', 'plus', 'question', 'star', 'warning', 'pin', 'enter'],
    mkGridRooms: ['home', 'bed', 'sofa', 'kitchen', 'bath', 'car', 'tree'],
    mkGridMedia: ['camera', 'play', 'link', 'eye']
  };
  var MK_NAME = {
    's:arrow': 'Strelica (Street View)', 's:nav': 'Navigaciona strelica', 's:chevron': 'Šiljak (Google)', 's:chev2': 'Dupli šiljak',
    's:chev3': 'Trostruki šiljak (teče)', 's:turn-l': 'Skretanje lijevo', 's:turn-r': 'Skretanje desno', 's:uturn': 'Polukružno',
    's:stairs-s': 'Stepenice', 's:steps': 'Stope', 's:disc': 'Disk (Matterport)', 's:ring': 'Prsten', 's:target-s': 'Meta',
    's:dot-s': 'Tačka', 's:diamond': 'Romb', 's:hex': 'Šestougao', 's:plus-s': 'Plus', 's:star-s': 'Zvijezda', 's:info-s': 'Info',
    's:pin-s': 'Lokacija', 's:play-s': 'Video', 's:warn-s': 'Upozorenje', 's:home-s': 'Kuća', 's:door-s': 'Vrata',
    'floor': 'Strelica (Street View)',
    'a-house': 'Kuća (dim iz dimnjaka)', 'a-hotel': 'Hotel (svjetla u prozorima)', 'a-bed': 'Spavaća soba (z z z)', 'a-shower': 'Kupatilo — tuš (kapi)',
    'a-kitchen': 'Kuhinja — šerpa (para)', 'a-bath': 'Kada (mjehurići)', 'a-sofa': 'Dnevna soba', 'a-door': 'Vrata (otvaraju se)',
    'a-elevator': 'Lift', 'a-food': 'Restoran', 'a-coffee': 'Kafa / bar (para)', 'a-pool': 'Bazen (talasi)', 'a-gym': 'Teretana',
    'a-sun': 'Terasa / balkon (sunce)', 'a-parking': 'Parking', 'a-wifi': 'WiFi', 'a-tv': 'TV', 'a-bell': 'Recepcija (zvono)',
    'a-info': 'Info (animirano)', 'a-star': 'Zvijezda (svjetluca)', 'arrow-up': 'Strelica naprijed', 'arrow-ur': 'Strelica dijagonalno desno',
    'arrow-right': 'Strelica desno', 'arrow-down': 'Strelica nazad', 'arrow-left': 'Strelica lijevo', 'arrow-ul': 'Strelica dijagonalno lijevo',
    'chevron-up': 'Šiljak', 'chevrons-up': 'Duple strelice', 'stairs-up': 'Stepenice gore', 'stairs-down': 'Stepenice dolje',
    'dot': 'Pulsirajuća tačka', 'circle': 'Krug na podu — idi ovdje', 'target': 'Meta', 'info': 'Info', 'plus': 'Plus',
    'question': 'Upitnik', 'star': 'Zvijezda', 'warning': 'Upozorenje', 'pin': 'Lokacija', 'enter': 'Ulaz / vrata',
    'home': 'Kuća', 'bed': 'Spavaća soba', 'sofa': 'Dnevna soba', 'kitchen': 'Kuhinja', 'bath': 'Kupatilo', 'car': 'Garaža / parking',
    'tree': 'Dvorište / balkon', 'camera': 'Fotografija', 'play': 'Video', 'link': 'Link', 'eye': 'Pogledaj'
  };
  // ───────── PREMIUM katalog (01.12.2026) ─────────
  var PF = ['p-aura', 'p-komet', 'p-kaskada', 'p-orbita', 'p-staza', 'p-linija', 'p-krug', 'p-skret', 'p-skret-l'];
  var PF_NAME = { 'p-aura': 'Aura', 'p-komet': 'Komet', 'p-kaskada': 'Kaskada', 'p-orbita': 'Orbita', 'p-staza': 'Staza',
                  'p-linija': 'Linija', 'p-krug': 'Stani ovdje', 'p-skret': 'Skretanje desno', 'p-skret-l': 'Skretanje lijevo' };
  var PS = ['p-med', 'p-pill', 'p-plq', 'p-dot'];
  var PS_NAME = { 'p-med': 'Medaljon', 'p-pill': 'Staklena kapsula', 'p-plq': 'Tabla na zidu', 'p-dot': 'Tačka sa karticom' };
  var PS_DESC = { 'p-med': 'ikona + natpis', 'p-pill': 'naziv + strelica', 'p-plq': 'kao mesingana tabla', 'p-dot': 'na klik kartica' };
  var PS_PLURAL = { 'p-med': 'medaljone', 'p-pill': 'kapsule', 'p-plq': 'table', 'p-dot': 'tačke' };
  var PS_ICON = { 'p-med': 'r-vino', 'p-pill': 'r-terasa', 'p-plq': 'r-kuhinja', 'p-dot': 'r-info' };
  // drugi premium set natpisa (08.12.2026): [ključ, naziv, opis, ikona, množina, primjer natpisa]
  var PS2 = [['p-post', 'Putokaz', 'tabla sa šiljkom', 'r-terasa', 'putokaze', 'Terasa'],
             ['p-arch', 'Luk', 'uska lučna tabla', 'r-vino', 'lukove', 'Vinoteka'],
             ['p-label', 'Vinska etiketa', 'papirna etiketa', 'r-vino', 'etikete', 'Podrum'],
             ['p-neon', 'Neon', 'svijetleća slova', 'r-bar', 'neone', 'Bar'],
             ['p-flag', 'Zastavica na nosaču', 'visi sa zida', 'r-kafa', 'zastavice', 'Kafe'],
             ['p-chalk', 'Tabla sa kredom', 'kao meni dana', 'r-meni', 'table sa kredom', 'Meni dana'],
             ['p-line', 'Oznaka sa linijom', 'tačka i linija', 'r-pogled', 'oznake sa linijom', 'Pogled'],
             ['p-ribbon', 'Medaljon sa trakom', 'svečano', 'r-proslava', 'medaljone sa trakom', 'Proslave'],
             ['p-num', 'Tabla sa brojem', 'broj stola ili sale', 'r-vip', 'table sa brojem', 'Separe'],
             ['p-stamp', 'Pečat', 'tekst ukrug', 'r-restoran', 'pečate', 'Restoran'],
             ['p-totem', 'Totem', 'uska uspravna', 'r-wc', 'toteme', 'Toalet'],
             ['p-card', 'Kartica', 'svijetla, najčitljivija', 'r-kuhinja', 'kartice', 'Kuhinja'],
             ['p-dist', 'Kapsula sa razdaljinom', 'i koliko metara', 'r-parking', 'kapsule sa razdaljinom', 'Parking'],
             ['p-oval', 'Ovalna plaketa', 'klasična, hotelska', 'r-recepcija', 'plakete', 'Recepcija'],
             ['p-text', 'Samo slova', 'bez table', 'r-terasa', 'natpise samo slovima', 'Terasa'],
             ['p-deco', 'Art-deco tabla', 'ukrasi u uglovima', 'r-muzika', 'art-deco table', 'Živa muzika']];
  var PS_DEMO = { 'p-med': '', 'p-pill': 'Terasa', 'p-plq': 'Chef’s table', 'p-dot': '' };
  PS2.forEach(function (r) { PS.push(r[0]); PS_NAME[r[0]] = r[1]; PS_DESC[r[0]] = r[2]; PS_ICON[r[0]] = r[3]; PS_PLURAL[r[0]] = r[4]; PS_DEMO[r[0]] = r[5]; });
  function isNewSign(st) { return !!(IgniPano.PNEW && IgniPano.PNEW[st]); }
  function hasDir(st) { return !!(IgniPano.FLIPS && IgniPano.FLIPS[st]); }
  // sličice natpisa različitih veličina: smanji svaku tako da stane u svoje polje
  function fitTiles(root) {
    if (!root) return;
    Array.prototype.forEach.call(root.querySelectorAll('.ipz-tile.fit'), function (t) {
      var box = t.parentNode, w = t.offsetWidth, hh = t.offsetHeight;
      if (!w || !hh || !box.clientWidth) return;
      var k = Math.min((box.clientWidth - 6) / w, (box.clientHeight - 4) / hh, 0.9);
      t.style.setProperty('--k', k.toFixed(3));
    });
  }
  function fitTile(html) { return html.replace('<span class="ipz-tile s ', '<span class="ipz-tile s fit '); }
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { fitTiles(document); });
  var CL_STYLES = [['badge', 'Pun krug'], ['ring', 'Prsten'], ['bare', 'Samo znak']];
  var RIC_NAME = { 'r-restoran': 'Restoran', 'r-vino': 'Vino', 'r-bar': 'Bar', 'r-kafa': 'Kafa', 'r-terasa': 'Terasa', 'r-kuhinja': 'Kuhinja',
                   'r-vip': 'Privatna sala', 'r-wc': 'Toalet', 'r-wc-m': 'Muški toalet', 'r-wc-z': 'Ženski toalet', 'r-recepcija': 'Recepcija', 'r-meni': 'Meni', 'r-djeca': 'Dječiji kutak',
                   'r-parking': 'Parking', 'r-ulaz': 'Ulaz', 'r-izlaz': 'Izlaz', 'r-lift': 'Lift', 'r-stepenice': 'Stepenice', 'r-info': 'Info',
                   'r-muzika': 'Živa muzika', 'r-proslava': 'Proslave', 'r-rostilj': 'Roštilj', 'r-desert': 'Deserti', 'r-pogled': 'Pogled', 'r-wifi': 'WiFi', 'r-dron': 'Dron' };
  var RICS = Object.keys(RIC_NAME);
  var PREM_LINE = ['arrow-up', 'arrow-right', 'arrow-left', 'stairs-up', 'stairs-down', 'home', 'bed', 'sofa', 'bath', 'camera', 'play', 'pin', 'star', 'eye', 'link'];
  var A2R = { 'a-food': 'r-restoran', 'a-coffee': 'r-kafa', 'a-elevator': 'r-lift', 'a-parking': 'r-parking', 'a-wifi': 'r-wifi', 'a-info': 'r-info',
              'a-sun': 'r-terasa', 'a-kitchen': 'r-kuhinja', 'a-bell': 'r-recepcija', 'a-door': 'r-ulaz', 'a-house': 'home', 'a-bed': 'bed',
              'a-sofa': 'sofa', 'a-bath': 'bath', 'a-shower': 'bath', 'a-star': 'star' };
  var PREM_COLORS = [['gold', 'Zlatna'], ['white', 'Bijela'], ['graphite', 'Grafit'], ['voli', 'VOLI crvena'], ['bordo', 'Bordo'],
                     ['copper', 'Bakar'], ['rose', 'Rose gold'], ['emerald', 'Smaragd'], ['navy', 'Teget'], ['sage', 'Maslina']];
  var COLOR_NAME = {}; PREM_COLORS.forEach(function (c) { COLOR_NAME[c[0]] = c[1]; });
  PF.forEach(function (k) { MK_NAME['s:' + k] = PF_NAME[k]; });
  PS.forEach(function (k) { MK_NAME['z:' + k] = PS_NAME[k]; });
  function isPrem(h) { return IgniPano.isPrem(h); }
  // zapamćeno: zadnja strelica i boja (za „＋ Strelica“ i nove premium oznake)
  var LS = function (k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (x) { /* */ } return null; };
  var lastArrow = LS('igni_mk_arrow'); if (PF.indexOf(lastArrow) < 0) lastArrow = 'p-aura';
  var newColor = LS('igni_mk_col') || '';
  function brandHex() { return T && T.ui && T.ui.brand ? T.ui.brand : null; }
  function defColor() {
    if (newColor && (newColor === 'brand' ? brandHex() : true)) return newColor;
    return brandHex() ? 'brand' : 'gold';
  }

  // početna podešavanja po vrsti znaka (sve se poslije može promijeniti)
  var NAV_ICONS = ['arrow-up', 'arrow-ur', 'arrow-right', 'arrow-down', 'arrow-left', 'arrow-ul', 'chevron-up', 'chevrons-up', 'stairs-up',
                   'stairs-down', 'circle', 'enter', 'home', 'bed', 'sofa', 'kitchen', 'bath', 'car', 'tree'];
  function mkDefaults(ic) {
    if (ic === 'floor') ic = 's:arrow';
    if (ic.indexOf('s:p-') === 0)                    // premium strelica na podu
      return { kind: 'floor', icon: ic.slice(2), action: 'scene', color: defColor(), style: 'bare', mount: 'floor', anim: 'none' };
    if (ic.indexOf('z:') === 0) {                     // premium natpis
      var ps = ic.slice(2);
      return { kind: 'icon', icon: PS_ICON[ps] || 'r-info', style: ps, color: defColor(), anim: 'none',
               action: ps === 'p-dot' || ps === 'p-plq' ? 'info' : 'scene', mount: ps === 'p-plq' ? 'wall' : 'float',
               label_always: ps === 'p-med' };
    }
    if (ic.indexOf('s:') === 0) {
      var nm = ic.slice(2), nav = SH_ARROWS.indexOf(nm) >= 0 || ['disc', 'ring', 'target-s', 'home-s', 'door-s'].indexOf(nm) >= 0;
      var upright = ['info-s', 'pin-s', 'play-s', 'warn-s', 'star-s'].indexOf(nm) >= 0;
      var sd = { kind: 'floor', icon: nm, action: nav ? 'scene' : 'info', color: nav ? 'white' : 'orange', style: 'bare',
                 mount: upright ? 'float' : 'floor', anim: 'none' };
      if (nm === 'chev2' || nm === 'chev3') sd.anim = 'flow';
      if (nm === 'target-s' || nm === 'ring') sd.anim = 'ripple';
      if (nm === 'dot-s') sd.anim = 'pulse';
      return sd;
    }
    var d = { kind: 'icon', icon: ic, action: NAV_ICONS.indexOf(ic) >= 0 ? 'scene' : 'info', color: 'orange', style: 'badge', mount: 'float', anim: 'none' };
    if (d.action === 'scene') d.color = 'dark';
    if (ic === 'dot') d.anim = 'pulse';
    if (ic.indexOf('a-') === 0) {
      d.action = AN_NAV.indexOf(ic) >= 0 ? 'scene' : 'info';
      d.color = AN_COLOR[ic] || 'orange'; d.anim = 'hop'; d.style = 'badge';
    }
    if (ic === 'target') { d.style = 'ring'; d.anim = 'ripple'; }
    if (ic === 'circle') { d.style = 'ring'; d.color = 'white'; d.mount = 'floor'; d.anim = 'ripple'; }
    return d;
  }
  var MK_COLORS = [['orange', 'Narandžasta'], ['white', 'Bijela'], ['dark', 'Tamna'], ['blue', 'Plava'], ['green', 'Zelena'],
                   ['red', 'Crvena'], ['yellow', 'Žuta'], ['purple', 'Ljubičasta']];
  function mkBadge(icon, color, style, cls) {
    if (icon === 'floor' || icon === '_floor') icon = 's:arrow';
    if (icon.indexOf('s:') === 0) return '<span class="mk-b floor' + (cls ? ' ' + cls : '') + '">' + IgniPano.shapeSvg(icon.slice(2), color || 'white') + '</span>';
    style = style || 'badge';
    var c = IgniPano.colorCss(color);
    var st = style === 'badge' ? 'background:' + c : (style === 'ring' ? 'border-color:' + (color === 'dark' ? '#888' : c) : '');
    return '<span class="mk-b s-' + style + (cls ? ' ' + cls : '') + '" style="' + st + '">' + IgniPano.iconSvg(icon, color, style) + '</span>';
  }
  // sličica oznake (lista, zaglavlje forme)
  function hsBadge(h, cls) {
    if (isPrem(h)) {
      var t = h.kind === 'floor' ? IgniPano.premTile('floor', h.icon, h.color)
        : IgniPano.premTile('sign', h.style === 'p-dot' ? 'p-dot' : 'p-med', h.color, { icon: h.icon });
      return '<span class="mk-b prem' + (h.kind === 'floor' ? ' pf' : ' psg') + (cls ? ' ' + cls : '') + '">' + t + '</span>';
    }
    return mkBadge(mkKey(h), h.color, h.style, cls);
  }
  function mkTile(icon, color, style, on) {
    return '<button type="button" class="mk-tile' + (icon.indexOf('s:') === 0 ? ' floor' : '') + (on ? ' on' : '') + '" data-ic="' + icon +
      '" title="' + esc(MK_NAME[icon] || icon) + '">' + mkBadge(icon, color, style) + '</button>';
  }
  function isMk(h) { return h && h.kind && h.kind !== 'door'; }
  function hsBroken(h) {
    var a = isMk(h) ? (h.action || 'scene') : 'scene';
    if (a === 'scene') return !h.target_id;
    if (a === 'url') return !h.url;
    return false;
  }
  function hsCenter(h) { return isMk(h) ? { lon: h.points[0][0], lat: h.points[0][1] } : IgniPano.polygonCenter(h.points); }
  function mkName(h) {
    if (h.kind === 'icon' && PS_NAME[h.style]) return PS_NAME[h.style];
    return MK_NAME[h.kind === 'floor' ? 's:' + h.icon : h.icon] || 'Oznaka';
  }
  function mkKey(h) { return h.kind === 'floor' ? 's:' + (h.icon || 'arrow') : h.icon; }
  function mkMount(h) { return h.mount || (h.kind === 'floor' ? 'floor' : 'float'); }

  var V = IgniPano.create($('pv'));
  V.setEditMode(true);

  function scene(id) { for (var i = 0; i < T.scenes.length; i++) if (T.scenes[i].id === id) return T.scenes[i]; return null; }
  function floor(id) { for (var i = 0; i < T.floors.length; i++) if (T.floors[i].id === id) return T.floors[i]; return null; }
  function doorsOf(sid) { return T.hotspots.filter(function (h) { return h.scene_id === sid; }); }
  function door(id) { for (var i = 0; i < T.hotspots.length; i++) if (T.hotspots[i].id === id) return T.hotspots[i]; return null; }
  // smjer na tlocrtu računa server iz strelica — posle svake promjene strelice ovdje se osvježi (kompas, mini-plan)
  function applyPo(d) {
    if (!d || !d.po || !T) return;
    T.scenes.forEach(function (s) {
      var p = d.po[s.id]; if (!p) return;
      s.plan_offset = p.plan_offset; s.plan_src = p.plan_src; s.plan_auto = p.plan_auto;
    });
    if (cur) { updateCompass(); drawMiniPlan(); drawEdMap(); }
  }
  function onGoogle(h) { return h.gsv !== false; }
  function startView(s) {
    return { yaw: s.view_yaw != null ? s.view_yaw : 0, pitch: s.view_pitch != null ? s.view_pitch : 0, fov: s.view_fov || IgniPano.FOV_DEF };
  }
  function orderedScenes() {
    var out = [];
    T.floors.forEach(function (f) { T.scenes.forEach(function (s) { if (s.floor_id === f.id) out.push(s); }); });
    return out;
  }

  // ───────── učitavanje ─────────
  function loadTour() {
    return api('GET', '/tours/' + TID).then(function (d) {
      if (!d.ok) { toast(d.error, 'err'); return; }
      T = d.tour;
    });
  }
  function effect() { return (T && T.transition) || 'walk'; }
  // via: false = odmah · true = prelaz (lista, mapa, etaže) · {pt} = prolazak kroz vrata/oznaku u toj tački
  // ───────── Slika za link (og:image) — 14.12.2026. Imena bez „share“: blokatori reklama ih kriju/blokiraju. ─────────
  function renderShare() {
    var sh = T.share, sc = sh ? scene(sh.scene_id) : null;
    $('lnkDel').hidden = !sh;
    $('lnkPrev').innerHTML = sh && sc ? '<img src="' + esc(sc.web.replace(/web\.jpg$/, sh.file)) + '" alt="Slika za link">' : '';
    $('lnkPrev').hidden = !sh;
    $('lnkInfo').textContent = !sh ? 'Sada: automatski isječak iz sredine početne panorame.' :
      (sc && sc !== cur ? 'Iz panorame „' + sc.name + '“. ' : '') + 'Ovo se vidi kad pošalješ link ture.';
  }
  $('lnkSet').onclick = function () {
    var b = this, v = V.getView(); if (!cur) return;
    b.disabled = true; var t0 = b.textContent; b.textContent = 'Pravim sliku…';
    api('POST', '/tours/' + TID + '/linkimg', { scene_id: cur.id, yaw: v.yaw, pitch: v.pitch, fov: v.fov }).then(function (d) {
      b.disabled = false; b.textContent = t0;
      if (!d.ok) return toast(d.error || 'Greška.', 'err');
      T.share = d.share; renderShare();
      toast('Slika za link je postavljena. Viber/WhatsApp je pokazuju za novo poslate linkove.');
    });
  };
  $('lnkDel').onclick = function () {
    api('DELETE', '/tours/' + TID + '/linkimg').then(function (d) {
      if (!d.ok) return toast(d.error || 'Greška.', 'err');
      T.share = null; renderShare(); toast('Vraćena je automatska slika za link.');
    });
  };

  function openScene(id, view, viaTransition) {
    var s = scene(id); if (!s) return Promise.resolve();
    var go = function () {
      cur = s; sel = null; COPIED = {}; cancelDraw(true); cancelPlace(true);
      V.setHandles(null); V.select(null); V.setHotspots([]); V.hideInfo();
      updateCompass(s);
      renderHeader(); renderDoors(); renderView(); renderHorizon(); drawMiniPlan(); drawEdMap(); renderShare();
      history.replaceState(null, '', P + '/panel/tura/' + TID + '/scena/' + s.id);
      return V.load({ low: s.mob, high: BIG ? s.web : s.mob, full: BIG ? s.full : null, mr: s.mr }, { correction: { tilt: s.tilt || 0, roll: s.roll || 0 }, view: view || startView(s) })
        .then(function () { refreshHotspots(); preloadNeighbours(s); })
        .catch(function () { toast('Slika se ne može učitati.', 'err'); });
    };
    // pločice: dok traje okretanje ka strelici, već se skidaju oštre pločice nove panorame za pogled u kom stižeš
    if (viaTransition && s.mr && V.prefetch) V.prefetch(s.mr, view || startView(s), { tilt: s.tilt || 0, roll: s.roll || 0 });
    if (viaTransition && viaTransition.pt) return V.travel(viaTransition.pt, viaTransition.eff || effect(), go);
    return viaTransition ? V.transition(go, { effect: effect() }) : go();
  }

  function updateCompass(s) {
    s = s || cur; if (!s) return;
    var f = floor(s.floor_id);
    V.setCompass(s.plan_offset != null && f && f.north != null ? s.plan_offset - f.north : null);
  }
  // susjedne sobe učitaj unaprijed — prelaz je onda trenutan
  function preloadNeighbours(s) {
    T.hotspots.forEach(function (h) {
      if (h.scene_id !== s.id || !h.target_id) return;
      var t = scene(h.target_id); if (!t) return;
      if (t.mr && V.prefetch) V.prefetch(t.mr);          // samo mala slika (oko 150 KB)
      else { var im = new Image(); im.src = t.mob; }
    });
  }

  // ───────── efekat prelaza (za cijelu turu) ─────────
  var TR_NAME = { walk: 'Hod naprijed', aim: 'Let naprijed (ka oznaci)', fly: 'Uletanje', fade: 'Pretapanje', black: 'Kroz crno', blur: 'Zamućenje', slide: 'Klizanje', none: 'Bez efekta' };
  $('trSel').onchange = function () {
    var v = this.value;
    api('PUT', '/tours/' + TID, { transition: v }).then(function (d) {
      if (!d.ok) return toast(d.error, 'err');
      T.transition = v;
      toast('Prelaz za cijelu turu: ' + TR_NAME[v] + '. Probaj u „Pregled“ klikom na vrata.');
      trOpts();
    });
  };
  // „Kao u turi (…)“ u formama strelica pokazuje šta je trenutno za turu
  function trOpts() {
    ['mkTrans', 'dTrans'].forEach(function (id) {
      var o = $(id) && $(id).querySelector('option[value=""]');
      if (o) o.textContent = 'Kao u turi (' + (TR_NAME[T.transition || 'walk'] || 'Hod naprijed') + ')';
    });
  }
  // okretanje kamere kod klijenta (za cijelu turu)
  var TURN_NAME = { off: 'isključeno', slow: 'sporo', mid: 'srednje', fast: 'brzo' };
  $('turnSel').onchange = function () {
    var v = this.value;
    api('PUT', '/tours/' + TID, { turn: v }).then(function (d) {
      if (!d.ok) return toast(d.error, 'err');
      T.turn = v; if (cur) renderView();
      toast(v === 'off' ? 'Okretanje kamere je isključeno.' : 'Okretanje kamere: ' + TURN_NAME[v] + '. Vidi se u „Pregled“ i u javnoj turi (u Uređivanju se kamera ne okreće sama).');
    });
  };

  // ───────── mapa u panorami (kao kod klijenta) ─────────
  var mmImg = new Image(), mmImgUrl = null, mmBox = null, mmHidden = false;
  try { mmHidden = localStorage.getItem('igni_ed_mm') === '0'; } catch (x) { /* */ }
  mmImg.onload = function () { drawEdMap(); };
  function rr(ctx, x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function isNavHs(h) { return !h.kind || h.kind === 'door' || (h.action || 'scene') === 'scene'; }
  function drawEdMap() {
    if (!cur || !T) return;
    var f = floor(cur.floor_id);
    var placed = T.scenes.filter(function (s) { return s.floor_id === cur.floor_id && s.x != null; });
    var show = placed.length >= 2 || (f && f.plan_url && placed.length);
    $('edMm').hidden = !show || mmHidden; $('edMmOpen').hidden = !show || !mmHidden;
    if (!show || mmHidden) return;
    $('edMmT').textContent = (T.floors.length > 1 && f ? f.name : 'Mapa') + ' · klikni tačku';
    var cv = $('edMmC'), W = $('edMm').clientWidth || 250;
    var pw = f && f.plan_url ? f.plan_w : GRID_W, ph = f && f.plan_url ? f.plan_h : Math.round(GRID_W * (f.area_h || 25) / (f.area_w || 40));
    var H = Math.round(Math.min(190, W * ph / pw)), dpr = window.devicePixelRatio || 1;
    cv.width = W * dpr; cv.height = H * dpr; cv.style.width = W + 'px'; cv.style.height = H + 'px';
    var ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
    var pad = 8, sc = Math.min((W - pad * 2) / pw, (H - pad * 2) / ph), bw = pw * sc, bh = ph * sc, ox = (W - bw) / 2, oy = (H - bh) / 2;
    mmBox = { ox: ox, oy: oy, bw: bw, bh: bh };
    if (f && f.plan_url) {
      if (mmImgUrl !== f.plan_url) { mmImgUrl = f.plan_url; mmImg.src = f.plan_url; }
      ctx.fillStyle = 'rgba(255,255,255,.92)'; rr(ctx, ox, oy, bw, bh, 6); ctx.fill();
      if (mmImg.complete && mmImg.naturalWidth) { ctx.save(); rr(ctx, ox, oy, bw, bh, 6); ctx.clip(); ctx.drawImage(mmImg, ox, oy, bw, bh); ctx.restore(); }
    } else {
      ctx.strokeStyle = 'rgba(255,255,255,.06)'; ctx.lineWidth = 1;
      for (var gx = 0; gx <= pw; gx += 200) { ctx.beginPath(); ctx.moveTo(ox + gx * sc, oy); ctx.lineTo(ox + gx * sc, oy + bh); ctx.stroke(); }
      for (var gy = 0; gy <= ph; gy += 200) { ctx.beginPath(); ctx.moveTo(ox, oy + gy * sc); ctx.lineTo(ox + bw, oy + gy * sc); ctx.stroke(); }
    }
    ctx.strokeStyle = f && f.plan_url ? 'rgba(255,122,46,.75)' : 'rgba(255,179,107,.6)'; ctx.lineWidth = 2;
    T.hotspots.forEach(function (h) {
      var a = scene(h.scene_id), b = isNavHs(h) && h.target_id ? scene(h.target_id) : null;
      if (!a || !b || a.floor_id !== cur.floor_id || b.floor_id !== cur.floor_id || a.x == null || b.x == null) return;
      ctx.beginPath(); ctx.moveTo(ox + a.x * bw, oy + a.y * bh); ctx.lineTo(ox + b.x * bw, oy + b.y * bh); ctx.stroke();
    });
    if (cur.x != null && cur.plan_offset != null) {
      var v = V.getView(), ang = (v.yaw + cur.plan_offset) * Math.PI / 180, half = Math.min(60, v.fov * 0.75) * Math.PI / 360, R = 40;
      var cx = ox + cur.x * bw, cy = oy + cur.y * bh;
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, R, ang - half - Math.PI / 2, ang + half - Math.PI / 2); ctx.closePath();
      var gr = ctx.createRadialGradient(cx, cy, 2, cx, cy, R);
      gr.addColorStop(0, 'rgba(255,122,46,.6)'); gr.addColorStop(1, 'rgba(255,122,46,0)');
      ctx.fillStyle = gr; ctx.fill();
    }
    placed.forEach(function (s) {
      var x = ox + s.x * bw, y = oy + s.y * bh, on = s.id === cur.id;
      ctx.beginPath(); ctx.arc(x, y, on ? 7 : 5, 0, Math.PI * 2);
      ctx.fillStyle = on ? '#ff7a2e' : '#1d232c'; ctx.fill();
      ctx.lineWidth = on ? 2.5 : 2; ctx.strokeStyle = on ? '#fff' : '#ff9a5c'; ctx.stroke();
    });
  }
  $('edMmC').addEventListener('click', function (e) {
    if (!mmBox || !cur) return;
    var r = this.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top, best = null, bd = 18;
    T.scenes.forEach(function (s) {
      if (s.floor_id !== cur.floor_id || s.x == null) return;
      var d = Math.hypot(mmBox.ox + s.x * mmBox.bw - mx, mmBox.oy + s.y * mmBox.bh - my);
      if (d < bd) { bd = d; best = s; }
    });
    if (best && best.id !== cur.id) openScene(best.id, null, true);
  });
  $('edMmC').addEventListener('mousemove', function (e) {
    if (!mmBox || !cur) return;
    var r = this.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top, hit = null;
    T.scenes.forEach(function (s) {
      if (s.floor_id !== cur.floor_id || s.x == null) return;
      if (Math.hypot(mmBox.ox + s.x * mmBox.bw - mx, mmBox.oy + s.y * mmBox.bh - my) < 18) hit = s;
    });
    this.title = hit ? hit.name : '';
  });
  $('edMmX').onclick = function () { mmHidden = true; try { localStorage.setItem('igni_ed_mm', '0'); } catch (x) { /* */ } drawEdMap(); };
  $('edMmOpen').onclick = function () { mmHidden = false; try { localStorage.setItem('igni_ed_mm', '1'); } catch (x) { /* */ } drawEdMap(); };
  window.addEventListener('resize', function () { drawEdMap(); });

  // ───────── preimenovanje panorame (klik na naziv gore) ─────────
  function startRename() {
    if (!cur) return;
    var inp = $('sNameIn');
    inp.value = cur.name; inp.hidden = false; $('sName').hidden = true; $('sRename').hidden = true;
    inp.focus(); inp.select();
  }
  function endRename(save) {
    var inp = $('sNameIn'); if (inp.hidden) return;
    var n = inp.value.trim(), s = cur;
    inp.hidden = true; $('sName').hidden = false; $('sRename').hidden = false;
    if (!save || !n || !s || n === s.name) return;
    api('PUT', '/scenes/' + s.id, { name: n }).then(function (d) {
      if (!d.ok) return toast(d.error, 'err');
      s.name = d.scene.name; renderHeader(); renderDoors(); drawEdMap();
      toast('Preimenovano u „' + s.name + '“.');
    });
  }
  $('sName').onclick = startRename;
  $('sRename').onclick = startRename;
  $('sNameIn').addEventListener('keydown', function (e) {
    if (e.key === 'Enter') { e.preventDefault(); endRename(true); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); endRename(false); }
  });
  $('sNameIn').addEventListener('blur', function () { endRename(true); });

  // ───────── zaglavlje i izbor panorame ─────────
  function renderHeader() {
    $('sName').textContent = cur.name;
    var f = floor(cur.floor_id);
    $('sTour').textContent = T.name + (T.floors.length > 1 && f ? ' · ' + f.name : '');
    document.title = cur.name + ' · ' + T.name;
    var html = '';
    T.floors.forEach(function (fl) {
      var list = T.scenes.filter(function (s) { return s.floor_id === fl.id; });
      if (!list.length) return;
      html += '<optgroup label="' + esc(fl.name) + '">' + list.map(function (s) {
        return '<option value="' + s.id + '"' + (s.id === cur.id ? ' selected' : '') + '>' + esc(s.name) + (s.id === T.start_scene_id ? ' ★' : '') + '</option>';
      }).join('') + '</optgroup>';
    });
    $('sceneSel').innerHTML = html;
    var ord = orderedScenes(), i = ord.indexOf(cur);
    $('prevSc').disabled = i <= 0; $('nextSc').disabled = i >= ord.length - 1;
  }
  $('sceneSel').onchange = function () { openScene(parseInt(this.value, 10), null, true); };
  $('prevSc').onclick = function () { var o = orderedScenes(), i = o.indexOf(cur); if (i > 0) openScene(o[i - 1].id, null, true); };
  $('nextSc').onclick = function () { var o = orderedScenes(), i = o.indexOf(cur); if (i < o.length - 1) openScene(o[i + 1].id, null, true); };
  $('zIn').onclick = function () { V.animateTo({ fov: V.getView().fov / 1.3 }, 250); };
  $('zOut').onclick = function () { V.animateTo({ fov: V.getView().fov * 1.3 }, 250); };

  // ───────── mod: uređivanje / pregled ─────────
  $('modeSw').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-mode]'); if (!b) return;
    setMode(b.getAttribute('data-mode'));
  });
  function setMode(m) {
    mode = m;
    Array.prototype.forEach.call($('modeSw').children, function (b) { b.classList.toggle('on', b.getAttribute('data-mode') === m); });
    document.body.classList.toggle('preview', m === 'preview');
    if (m === 'preview') { cancelDraw(true); cancelPlace(true); sel = null; V.setHandles(null); V.select(null); V.setGrid(false); $('gridOn').checked = false; }
    V.setEditMode(m === 'edit');
    if (m === 'edit') V.hideInfo();
    hint(m === 'preview' ? 'Pregled: ovako vidi posjetilac. Klikni na strelicu ili oznaku.' : '');
    renderDoors(); refreshHotspots();
    if (m === 'preview') pvGuide(cur, 'start'); else { clearTimeout(pvG); clearTimeout(pvI); }
  }

  // ───────── vođenje pogleda — samo u Pregledu, isto kao kod klijenta (javna.js) ─────────
  var lastArrive = false, pvG = 0, pvI = 0, pvDrag = false;
  var TURN_SPEED = { slow: [14, 3800, 13000], mid: [24, 2600, 8000], fast: [42, 1600, 5000] };   // [°/s, najkraće ms, najduže ms] — 08.12.2026: sve duplo sporije
  // blago ubrzanje na početku i usporavanje na kraju (bez trzaja) — „smootherstep“
  var SMOOTH = function (t) { return t * t * t * (t * (t * 6 - 15) + 10); };
  var REDUCED = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  function pvSpeed(s) { return (s && s.turn) || (T && T.turn) || 'mid'; }      // slika ima prednost nad turom
  function pvOn() { return mode === 'preview' && T && !!cur && pvSpeed(cur) !== 'off'; }
  function pvV1(s) { return s && s.view_yaw != null ? { yaw: s.view_yaw, pitch: s.view_pitch || 0, fov: s.view_fov || IgniPano.FOV_DEF } : null; }
  function pvV2(s) { return s && s.view2_yaw != null ? { yaw: s.view2_yaw, pitch: s.view2_pitch || 0, fov: s.view2_fov || IgniPano.FOV_DEF } : null; }
  function pvFinal(s) { return pvV2(s) || pvV1(s); }
  function pvTurn(v) {
    var c = V.getView();
    var deg = Math.max(Math.abs(IgniPano.wrap(v.yaw - c.yaw)), Math.abs(v.pitch - c.pitch), Math.abs(v.fov - c.fov) * 0.6);
    if (deg < 1.5) return;
    var sp = TURN_SPEED[pvSpeed(cur)] || TURN_SPEED.mid;
    V.animateTo(v, REDUCED ? 300 : Math.min(sp[2], Math.max(sp[1], deg / sp[0] * 1000)), SMOOTH);
  }
  function pvGuide(s, how) {
    clearTimeout(pvG); clearTimeout(pvI);
    if (!pvOn() || !s || cur !== s) return;
    var f = pvFinal(s); if (!f) return;
    if (how === 'arrive' || pvV2(s)) pvG = setTimeout(function () { if (pvOn() && cur === s && !pvDrag) pvTurn(f); }, how === 'arrive' ? 500 : 800);
  }
  function pvArm() { clearTimeout(pvI); if (pvOn() && pvFinal(cur)) pvI = setTimeout(pvIdle, 5000); }
  function pvIdle() {
    if (!pvOn() || pvDrag) return;
    if ($('pv').querySelector('.ipv-card')) { pvI = setTimeout(pvIdle, 2000); return; }
    pvTurn(pvFinal(cur));
  }
  ['pointerdown', 'touchstart'].forEach(function (ev) {
    $('pv').addEventListener(ev, function () { pvDrag = true; clearTimeout(pvG); clearTimeout(pvI); }, { passive: true });
  });
  ['pointerup', 'pointercancel', 'touchend'].forEach(function (ev) {
    window.addEventListener(ev, function () { if (pvDrag) { pvDrag = false; pvArm(); } }, { passive: true });
  });
  $('pv').addEventListener('wheel', function () { clearTimeout(pvG); pvArm(); }, { passive: true });
  function hint(t) { $('pvHint').innerHTML = t || ''; $('pvHint').hidden = !t; }

  // ───────── strelice, oznake, prolazi ─────────
  function refreshHotspots() {
    if (!cur) return;
    V.setHotspots(doorsOf(cur.id).map(function (h) {
      return { id: h.id, kind: h.kind || 'door', points: h.points, label: h.label,
               cls: (hsBroken(h) ? 'broken' : '') + (dHover && h.id === sel && !isMk(h) && mode === 'edit' ? ' hover' : ''),
               icon: h.icon, color: h.color, size: h.size, labelAlways: h.label_always, rot: h.rot,
               mount: h.mount, scale: h.scale, wall: h.wall, anim: h.anim, style: h.style, opacity: h.opacity,
               opacityH: h.opacity_h, edge: h.edge, sub: h.sub, action: h.action, flip: h.flip, num: h.num };
    }));
    V.select(mode === 'edit' ? sel : null);
    V.setHandles(mode === 'edit' && sel && !drawing ? sel : null);
  }
  function targetName(h) { var t = h.target_id ? scene(h.target_id) : null; return t ? t.name : null; }

  function renderDoors() {
    if (!cur) return;
    var list = doorsOf(cur.id);
    $('doorCount').textContent = list.length ? '(' + list.length + ')' : '';
    $('doorList').innerHTML = list.length ? list.map(function (h) {
      var tn = targetName(h), mk = isMk(h), a = mk ? (h.action || 'scene') : 'scene', sub;
      if (a === 'scene') sub = tn ? '→ ' + esc(tn) + (onGoogle(h) ? '' : ' · nije na Google-u') : '⚠ nije izabrano kuda vodi';
      else if (a === 'info') sub = 'ⓘ info kartica';
      else if (a === 'url') sub = h.url ? '↗ ' + esc(h.url.replace(/^https?:\/\//, '')) : '⚠ nema linka';
      else sub = 'samo oznaka';
      var icon = mk ? hsBadge(h) : '<svg class="ic"><use href="#i-door"/></svg>';
      var title = h.label || (mk ? mkName(h) : 'Prolaz');
      var canGo = a !== 'none';
      return '<div class="door-row' + (h.id === sel ? ' sel' : '') + (hsBroken(h) ? ' broken' : '') + (COPIED && COPIED[h.id] ? ' copied' : '') + '" data-id="' + h.id + '">' + icon +
        '<div class="dr-main"><b>' + esc(title) + '</b><span>' + sub + '</span></div>' +
        (canGo ? '<button class="icon-btn" data-go="' + h.id + '" title="' + (a === 'scene' ? 'Prođi' : 'Isprobaj') + '"><svg><use href="#i-go"/></svg></button>' : '') + '</div>';
    }).join('') : (drawing || placing ? '' : '<div class="empty-sm">Još nema strelica u ovoj panorami. <b>＋ Strelica</b> = klikneš na pod i izabereš kuda vodi. ' +
      '<b>Dodaj…</b> = natpisi, ikone, info tačke ili prolaz.</div>');
    renderDoorForm(); renderAddArrow();
  }
  $('doorList').addEventListener('click', function (e) {
    var g = e.target.closest('[data-go]');
    if (g) { runAction(door(parseInt(g.getAttribute('data-go'), 10))); return; }
    var row = e.target.closest('.door-row'); if (!row) return;
    selectDoor(parseInt(row.getAttribute('data-id'), 10), true);
  });

  // ───────── Kopiraj oznake iz druge panorame (09.12.2026) ─────────
  var COPIED = {};                                    // id-jevi upravo kopiranih (označeni u listi dok ne pređeš u drugu panoramu)
  function hsCounts(sid) {
    var c = { floor: 0, icon: 0, door: 0 };
    T.hotspots.forEach(function (h) { if (h.scene_id === sid) c[h.kind || 'door'] = (c[h.kind || 'door'] || 0) + 1; });
    return c;
  }
  function cntTxt(c) {
    var p = [];
    if (c.floor) p.push(c.floor + (c.floor === 1 ? ' strelica' : c.floor < 5 ? ' strelice' : ' strelica'));
    if (c.icon) p.push(c.icon + (c.icon === 1 ? ' natpis' : c.icon < 5 ? ' natpisa' : ' natpisa'));
    if (c.door) p.push(c.door + (c.door === 1 ? ' prolaz' : c.door < 5 ? ' prolaza' : ' prolaza'));
    return p.length ? p.join(' · ') : 'nema oznaka';
  }
  $('copyFrom').onclick = function () {
    if (!cur || drawing || placing) return;
    var list = T.scenes.filter(function (x) { return x.id !== cur.id; });
    list.sort(function (a, b) { return (a.floor_id === cur.floor_id ? 0 : 1) - (b.floor_id === cur.floor_id ? 0 : 1); });
    var any = list.some(function (x) { var c = hsCounts(x.id); return c.floor + c.icon + c.door > 0; });
    askBox('Kopiraj oznake iz druge panorame', 'Kopije dolaze u „' + cur.name + '“ na isto mjesto na slici kao u izvoru — posle ih samo posložiš. Postojeće oznake ovdje se ne diraju.',
      'Kopiraj', 'Otkaži', function () {
        var r = document.querySelector('#mBody input[name=cpSrc]:checked');
        if (!r) return 'Izaberi panoramu iz koje kopiraš.';
        var kinds = Array.prototype.map.call(document.querySelectorAll('#mBody input[name=cpKind]:checked'), function (c) { return c.value; });
        if (!kinds.length) return 'Označi bar jednu vrstu oznaka.';
        return api('POST', '/scenes/' + cur.id + '/hotspots/copy', { from_id: +r.value, kinds: kinds, skip_dup: $('cpDup').checked }).then(function (d) {
          if (!d.ok) return d.error || 'Greška.';
          COPIED = {};
          d.hotspots.forEach(function (h) { T.hotspots.push(h); COPIED[h.id] = 1; });
          applyPo(d);
          if (d.hotspots.length) sel = d.hotspots[0].id;
          renderDoors(); refreshHotspots();
          var sk = d.skipped_self + d.skipped_dup, n = d.hotspots.length;
          toast(n ? 'Kopirano: ' + n + (sk ? ' (preskočeno ' + sk + (d.skipped_self ? ' — ' + d.skipped_self + ' bi vodilo u ovu istu panoramu' : '') + (d.skipped_dup ? (d.skipped_self ? ', ' : ' — ') + d.skipped_dup + ' već postoji ovdje' : '') + ')' : '') + '. Sad ih posloži.' :
                'Ništa nije kopirano' + (sk ? ' — sve je preskočeno (' + sk + ').' : '.'), n ? 'ok' : 'err');
          return true;
        });
      });
    $('mBody').innerHTML = (any ? '' : '<p class="hint-sm">Nijedna druga panorama još nema oznaka.</p>') +
      '<div class="cp-list">' + list.map(function (x, i) {
        var c = hsCounts(x.id), n = c.floor + c.icon + c.door, f = floor(x.floor_id);
        return '<label class="cp-it' + (n ? '' : ' off') + '"><input type="radio" name="cpSrc" value="' + x.id + '"' + (n ? '' : ' disabled') + '>' +
          '<img src="' + esc(x.thumb) + '" alt="" loading="lazy"><span class="cp-t"><b>' + esc(x.name) + '</b><small>' + cntTxt(c) +
          (f && x.floor_id !== cur.floor_id ? ' · ' + esc(f.name) : '') + '</small></span></label>';
      }).join('') + '</div>' +
      '<div class="cp-opt"><label class="check small"><input type="checkbox" name="cpKind" value="floor" checked> Strelice na podu</label>' +
      '<label class="check small"><input type="checkbox" name="cpKind" value="icon" checked> Natpisi i oznake</label>' +
      '<label class="check small"><input type="checkbox" name="cpKind" value="door" checked> Prolazi</label></div>' +
      '<label class="check small"><input type="checkbox" id="cpDup" checked> Preskoči ono što ova panorama već ima (strelicu u istu panoramu ili istu oznaku na istom mjestu)</label>';
  };

  function selectDoor(id, look) {
    if (drawing || placing) return;
    if (id !== sel) { dHover = false; $('dHoverPrev').classList.remove('primary'); }
    sel = id; renderDoors(); refreshHotspots();
    var h = door(id);
    if (h && look) {
      var c = hsCenter(h), w = V.panoToWorld(c.lon, c.lat);
      V.animateTo({ yaw: w.yaw, pitch: Math.max(h.kind === 'floor' ? -55 : -30, Math.min(30, w.pitch)) }, 450);
    }
  }

  function renderDoorForm() {
    var h = sel ? door(sel) : null;
    $('doorForm').hidden = !h || mode !== 'edit' || isMk(h);
    $('mkForm').hidden = !h || mode !== 'edit' || !isMk(h);
    if (!h) return;
    if (isMk(h)) { renderMkForm(h); return; }
    $('dTarget').innerHTML = targetOptions(h);
    renderDoorStyle(h);
    if (document.activeElement !== $('dLabel')) $('dLabel').value = h.label || '';
    $('dArrive').value = h.arrive || 'auto';
    $('dTrans').value = h.trans || '';
    var t = h.target_id ? scene(h.target_id) : null;
    $('dGo').disabled = !t;
    var note = '';
    if (h.arrive === 'auto' && t && (cur.plan_offset == null || t.plan_offset == null))
      note = 'Za „nastavi u smjeru kretanja“ obje panorame trebaju imati postavljen <b>smjer na tlocrtu</b>. Dok se to ne postavi, koristi se početni pogled.';
    $('arriveNote').innerHTML = note; $('arriveNote').hidden = !note;
    $('dGo').title = t ? 'Prođi u „' + t.name + '“' : 'Prvo izaberi kuda vodi';
    $('dGsv').checked = onGoogle(h); $('dGsv').disabled = !t;
    // povratna vrata (ako u ciljnoj sobi još ne postoje vrata nazad)
    var back = t && !T.hotspots.some(function (x) { return x.scene_id === t.id && x.target_id === cur.id; });
    $('dBack').hidden = !back;
    if (back) $('dBackTxt').textContent = 'Nacrtaj prolaz nazad iz „' + t.name + '“';
  }

  function targetOptions(h) {
    var html = '<option value="">— izaberi panoramu —</option>';
    T.floors.forEach(function (fl) {
      var list = T.scenes.filter(function (s) { return s.floor_id === fl.id && s.id !== cur.id; });
      if (!list.length) return;
      html += '<optgroup label="' + esc(fl.name) + '">' + list.map(function (s) {
        return '<option value="' + s.id + '"' + (s.id === h.target_id ? ' selected' : '') + '>' + esc(s.name) + '</option>';
      }).join('') + '</optgroup>';
    });
    return html;
  }

  // ───────── izgled vrata ─────────
  var dHover = false;
  function renderDoorStyle(h) {
    var col = h.color || 'white';
    var custom = !/^(orange|white|dark|blue|green|red|yellow|purple)$/.test(col);
    $('dColors').innerHTML = MK_COLORS.map(function (c) {
      return '<button type="button" data-c="' + c[0] + '" title="' + c[1] + '" class="' + (c[0] === col ? 'on' : '') + '" style="background:' + IgniPano.colorCss(c[0]) + '"></button>';
    }).join('') + '<button type="button" class="mk-cust' + (custom ? ' on' : '') + '" title="Bilo koja boja"' + (custom ? ' style="background:' + col + '"' : '') +
      '><input type="color" id="dColorC" value="' + (custom ? col : '#ffffff') + '"></button>';
    var op = Math.round((h.opacity != null ? h.opacity : 0) * 100), oh = Math.round((h.opacity_h != null ? h.opacity_h : 0.22) * 100);
    $('dOp').value = op; if (document.activeElement !== $('dOpN')) $('dOpN').value = op;
    $('dOpH').value = oh; if (document.activeElement !== $('dOpHN')) $('dOpHN').value = oh;
    segSet('dEdge', h.edge || 'hover');
    $('dAnim').value = h.anim || 'none';
    $('dHoverPrev').classList.toggle('primary', dHover);
  }
  function curDoor() { var h = door(sel); return h && !isMk(h) ? h : null; }
  function setDoorHoverPreview(on) {
    if (dHover === on) return;
    dHover = on; refreshHotspots();
    $('dHoverPrev').classList.toggle('primary', on);
  }
  $('dHoverPrev').onclick = function () { setDoorHoverPreview(!dHover); };
  $('dColors').addEventListener('click', function (e) { var b = e.target.closest('[data-c]'), h = curDoor(); if (b && h) saveDoor(h, { color: b.getAttribute('data-c') }).then(function () { setDoorHoverPreview(dHover); }); });
  $('dColors').addEventListener('input', function (e) {
    if (e.target.id !== 'dColorC') return;
    var h = curDoor(); if (!h) return; h.color = e.target.value; refreshHotspots(); setDoorHoverPreview(dHover);
    e.target.parentNode.style.background = e.target.value;
  });
  $('dColors').addEventListener('change', function (e) { if (e.target.id === 'dColorC') { var h = curDoor(); if (h) saveDoor(h, { color: e.target.value }); } });
  $('dEdge').addEventListener('click', function (e) { var b = e.target.closest('[data-v]'), h = curDoor(); if (b && h) saveDoor(h, { edge: b.getAttribute('data-v') }).then(function () { setDoorHoverPreview(dHover); }); });
  $('dAnim').onchange = function () { var h = curDoor(); if (h) saveDoor(h, { anim: this.value }).then(function () { setDoorHoverPreview(dHover); }); };
  var dT = {};
  function bindDoorSl(id, field, previewHover) {
    var apply = function (raw, save) {
      var h = curDoor(); if (!h) return;
      var v = Math.max(0, Math.min(100, Math.round(parseFloat(raw) || 0)));
      $(id).value = v; $(id + 'N').value = v; h[field] = v / 100;
      refreshHotspots(); setDoorHoverPreview(previewHover);
      clearTimeout(dT[field]);
      if (save) { var d = {}; d[field] = h[field]; dT[field] = setTimeout(function () { saveDoor(h, d).then(function () { setDoorHoverPreview(previewHover); }); }, 150); }
    };
    $(id).addEventListener('input', function () { apply(this.value, false); });
    $(id).addEventListener('change', function () { apply(this.value, true); });
    $(id + 'N').addEventListener('change', function () { apply(this.value, true); });
  }
  bindDoorSl('dOp', 'opacity', false);
  bindDoorSl('dOpH', 'opacity_h', true);
  $('dApplyAll').onclick = function () {
    var h = curDoor(); if (!h) return;
    var all = T.hotspots.filter(function (x) { return !isMk(x) && x.id !== h.id; });
    if (!all.length) return toast('Nema drugih prolaza u turi.');
    var st = { color: h.color, opacity: h.opacity, opacity_h: h.opacity_h, edge: h.edge, anim: h.anim };
    setTimeout(function () { $('mOk').className = 'btn primary'; }, 0);
    confirmBox('Primijeniti izgled na sve prolaze?', 'Boja, providnost, ivica i animacija ovog prolaza kopiraju se na još ' + all.length + ' prolaz(a) u turi.', 'Primijeni', function () {
      return Promise.all(all.map(function (x) { return api('PUT', '/hotspots/' + x.id, st).then(function (d) { if (d.ok) for (var k in d.hotspot) x[k] = d.hotspot[k]; return d.ok; }); }))
        .then(function (r) { refreshHotspots(); toast('Izgled primijenjen na ' + r.filter(Boolean).length + ' prolaz(a).'); return true; });
    });
  };

  // ───────── forma oznake (fino podešavanje) ─────────
  function segSet(id, v) { Array.prototype.forEach.call($(id).children, function (b) { b.classList.toggle('on', b.getAttribute('data-v') === v); }); }
  // boje: premium red + klasični red + brend + bilo koja
  function chipBg(c) { var pl = IgniPano.premPal(c); return 'linear-gradient(140deg,' + pl.c2 + ',' + pl.c + ' 58%)'; }
  function colorChips(cur, opt) {
    opt = opt || {};
    var br = brandHex(), custom = cur && !COLOR_NAME[cur] && cur !== 'brand' && !/^(orange|white|dark|blue|green|red|yellow|purple)$/.test(cur);
    var prem = PREM_COLORS.map(function (c) {
      return '<button type="button" data-c="' + c[0] + '" title="' + c[1] + '" class="pc' + (c[0] === cur ? ' on' : '') + '" style="background:' + chipBg(c[0]) + '"></button>';
    }).join('');
    var brand = '<span class="sw-brand' + (cur === 'brand' ? ' on' : '') + '" title="Boja brenda ove ture (npr. boja logotipa klijenta)">' +
      '<button type="button" data-c="brand" class="pc' + (cur === 'brand' ? ' on' : '') + (br ? '' : ' empty') + '" style="background:' + (br ? chipBg('brand') : 'transparent') + '"></button>' +
      '<label class="sw-brand-e">Brend<input type="color" class="brandC" value="' + (br || '#d7141e') + '"></label></span>';
    var html = '<div class="sw-row"><i>Premium</i>' + prem + brand + '</div>';
    if (!opt.premOnly) html += '<div class="sw-row"><i>Klasične</i>' + MK_COLORS.map(function (c) {
      return '<button type="button" data-c="' + c[0] + '" title="' + c[1] + '" class="' + (c[0] === cur ? 'on' : '') + '" style="background:' + IgniPano.colorCss(c[0]) + '"></button>';
    }).join('') + '<button type="button" class="mk-cust' + (custom ? ' on' : '') + '" title="Bilo koja boja"' + (custom ? ' style="background:' + cur + '"' : '') +
      '><input type="color" class="custC" value="' + (custom ? cur : '#ff7a2e') + '"></button></div>';
    return html;
  }
  // boja brenda ture (čuva se u izgledu ture, važi za sve oznake sa bojom „Brend“)
  var brandT = null;
  function setBrandLive(hex, save) {
    T.ui = T.ui || {}; T.ui.brand = hex; IgniPano.setBrand(hex);
    renderPickColors(); renderPickTiles(); renderAddArrow();
    clearTimeout(brandT);
    if (save) brandT = setTimeout(function () {
      api('PUT', '/tours/' + TID, { ui: { brand: hex } }).then(function (d) {
        if (!d.ok) return toast(d.error, 'err');
        toast('Boja brenda sačuvana — važi za sve oznake sa bojom „Brend“ u ovoj turi.');
      });
    }, 250);
  }

  function renderMkForm(h) {
    var fl = h.kind === 'floor', a = h.action || 'scene', mount = mkMount(h), style = fl ? 'bare' : (h.style || 'badge');
    var prem = isPrem(h), sign = !fl && prem;
    // zaglavlje
    $('mfIco').innerHTML = hsBadge(h);
    $('mfName').textContent = mkName(h);
    $('mfSub').textContent = (prem ? 'Premium · ' : '') + (fl ? 'strelica' : (sign ? 'natpis' : 'oznaka')) +
      (h.color && COLOR_NAME[h.color] ? ' · ' + COLOR_NAME[h.color] : (h.color === 'brand' ? ' · boja brenda' : ''));
    // na klik
    segSet('mkAct', a);
    $('mkScene').hidden = a !== 'scene';
    if (a === 'scene') {
      $('mkTarget').innerHTML = targetOptions(h); $('mkArrive').value = h.arrive || 'auto'; $('mkTrans').value = h.trans || '';
      $('mkGsv').checked = onGoogle(h); $('mkGsv').disabled = !h.target_id;
      var t = h.target_id ? scene(h.target_id) : null;
      var back = t && !T.hotspots.some(function (x) { return x.scene_id === t.id && x.target_id === cur.id; });
      $('mkBack').hidden = !back;
      if (back) $('mkBackTxt').textContent = 'Napravi strelicu nazad iz „' + t.name + '“';
    }
    $('mkInfoRow').hidden = a !== 'info'; $('mkUrlRow').hidden = a !== 'url';
    // natpis
    var nw = isNewSign(style), txtIn = style === 'p-pill' || style === 'p-plq' || nw;
    $('mkLabelT').textContent = a === 'info' ? 'Naslov (i natpis na oznaci)' : (txtIn ? 'Naziv na oznaci' : 'Natpis');
    $('mkLabel').placeholder = a === 'info' ? 'npr. Peć na drva' : (a === 'url' ? 'npr. Pogledaj video' : 'npr. Terasa');
    $('mkSubRow').hidden = !txtIn;
    var subBelow = style === 'p-plq' || style === 'p-totem' || style === 'p-ribbon';
    $('mkSubT').textContent = style === 'p-stamp' ? 'Drugi tekst u krugu' : (subBelow ? 'Mali tekst ispod naziva' : 'Mali tekst iznad naziva');
    $('mkSub').placeholder = style === 'p-plq' ? 'npr. Otvorena kuhinja' : (a === 'scene' ? 'Dalje' : 'npr. Info');
    $('mkAlwaysRow').hidden = txtIn;
    $('mkNumRow').hidden = !(style === 'p-num' || style === 'p-dist');
    $('mkNumT').textContent = style === 'p-dist' ? 'Razdaljina do cilja (m)' : 'Broj (stola, sale…)';
    $('mkNum').placeholder = style === 'p-dist' ? 'npr. 12' : 'npr. 61';
    if (document.activeElement !== $('mkNum')) $('mkNum').value = h.num || '';
    $('mkFlipRow').hidden = fl || !hasDir(style);
    segSet('mkFlip', h.flip == 2 ? 'u' : (h.flip ? 'l' : 'r'));
    if (document.activeElement !== $('mkLabel')) $('mkLabel').value = h.label || '';
    if (document.activeElement !== $('mkSub')) $('mkSub').value = h.sub || '';
    if (document.activeElement !== $('mkInfo')) $('mkInfo').value = h.info || '';
    if (document.activeElement !== $('mkUrl')) $('mkUrl').value = h.url || '';
    $('mkAlways').checked = !!h.label_always;
    // izgled: vrsta (strelica ↔ natpis) i oblik
    segSet('mkKind', fl ? 'floor' : 'icon');
    var shapes = '';
    if (fl) {
      $('mkShapeT').textContent = 'Strelica';
      shapes = '<div class="pk-sub">Premium</div>' + PF.map(function (k) {
        return '<button type="button" class="pk-tile f' + (h.icon === k ? ' on' : '') + '" data-sh="' + k + '" title="' + esc(PF_NAME[k]) + '">' +
          IgniPano.premTile('floor', k, h.color) + '</button>';
      }).join('') + '<details class="pk-more"' + (prem ? '' : ' open') + '><summary>Klasične strelice i oblici (' + (SH_ARROWS.length + SH_SHAPES.length) + ')</summary>' +
        '<div class="pk-grid sm floor">' + SH_ARROWS.concat(SH_SHAPES).map(function (k) {
        return '<button type="button" class="pk-tile f cl' + (h.icon === k ? ' on' : '') + '" data-sh="' + k + '" title="' + esc(MK_NAME['s:' + k] || k) + '">' +
          '<span class="mk-b floor">' + IgniPano.shapeSvg(k, COLOR_NAME[h.color] ? 'white' : h.color) + '</span></button>';
      }).join('') + '</div></details>';
    } else {
      $('mkShapeT').textContent = 'Oblik';
      var tileIc = RIC_NAME[h.icon] || IgniPano.ICONS[h.icon] ? h.icon : 'r-info';
      shapes = '<div class="pk-sub">Premium</div>' + PS.map(function (k) {
        var t = IgniPano.premTile('sign', k, h.color, { icon: tileIc, label: h.label || (isNewSign(k) ? PS_DEMO[k] : 'Naziv'),
          sub: k === 'p-plq' || isNewSign(k) ? h.sub : undefined, action: a, flip: h.flip, num: h.num || (k === 'p-dist' ? '12' : '') });
        if (isNewSign(k)) t = '<span class="pk-fit">' + fitTile(t) + '</span>';
        return '<button type="button" class="pk-tile s' + (isNewSign(k) ? ' n' : '') + (style === k ? ' on' : '') + '" data-st="' + k + '" title="' + esc(PS_NAME[k]) + '">' +
          t + '<small>' + esc(PS_NAME[k]) + '</small></button>';
      }).join('') + '<div class="pk-sub">Klasične</div>' + CL_STYLES.map(function (c) {
        return '<button type="button" class="pk-tile cs' + (style === c[0] ? ' on' : '') + '" data-st="' + c[0] + '" title="' + c[1] + '">' +
          mkBadge(prem ? 'info' : h.icon, COLOR_NAME[h.color] ? 'orange' : h.color, c[0]) + '<small>' + c[1] + '</small></button>';
      }).join('');
    }
    $('mkShapes').innerHTML = shapes;
    $('mkShapes').classList.toggle('floor', fl);
    fitTiles($('mkShapes'));
    // ikona (samo natpisi / ikone)
    $('mkIconRow').hidden = fl || style === 'p-dot';
    if (!fl && style !== 'p-dot') {
      var list = prem ? RICS.concat(PREM_LINE) : [].concat(RICS, MK_GROUPS.mkGridAnim, MK_GROUPS.mkGridArrows, MK_GROUPS.mkGridDots, MK_GROUPS.mkGridRooms, MK_GROUPS.mkGridMedia);
      $('mkIcons').innerHTML = list.map(function (ic) {
        var nm = RIC_NAME[ic] || MK_NAME[ic] || ic;
        var inner = prem ? IgniPano.premTile('sign', 'p-med', h.color, { icon: ic }) : mkBadge(ic, h.color, style);
        return '<button type="button" class="mk-tile' + (prem ? ' pi' : '') + (ic === h.icon ? ' on' : '') + '" data-ic="' + ic + '" title="' + esc(nm) + '">' +
          (prem ? '<span class="mk-b prem psg">' + inner + '</span>' : inner) + '</button>';
      }).join('');
    }
    $('mkColors').innerHTML = colorChips(h.color || 'orange');
    // animacija: premium = uključena/isključena · klasične = lista
    $('mkAnimPRow').hidden = !prem; $('mkAnimRow').hidden = prem;
    segSet('mkAnimP', h.anim === 'still' ? 'still' : 'none');
    $('mkAnim').value = h.anim && h.anim !== 'still' ? h.anim : 'none';
    setSl('mkScale', Math.round((h.scale || 1) * 100));
    setSl('mkOp', Math.round((h.opacity != null ? h.opacity : 1) * 100));
    $('mkApplyAll').textContent = fl ? 'Isti izgled na sve strelice u turi' : (sign ? 'Isti izgled na sve ' + PS_PLURAL[style] + ' u turi' : 'Isti izgled na sve klasične oznake u turi');
    // položaj
    segSet('mkMount', mount);
    setSl('mkRot', Math.round(h.rot || 0));
    setSl('mkWall', Math.round(h.wall || 0));
    $('mkWallRow').hidden = mount !== 'wall';
    $('mkRotRow').hidden = sign && mount !== 'floor';
    $('mkRotT').textContent = mount === 'floor' ? 'Smjer' : 'Rotacija';
    $('mkTest').disabled = a === 'none' || hsBroken(h);
    $('mkTest').lastChild.textContent = a === 'scene' ? 'Prođi' : 'Isprobaj';
    $('mkHint').textContent = mount === 'floor' ? 'Uhvati strelicu mišem i prevuci je po podu. Smjer okrećeš klizačem ili dugmićima ⟲ ⟳.'
      : (mount === 'wall' ? 'Prevuci oznaku na zid, pa podesi „Ugao zida“ dok se ne poklopi sa zidom na slici.'
      : 'Oznaku pomjeraš tako što je uhvatiš mišem i prevučeš.');
  }
  function setSl(id, v) { $(id).value = v; if (document.activeElement !== $(id + 'N')) $(id + 'N').value = v; }
  function curMk() { var h = door(sel); return isMk(h) ? h : null; }

  // spuštanje oznake na pod kad je iznad horizonta (inače se ne bi vidjela)
  function ensureOnFloor(h, data) {
    var c = h.points[0], w = V.panoToWorld(c[0], c[1]);
    if (w.pitch > -8) {
      var p = V.worldToPano(w.yaw, -30);
      data.points = [[p.lon, p.lat]]; h.points = data.points;
      setTimeout(function () { V.animateTo({ pitch: -30, yaw: w.yaw }, 450); }, 30);
    }
    return data;
  }

  $('mkAct').addEventListener('click', function (e) {
    var b = e.target.closest('[data-v]'), h = curMk(); if (!b || !h) return;
    saveDoor(h, { action: b.getAttribute('data-v') }).then(function () {
      if (h.action === 'scene' && !h.target_id) $('mkTarget').focus();
      if (h.action === 'info') $('mkLabel').focus();
      if (h.action === 'url') $('mkUrl').focus();
    });
  });
  $('mkIcons').addEventListener('click', function (e) {
    var b = e.target.closest('[data-ic]'), h = curMk(); if (!b || !h) return;
    saveDoor(h, { icon: b.getAttribute('data-ic').replace(/^s:/, '') });
  });
  // oblik: strelica (pod) ili izgled natpisa — premium ↔ klasično
  $('mkShapes').addEventListener('click', function (e) {
    var b = e.target.closest('[data-sh],[data-st]'), h = curMk(); if (!b || !h) return;
    var data = {}, toPrem;
    if (b.hasAttribute('data-sh')) {
      data.icon = b.getAttribute('data-sh'); toPrem = data.icon.indexOf('p-') === 0;
      if (toPrem) { lastArrow = data.icon; LS('igni_mk_arrow', data.icon); }
    } else {
      data.style = b.getAttribute('data-st'); toPrem = data.style.indexOf('p-') === 0;
      if (toPrem) LS('igni_mk_sign', data.style);
      if (toPrem && !RIC_NAME[h.icon] && PREM_LINE.indexOf(h.icon) < 0) data.icon = A2R[h.icon] || 'r-info';
      if (data.style === 'p-plq' && mkMount(h) === 'float' && !isPrem(h)) data.mount = 'wall';
    }
    if (toPrem && h.anim && h.anim !== 'none' && h.anim !== 'still') data.anim = 'none';
    if (!toPrem && h.anim === 'still') data.anim = 'none';
    if (toPrem && !isPrem(h) && !COLOR_NAME[h.color] && h.color !== 'brand' && /^(orange|white|dark|blue|green|red|yellow|purple)$/.test(h.color || '')) data.color = defColor();
    saveDoor(h, data);
  });
  // pretvaranje: strelica na podu ↔ natpis (09.12.2026) — ostaje kuda vodi, natpis, prelaz, Google, boja (premium); mijenja se oblik i položaj
  $('mkKind').addEventListener('click', function (e) {
    var b = e.target.closest('[data-v]'), h = curMk(); if (!b || !h) return;
    var to = b.getAttribute('data-v'); if (to === h.kind) return;
    var lon = h.points[0][0], lat = h.points[0][1], keepCol = COLOR_NAME[h.color] || h.color === 'brand', data;
    if (to === 'icon') {
      var ps = LS('igni_mk_sign'); if (PS.indexOf(ps) < 0 || ps === 'p-dot' || ps === 'p-plq') ps = 'p-pill';
      var dd = mkDefaults('z:' + ps);
      data = { kind: 'icon', style: ps, icon: dd.icon, mount: 'float', anim: 'none', flip: 0, color: keepCol ? h.color : defColor(),
               points: [[lon, Math.max(lat, -12)]] };              // natpis stoji uspravno, bliže visini očiju
    } else {
      data = { kind: 'floor', icon: lastArrow, style: 'bare', mount: 'floor', anim: 'none', flip: 0, color: keepCol ? h.color : defColor(),
               points: [[lon, Math.min(lat, -22)]], rot: 0 };       // strelica leži na podu
    }
    saveDoor(h, data, to === 'icon' ? 'Strelica je pretvorena u natpis — izaberi oblik ispod.' : 'Natpis je pretvoren u strelicu na podu.');
  });
  $('mkAnimP').addEventListener('click', function (e) { var b = e.target.closest('[data-v]'), h = curMk(); if (b && h) saveDoor(h, { anim: b.getAttribute('data-v') }); });
  $('mkSub').addEventListener('change', function () { var h = curMk(); if (h) saveDoor(h, { sub: this.value.trim() }, 'Sačuvano.'); });
  $('mkNum').addEventListener('change', function () { var h = curMk(); if (h) saveDoor(h, { num: this.value.trim() }, 'Sačuvano.'); });
  $('mkNum').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); this.blur(); } });
  $('mkFlip').addEventListener('click', function (e) {
    var b = e.target.closest('[data-v]'), h = curMk(); if (!b || !h) return;
    var v = b.getAttribute('data-v'), f = v === 'u' ? 2 : (v === 'l' ? 1 : 0), now = h.flip == 2 ? 2 : (h.flip ? 1 : 0);
    if (now !== f) saveDoor(h, { flip: f }, f === 2 ? 'Strelica pokazuje pravo.' : (f ? 'Natpis je okrenut — strelica pokazuje lijevo.' : 'Strelica pokazuje desno.'));
  });
  $('mkSub').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); this.blur(); } });
  $('mkMount').addEventListener('click', function (e) {
    var b = e.target.closest('[data-v]'), h = curMk(); if (!b || !h) return;
    var m = b.getAttribute('data-v'), data = { mount: m };
    if (m === 'floor') ensureOnFloor(h, data);
    saveDoor(h, data, m === 'floor' ? 'Oznaka je sada na podu.' : (m === 'wall' ? 'Oznaka je na zidu — podesi ugao zida.' : 'Oznaka je uspravna.'));
  });
  function rememberColor(c) { if (COLOR_NAME[c] || c === 'brand') { newColor = c; LS('igni_mk_col', c); renderPickColors(); renderPickTiles(); renderAddArrow(); } }
  $('mkColors').addEventListener('click', function (e) {
    var b = e.target.closest('[data-c]'), h = curMk(); if (!b || !h) return;
    var c = b.getAttribute('data-c');
    if (c === 'brand' && !brandHex()) { var inp = b.parentNode.querySelector('.brandC'); if (inp) inp.click(); return; }
    rememberColor(c); saveDoor(h, { color: c });
  });
  $('mkColors').addEventListener('input', function (e) {
    var h = curMk(); if (!h) return;
    if (e.target.classList.contains('custC')) { h.color = e.target.value; refreshHotspots(); e.target.parentNode.style.background = e.target.value; }
    if (e.target.classList.contains('brandC')) { h.color = 'brand'; setBrandLive(e.target.value, false); refreshHotspots(); }
  });
  $('mkColors').addEventListener('change', function (e) {
    var h = curMk(); if (!h) return;
    if (e.target.classList.contains('custC')) saveDoor(h, { color: e.target.value });
    if (e.target.classList.contains('brandC')) { setBrandLive(e.target.value, true); rememberColor('brand'); saveDoor(h, { color: 'brand' }); }
  });
  $('mkTarget').onchange = function () {
    var h = curMk(); if (!h) return;
    var tid = this.value ? parseInt(this.value, 10) : null, data = { target_id: tid };
    var t = tid ? scene(tid) : null, oldT = h.target_id ? scene(h.target_id) : null;
    if (t && (!h.label || (oldT && h.label === oldT.name))) { data.label = t.name; $('mkLabel').value = t.name; }
    saveDoor(h, data, 'Sačuvano.').then(function (ok) { if (ok && t) offerBack(h); });
  };
  $('mkArrive').onchange = function () { var h = curMk(); if (h) saveDoor(h, { arrive: this.value }, 'Sačuvano.'); };
  $('mkTrans').onchange = function () { var h = curMk(); if (h) saveDoor(h, { trans: this.value || null }, 'Prelaz sačuvan — probaj „Prođi“.'); };
  function gsvToast(on) { return on ? 'Ova strelica ide i na Google mapu.' : 'Ova strelica neće biti na Google mapi (u turi ostaje).'; }
  $('mkGsv').onchange = function () { var h = curMk(), on = this.checked; if (h) saveDoor(h, { gsv: on }, gsvToast(on)); };
  $('dGsv').onchange = function () { var h = curDoor(), on = this.checked; if (h) saveDoor(h, { gsv: on }, gsvToast(on)); };
  $('mkLabel').addEventListener('change', function () { var h = curMk(); if (h) saveDoor(h, { label: this.value.trim() }, 'Natpis sačuvan.'); });
  $('mkLabel').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); this.blur(); } });
  $('mkAlways').onchange = function () { var h = curMk(); if (h) saveDoor(h, { label_always: this.checked }); };
  $('mkInfo').addEventListener('change', function () { var h = curMk(); if (h) saveDoor(h, { info: this.value }, 'Tekst sačuvan.'); });
  $('mkUrl').addEventListener('change', function () {
    var h = curMk(); if (!h) return;
    var v = this.value.trim();
    if (v && !/^https?:\/\//i.test(v)) { v = 'https://' + v; this.value = v; }
    saveDoor(h, { url: v }, 'Link sačuvan.');
  });
  $('mkUrl').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); this.blur(); } });
  $('mkAnim').onchange = function () { var h = curMk(); if (h) saveDoor(h, { anim: this.value }); };

  // klizači: uživo se vidi, čuva se kad se pusti
  var slT = {};
  function bindSl(id, field, toVal, lo, hi, wrap) {
    var apply = function (raw, save) {
      var h = curMk(); if (!h) return;
      var v = parseFloat(raw); if (isNaN(v)) v = 0;
      if (wrap) v = ((Math.round(v) + 180) % 360 + 360) % 360 - 180; else v = Math.max(lo, Math.min(hi, v));
      $(id).value = v; $(id + 'N').value = v;
      h[field] = toVal(v); refreshHotspots();
      clearTimeout(slT[field]);
      if (save) { var d = {}; d[field] = h[field]; slT[field] = setTimeout(function () { saveDoor(h, d); }, 150); }
    };
    $(id).addEventListener('input', function () { apply(this.value, false); });
    $(id).addEventListener('change', function () { apply(this.value, true); });
    $(id + 'N').addEventListener('change', function () { apply(this.value, true); });
    return apply;
  }
  bindSl('mkScale', 'scale', function (v) { return v / 100; }, 40, 250);
  var rotApply = bindSl('mkRot', 'rot', function (v) { return v; }, -180, 180, true);
  bindSl('mkWall', 'wall', function (v) { return v; }, -85, 85);
  bindSl('mkOp', 'opacity', function (v) { return v / 100; }, 30, 100);
  $('mkRotL').onclick = function () { var h = curMk(); if (h) rotApply((h.rot || 0) - 15, true); };
  $('mkRotR').onclick = function () { var h = curMk(); if (h) rotApply((h.rot || 0) + 15, true); };
  $('mkTest').onclick = function () { runAction(curMk()); };
  $('mkDel').onclick = function () { $('dDel').onclick(); };
  $('mkDup').onclick = function () {
    var h = curMk(); if (!h) return;
    var c = h.points[0], w = V.panoToWorld(c[0], c[1]), p = V.worldToPano(w.yaw + 12, w.pitch);
    var body = { kind: h.kind, points: [[p.lon, p.lat]] };
    ['icon', 'label', 'sub', 'target_id', 'arrive', 'action', 'color', 'size', 'url', 'info', 'label_always', 'rot', 'mount', 'scale', 'wall', 'anim', 'style', 'opacity', 'gsv', 'flip', 'num', 'trans']
      .forEach(function (k) { if (h[k] !== undefined) body[k] = h[k]; });
    api('POST', '/scenes/' + cur.id + '/hotspots', body).then(function (r) {
      if (!r.ok) return toast(r.error, 'err');
      T.hotspots.push(r.hotspot); sel = r.hotspot.id; applyPo(r); renderDoors(); refreshHotspots();
      toast('Kopija napravljena — prevuci je gdje treba.');
    });
  };

  // ───────── nova oznaka: izbor znaka → klik u panorami ─────────
  Object.keys(MK_GROUPS).forEach(function (gid) {
    $(gid).innerHTML = MK_GROUPS[gid].map(function (ic) { var d = mkDefaults(ic); return mkTile(ic, d.color, d.style); }).join('');
  });
  function setAddBusy(on) { $('addArrow').disabled = on; $('newMk').disabled = on; }
  $('newMk').onclick = function () {
    if (mode !== 'edit') setMode('edit');
    cancelDraw(); cancelPlace(true);
    var open = $('mkPick').hidden;
    $('mkPick').hidden = !open;
    $('newMk').classList.toggle('on', open);
    if (open) { sel = null; setPkTab(pkTab); renderPickColors(); renderPickTiles(); renderDoors(); refreshHotspots(); }
  };
  // „＋ Strelica“ — jedan klik: zadnja korištena premium strelica u zadnjoj boji
  var aaKey = '';
  function renderAddArrow() {
    var c = defColor(), k = lastArrow + '|' + c + '|' + (brandHex() || '');
    if (k === aaKey) return; aaKey = k;
    $('addArrowPrev').innerHTML = IgniPano.premTile('floor', lastArrow, c);
    $('addArrowSub').textContent = PF_NAME[lastArrow] + ' · ' + (c === 'brand' ? 'boja brenda' : (COLOR_NAME[c] || 'boja'));
  }
  $('addArrow').onclick = function () {
    if (mode !== 'edit') setMode('edit');
    cancelDraw(); cancelPlace(true);
    startPlace('s:' + lastArrow);
  };
  // izbornik: Premium / Klasične / Prolaz
  var pkTab = LS('igni_mk_tab') || 'prem';
  function setPkTab(t) {
    pkTab = t; LS('igni_mk_tab', t);
    Array.prototype.forEach.call($('pkTabs').children, function (b) { b.classList.toggle('on', b.getAttribute('data-t') === t); });
    Array.prototype.forEach.call(document.querySelectorAll('#mkPick .pk-pane'), function (p) { p.hidden = p.getAttribute('data-p') !== t; });
  }
  $('pkTabs').addEventListener('click', function (e) { var b = e.target.closest('[data-t]'); if (b) setPkTab(b.getAttribute('data-t')); });
  function renderPickColors() { if (!$('mkPick').hidden) $('pkColors').innerHTML = colorChips(defColor(), { premOnly: true }); }
  function renderPickTiles() {
    if ($('mkPick').hidden) return;
    var c = defColor();
    $('pkFloor').innerHTML = PF.map(function (k) {
      return '<button type="button" class="pk-tile f" data-ic="s:' + k + '" title="' + esc(PF_NAME[k]) + '">' + IgniPano.premTile('floor', k, c) +
        '<small>' + esc(PF_NAME[k]) + '</small></button>';
    }).join('');
    $('pkSigns').innerHTML = PS.map(function (k) {
      var t = IgniPano.premTile('sign', k, c, { icon: PS_ICON[k], label: PS_DEMO[k], sub: k === 'p-plq' ? 'Otvorena kuhinja' : undefined, action: 'scene',
                                                num: k === 'p-num' ? '61' : (k === 'p-dist' ? '12' : '') });
      return '<button type="button" class="pk-tile s" data-ic="z:' + k + '" title="' + esc(PS_NAME[k]) + '">' +
        '<span class="pk-demo">' + (isNewSign(k) ? fitTile(t) : t) + '</span>' +
        '<small><b>' + esc(PS_NAME[k]) + '</b>' + esc(PS_DESC[k]) + '</small></button>';
    }).join('');
    fitTiles($('pkSigns'));
  }
  $('pkColors').addEventListener('click', function (e) {
    var b = e.target.closest('[data-c]'); if (!b) return;
    var c = b.getAttribute('data-c');
    if (c === 'brand' && !brandHex()) { var inp = b.parentNode.querySelector('.brandC'); if (inp) inp.click(); return; }
    rememberColor(c);
  });
  $('pkColors').addEventListener('input', function (e) { if (e.target.classList.contains('brandC')) setBrandLive(e.target.value, false); });
  $('pkColors').addEventListener('change', function (e) { if (e.target.classList.contains('brandC')) { setBrandLive(e.target.value, true); rememberColor('brand'); } });
  $('mkPickX').onclick = function () { $('mkPick').hidden = true; $('newMk').classList.remove('on'); };
  $('mkPick').addEventListener('click', function (e) {
    var b = e.target.closest('[data-ic]'); if (!b) return;
    startPlace(b.getAttribute('data-ic'));
  });
  function startPlace(ic) {
    $('mkPick').hidden = true; $('newMk').classList.remove('on'); sel = null;
    placing = mkDefaults(ic); placing.pick = ic;
    if (placing.kind === 'floor' && PF.indexOf(placing.icon) >= 0) { lastArrow = placing.icon; LS('igni_mk_arrow', lastArrow); renderAddArrow(); }
    $('placeBox').hidden = false; setAddBusy(true);
    $('placeT').textContent = 'Postavljanje: ' + (MK_NAME[ic] || 'oznaka');
    var onFloor = placing.mount === 'floor';
    $('placeP').innerHTML = onFloor ? 'Klikni <b>na pod</b> u panorami, tamo gdje strelica treba da stoji. Kuda vodi, smjer i veličinu podesiš odmah poslije.'
      : 'Klikni u panorami gdje da stoji oznaka. Izgled, položaj (uspravno / pod / zid) i animaciju podesiš poslije.';
    hint(onFloor ? 'Klikni na pod gdje da stoji strelica. (Esc = odustani)' : 'Klikni gdje da stoji oznaka. (Esc = odustani)');
    V.setHandles(null); V.select(null);
    $('pv').classList.add('placing');
    renderDoors(); refreshHotspots();
  }
  function cancelPlace(silent) {
    $('mkPick').hidden = true; $('newMk').classList.remove('on');
    if (!placing) return;
    placing = null; $('placeBox').hidden = true; setAddBusy(false);
    $('pv').classList.remove('placing');
    if (!silent) { hint(''); renderDoors(); refreshHotspots(); }
  }
  $('placeCancel').onclick = function () { cancelPlace(); };
  function placeAt(lon, lat) {
    var p = placing, below = V.panoToWorld(lon, lat).pitch < -5;
    var mount = p.mount === 'floor' && !below ? (p.kind === 'floor' ? 'wall' : 'float') : p.mount;   // iznad horizonta nema poda
    if (mount !== p.mount) setTimeout(function () {
      toast(mount === 'wall' ? 'Kliknuto iznad poda — oznaka je stavljena na zid. Položaj možeš promijeniti.' : 'Kliknuto iznad poda — oznaka je uspravna.');
    }, 900);
    cancelPlace(true); hint('');
    var body = { kind: p.kind, points: [[lon, lat]], icon: p.icon, label: '', target_id: null, arrive: 'auto',
                 action: p.action, color: p.color, style: p.style, mount: mount, anim: p.anim, scale: 1, rot: 0, label_always: !!p.label_always, sub: '' };
    api('POST', '/scenes/' + cur.id + '/hotspots', body).then(function (r) {
      if (!r.ok) { toast(r.error, 'err'); renderDoors(); return; }
      T.hotspots.push(r.hotspot); sel = r.hotspot.id; applyPo(r);
      renderDoors(); refreshHotspots();
      if (body.action === 'scene') { toast((body.kind === 'floor' ? 'Strelica postavljena' : 'Oznaka postavljena') + ' — izaberi kuda vodi.'); setTimeout(function () { $('mkTarget').focus(); }, 50); }
      else { toast('Oznaka postavljena — upiši naslov i tekst.'); setTimeout(function () { $('mkLabel').focus(); }, 50); }
    });
  }

  // ───────── strelica nazad: iz ciljne panorame u ovu, isti izgled, okrenuta prema ovoj panorami ─────────
  function planDims(f) {
    return f && f.plan_url ? [f.plan_w, f.plan_h] : [GRID_W, Math.round(GRID_W * ((f && f.area_h) || 25) / ((f && f.area_w) || 40))];
  }
  // pravac strelice nazad u ciljnoj panorami t (yaw u njenom svijetu) ili null ako se ne zna
  function backYaw(h, from, t) {
    var c = hsCenter(h), w = V.panoToWorld(c.lon, c.lat);
    if (from.x != null && t.x != null && t.plan_offset != null && from.floor_id === t.floor_id) {
      var dm = planDims(floor(t.floor_id)), dx = (from.x - t.x) * dm[0], dy = (from.y - t.y) * dm[1];
      if (Math.hypot(dx, dy) > 1) return Math.atan2(dx, -dy) * 180 / Math.PI - t.plan_offset;
    }
    if (from.plan_offset != null && t.plan_offset != null) return w.yaw + from.plan_offset - t.plan_offset + 180;
    return null;
  }
  function backBody(h, from, t, yawBack) {
    var mount = mkMount(h), pitch = mount === 'floor' ? -28 : -4;
    var p = IgniPano.worldToPanoOf(yawBack, pitch, { tilt: t.tilt || 0, roll: t.roll || 0 });
    var body = { kind: h.kind, points: [[p.lon, p.lat]], target_id: from.id, label: from.name, arrive: 'auto', action: 'scene', rot: 0 };
    ['icon', 'color', 'style', 'mount', 'anim', 'scale', 'opacity', 'size', 'label_always', 'gsv', 'wall', 'sub', 'num', 'trans'].forEach(function (k) { if (h[k] !== undefined) body[k] = h[k]; });
    if (h.kind === 'icon' && hasDir(h.style)) body.flip = h.flip == 2 ? 2 : (h.flip ? 0 : 1);   // nazad = na drugu stranu (pravo ostaje pravo)
    return body;
  }
  function hasBack(h) { return T.hotspots.some(function (x) { return x.scene_id === h.target_id && x.target_id === h.scene_id; }); }
  function makeBackArrow(h) {
    var t = h.target_id ? scene(h.target_id) : null; if (!t) return;
    var from = cur, yawBack = backYaw(h, from, t);
    goThrough(h).then(function () {
      if (cur !== t) return;
      if (yawBack == null) yawBack = V.getView().yaw + 180;
      var mount = mkMount(h);
      api('POST', '/scenes/' + t.id + '/hotspots', backBody(h, from, t, yawBack)).then(function (r) {
        if (!r.ok) return toast(r.error, 'err');
        T.hotspots.push(r.hotspot); sel = r.hotspot.id; applyPo(r); renderDoors(); refreshHotspots();
        V.animateTo({ yaw: yawBack, pitch: mount === 'floor' ? -22 : 0 }, 600);
        toast('Strelica nazad u „' + from.name + '“ je postavljena — provjeri da stoji tačno u pravcu.');
      });
    });
  }
  $('mkBack').onclick = function () { var h = curMk(); if (h) makeBackArrow(h); };

  // ───────── automatska strelica nazad (09.12.2026): čim strelica dobije cilj, u cilju se (u pozadini) napravi strelica nazad.
  // Pravac: sa plana / iz smjera obje panorame; ako se ne zna — suprotno od ove strelice (kao da je kamera okrenuta isto).
  // Nikola je pomjera na tačno mjesto; brisanje strelice NE briše strelicu nazad.
  // Način (u browseru): ask = pitaj svaki put (podrazumijevano), auto = odmah bez pitanja, off = ne pravi
  var BM_KEY = 'tura.backMode';
  function backMode() {
    try { var m = localStorage.getItem(BM_KEY); if (m === 'ask' || m === 'auto' || m === 'off') return m; } catch (e) {}
    return 'ask';
  }
  $('mkBackMode').value = backMode();
  $('mkBackMode').onchange = function () {
    var m = this.value;
    try { localStorage.setItem(BM_KEY, m); } catch (e) {}
    toast(m === 'ask' ? 'Pitaću te svaki put da li da napravim strelicu nazad.' :
          m === 'auto' ? 'Strelica nazad će se praviti sama, bez pitanja.' : 'Strelica nazad se ne pravi sama (dugme „Napravi strelicu nazad“ ostaje).');
  };
  function backWanted(h) {
    return h && isMk(h) && (h.action || 'scene') === 'scene' && h.target_id && h.target_id !== cur.id && !hasBack(h) && scene(h.target_id);
  }
  function offerBack(h) {                            // posle izbora cilja
    if (!backWanted(h)) return;
    var m = backMode(); if (m === 'off') return;
    if (m === 'auto') return autoBack(h);
    var t = scene(h.target_id);
    askBox('Napraviti i strelicu nazad?', 'U panorami „' + t.name + '“ napraviću strelicu istog izgleda koja vodi nazad u „' + cur.name + '“. Posle je samo pomjeriš na tačno mjesto.',
      'Da, napravi', 'Ne', function () { autoBack(h); return true; });
  }
  function autoBack(h) {
    if (!backWanted(h)) return;
    var t = scene(h.target_id), from = cur; if (!t) return;
    var yawBack = backYaw(h, from, t);
    if (yawBack == null) { var c = hsCenter(h); yawBack = V.panoToWorld(c.lon, c.lat).yaw + 180; }
    api('POST', '/scenes/' + t.id + '/hotspots', backBody(h, from, t, yawBack)).then(function (r) {
      if (!r.ok) return toast('Strelica nazad nije napravljena: ' + r.error, 'err');
      var nh = r.hotspot;
      T.hotspots.push(nh); applyPo(r); renderDoors(); refreshHotspots();
      toast('Napravljena je i strelica nazad u „' + t.name + '“.', 'ok', { txt: 'Idi i provjeri', fn: function () {
        goThrough(h).then(function () {
          if (cur !== t) return;
          sel = nh.id; renderDoors(); refreshHotspots();
          var c2 = hsCenter(nh), w2 = V.panoToWorld(c2.lon, c2.lat);
          V.animateTo({ yaw: w2.yaw, pitch: Math.max(-55, Math.min(30, w2.pitch)) }, 600);
        });
      } });
    });
  }
  // isti izgled na sve iste oznake u turi
  $('mkApplyAll').onclick = function () {
    var h = curMk(); if (!h) return;
    var fl = h.kind === 'floor', prem = isPrem(h);
    var all = T.hotspots.filter(function (x) {
      if (x.id === h.id || !isMk(x) || x.kind !== h.kind) return false;
      if (fl) return true;
      return prem ? x.style === h.style : !isPrem(x);
    });
    if (!all.length) return toast(fl ? 'Nema drugih strelica u turi.' : 'Nema drugih ovakvih oznaka u turi.');
    var st = fl ? { icon: h.icon, color: h.color, anim: h.anim, scale: h.scale, opacity: h.opacity }
                : { style: h.style, color: h.color, anim: h.anim, scale: h.scale, opacity: h.opacity };
    if (!fl && prem) st.mount = h.mount;
    setTimeout(function () { $('mOk').className = 'btn primary'; }, 0);
    confirmBox(fl ? 'Isti izgled na sve strelice?' : 'Isti izgled na sve ovakve oznake?',
      (fl ? 'Oblik strelice, boja, animacija i veličina' : 'Izgled, boja, animacija i veličina') + ' kopiraju se na još ' + all.length + ' u cijeloj turi (sve panorame). Kuda vode i natpisi ostaju isti.', 'Primijeni', function () {
      return Promise.all(all.map(function (x) { return api('PUT', '/hotspots/' + x.id, st).then(function (d) { if (d.ok) for (var k in d.hotspot) x[k] = d.hotspot[k]; return d.ok; }); }))
        .then(function (r) { refreshHotspots(); renderDoors(); toast('Izgled primijenjen na ' + r.filter(Boolean).length + '.'); return true; });
    });
  };

  // radnja na klik (pregled, dugme „Isprobaj“)
  function runAction(h) {
    if (!h) return Promise.resolve();
    var a = isMk(h) ? (h.action || 'scene') : 'scene';
    if (a === 'scene') return goThrough(h).then(function () { if (mode === 'preview') pvGuide(cur, lastArrive ? 'arrive' : 'start'); });
    if (a === 'info') { V.showInfo({ title: h.label, text: h.info, prem: isPrem(h), color: h.color }); return Promise.resolve(); }
    if (a === 'url') { if (h.url) window.open(h.url, '_blank', 'noopener'); else toast('Oznaka nema link.', 'err'); }
    return Promise.resolve();
  }

  function saveDoor(h, data, msg) {
    return api('PUT', '/hotspots/' + h.id, data).then(function (d) {
      if (!d.ok) { toast(d.error, 'err'); return false; }
      for (var k in d.hotspot) h[k] = d.hotspot[k];
      applyPo(d);
      renderDoors(); refreshHotspots();
      if (msg) toast(msg);
      return true;
    });
  }
  $('dTarget').onchange = function () {
    var h = door(sel); if (!h) return;
    var tid = this.value ? parseInt(this.value, 10) : null, data = { target_id: tid };
    var t = tid ? scene(tid) : null;
    var oldT = h.target_id ? scene(h.target_id) : null;
    if (t && (!h.label || (oldT && h.label === oldT.name))) { data.label = t.name; $('dLabel').value = t.name; }
    saveDoor(h, data, 'Sačuvano.');
  };
  $('dLabel').addEventListener('change', function () { var h = door(sel); if (h) saveDoor(h, { label: this.value.trim() }, 'Natpis sačuvan.'); });
  $('dLabel').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); this.blur(); } });
  $('dArrive').onchange = function () { var h = door(sel); if (h) saveDoor(h, { arrive: this.value }, 'Sačuvano.'); };
  $('dTrans').onchange = function () { var h = door(sel); if (h) saveDoor(h, { trans: this.value || null }, 'Prelaz sačuvan — probaj „Prođi“.'); };
  $('dGo').onclick = function () { goThrough(door(sel)); };
  $('dDel').onclick = function () {
    var h = door(sel); if (!h) return;
    var mk = isMk(h), nm = h.label || (mk ? mkName(h) : 'Prolaz');
    confirmBox(mk ? (h.kind === 'floor' ? 'Obrisati strelicu?' : 'Obrisati oznaku?') : 'Obrisati prolaz?', '„' + nm + '“' + (targetName(h) ? ' → ' + targetName(h) : ''), 'Obriši', function () {
      return api('DELETE', '/hotspots/' + h.id).then(function (d) {
        if (!d.ok) return d.error;
        T.hotspots = T.hotspots.filter(function (x) { return x.id !== h.id; });
        sel = null; applyPo(d); renderDoors(); refreshHotspots(); toast(mk ? (h.kind === 'floor' ? 'Strelica obrisana.' : 'Oznaka obrisana.') : 'Prolaz obrisan.'); return true;
      });
    });
  };
  $('dRedraw').onclick = function () { var h = door(sel); if (h) startDraw({ redrawId: h.id }); };
  $('dBack').onclick = function () {
    var h = door(sel); if (!h || !h.target_id) return;
    pendingBack = cur.id;
    goThrough(h).then(function () { startDraw({ pendingTarget: pendingBack }); pendingBack = null; });
  };

  // pomjeranje tačaka (bijeli kružići)
  V.on('handle', function (e) {
    var h = door(parseInt(e.id, 10)); if (!h) return;
    if (isMk(h) && mkMount(h) === 'floor') {
      var w = V.panoToWorld(e.lon, e.lat);
      if (w.pitch > -5) { var q = V.worldToPano(w.yaw, -5); e.lon = q.lon; e.lat = q.lat; }
    }
    h.points[e.index] = [e.lon, e.lat];
    refreshHotspots();
    if (e.done) saveDoor(h, { points: h.points });
  });

  // ───────── crtanje ─────────
  $('newDoor').onclick = function () { if (mode !== 'edit') setMode('edit'); cancelPlace(true); startDraw({}); };
  function startDraw(o) {
    sel = o.redrawId || null;
    drawing = { points: [], redrawId: o.redrawId || null, pendingTarget: o.pendingTarget || null };
    V.setHandles(null); V.setDraft({ points: [] });
    $('drawBox').hidden = false; setAddBusy(true); $('doorForm').hidden = true; $('mkForm').hidden = true;
    updateDrawUi();
    hint(o.redrawId ? 'Precrtavanje: klikći nove uglove prolaza.' :
      (o.pendingTarget ? 'Prolaz nazad prema „' + esc((scene(o.pendingTarget) || {}).name) + '“: klikći uglove otvora.' : 'Klikći uglove otvora. Završi klikom na prvu (narandžastu) tačku ili Enter.'));
    renderDoors();
  }
  function updateDrawUi() {
    var n = drawing ? drawing.points.length : 0;
    $('drawN').textContent = n + (n === 1 ? ' tačka' : (n >= 2 && n <= 4 ? ' tačke' : ' tačaka'));
    $('drawDone').disabled = n < 3; $('drawUndo').disabled = n < 1;
  }
  function cancelDraw(silent) {
    if (!drawing) return;
    drawing = null; V.setDraft(null);
    $('drawBox').hidden = true; setAddBusy(false);
    if (!silent) { hint(''); renderDoors(); refreshHotspots(); }
  }
  function finishDraw() {
    if (!drawing || drawing.points.length < 3) return;
    var pts = drawing.points.slice(), d = drawing;
    // dupli klik doda istu tačku dva puta — ukloni duplikate na kraju
    while (pts.length > 3) {
      var a = pts[pts.length - 1], b = pts[pts.length - 2];
      if (Math.abs(a[0] - b[0]) < 0.3 && Math.abs(a[1] - b[1]) < 0.3) pts.pop(); else break;
    }
    cancelDraw(true); hint('');
    if (d.redrawId) {
      var h = door(d.redrawId);
      saveDoor(h, { points: pts }, 'Prolaz precrtan.').then(function () { sel = h.id; renderDoors(); refreshHotspots(); });
      return;
    }
    var body = { points: pts, label: '', target_id: null, arrive: 'auto' };
    if (d.pendingTarget) { body.target_id = d.pendingTarget; body.label = (scene(d.pendingTarget) || {}).name || ''; }
    api('POST', '/scenes/' + cur.id + '/hotspots', body).then(function (r) {
      if (!r.ok) { toast(r.error, 'err'); renderDoors(); return; }
      T.hotspots.push(r.hotspot); sel = r.hotspot.id; applyPo(r);
      renderDoors(); refreshHotspots();
      if (!d.pendingTarget) { toast('Prolaz nacrtan — izaberi kuda vodi.'); setTimeout(function () { $('dTarget').focus(); }, 50); }
      else toast('Prolaz nazad napravljen.');
    });
  }
  $('drawDone').onclick = finishDraw;
  $('drawUndo').onclick = function () { if (drawing && drawing.points.length) { drawing.points.pop(); V.setDraft({ points: drawing.points }); updateDrawUi(); } };
  $('drawCancel').onclick = function () { cancelDraw(); };
  V.on('draftclose', function () { finishDraw(); });
  document.addEventListener('keydown', function (e) {
    if (!$('modalBack').hidden) { if (e.key === 'Escape') closeModal(); return; }
    var typing = /INPUT|SELECT|TEXTAREA/.test((document.activeElement || {}).tagName || '');
    if (drawing) {
      if (e.key === 'Enter') { e.preventDefault(); finishDraw(); }
      else if (e.key === 'Escape') cancelDraw();
      else if (e.key === 'Backspace' && !typing) { e.preventDefault(); $('drawUndo').click(); }
    } else if (e.key === 'Escape' && (placing || !$('mkPick').hidden)) cancelPlace();
    else if (e.key === 'Escape' && !typing && document.querySelector('.ipv-card')) V.hideInfo();
    else if (e.key === 'Escape' && sel && !typing) { sel = null; renderDoors(); refreshHotspots(); }
  });

  // klik u panorami
  V.on('click', function (e) {
    if (drawing) {
      drawing.points.push([e.lon, e.lat]); V.setDraft({ points: drawing.points }); updateDrawUi();
      return;
    }
    if (placing) { placeAt(e.lon, e.lat); return; }
    if (e.hotspot) {
      var h = door(parseInt(e.hotspot, 10)); if (!h) return;
      if (mode === 'preview') runAction(h);
      else selectDoor(h.id, false);
      return;
    }
    V.hideInfo();
    if (mode === 'edit' && sel) { sel = null; renderDoors(); refreshHotspots(); }
  });
  V.on('dblclick', function () { if (drawing && drawing.points.length >= 3) finishDraw(); });

  // ───────── prolazak kroz vrata ─────────
  function goThrough(h) {
    if (!h) return Promise.resolve();
    var t = h.target_id ? scene(h.target_id) : null;
    if (!t) { toast((isMk(h) ? (h.kind === 'floor' ? 'Ova strelica' : 'Ova oznaka') : 'Ovaj prolaz') + ' još ne vodi nigdje — izaberi „Vodi u“.', 'err'); return Promise.resolve(); }
    V.hideInfo();
    var c = hsCenter(h), w = V.panoToWorld(c.lon, c.lat);
    var arrive = null;
    if (h.arrive === 'auto' && !t.view_lock && cur.plan_offset != null && t.plan_offset != null) {
      arrive = { yaw: w.yaw + cur.plan_offset - t.plan_offset, pitch: 0, fov: IgniPano.FOV_DEF };
    }
    lastArrive = !!arrive;
    return openScene(t.id, arrive, { pt: c, eff: h.trans || null });
  }

  // ───────── početni pogled ─────────
  function renderView() {
    var s = cur;
    $('viewInfo').innerHTML = s.view_yaw != null
      ? 'Postavljen: smjer ' + r1(s.view_yaw) + '°, nagib ' + r1(s.view_pitch) + '°, zum ' + Math.round(s.view_fov) + '°.'
      : 'Nije postavljen — panorama se otvara gledajući u sredinu slike.';
    $('viewLock').classList.toggle('on', !!s.view_lock);
    $('viewLock').title = s.view_lock ? 'Zaključano: slika se UVIJEK otvara na početnom pogledu, odakle god da dođeš. Klikni da otključaš.'
      : 'Otključano: kad dođeš preko strelice, gledaš u pravcu kretanja. Klikni da zaključaš na početni pogled.';
    $('viewLockTxt').textContent = s.view_lock ? 'Zaključan' : 'Otključan';
    if (s.view_lock) $('viewInfo').innerHTML += ' <b>🔒 Uvijek se otvara ovdje</b>, odakle god da dođeš.';
    var v2 = s.view2_yaw != null;
    $('view2Info').innerHTML = v2
      ? '<b>Pogled 2</b> (završni): smjer ' + r1(s.view2_yaw) + '°, nagib ' + r1(s.view2_pitch) + '°, zum ' + Math.round(s.view2_fov) + '°. Kod klijenta se kamera sama okrene na njega.'
      : 'Pogled 2 nije postavljen. Ako ga postaviš, kamera se kod klijenta posle ulaska sama okrene na njega.';
    $('viewGo2').hidden = $('viewDel2').hidden = !v2;
    $('sceneTurn').value = s.turn || '';
    var tn0 = $('sceneTurn').querySelector('option[value=""]');
    if (tn0) tn0.textContent = 'Kao u turi (' + (TURN_NAME[T.turn || 'mid'] || 'srednje') + ')';
    if (s.turn) $('viewInfo').innerHTML += ' Okretanje u ovoj slici: <b>' + TURN_NAME[s.turn] + '</b>.';
    $('viewSet2').textContent = v2 ? 'Postavi pogled 2 ponovo' : 'Postavi pogled 2';
  }
  function view2Of(s) { return { yaw: s.view2_yaw, pitch: s.view2_pitch || 0, fov: s.view2_fov || IgniPano.FOV_DEF }; }
  $('viewSet2').onclick = function () {
    var v = V.getView();
    api('PUT', '/scenes/' + cur.id, { view2_yaw: v.yaw, view2_pitch: v.pitch, view2_fov: v.fov }).then(function (d) {
      if (!d.ok) return toast(d.error, 'err');
      cur.view2_yaw = d.scene.view2_yaw; cur.view2_pitch = d.scene.view2_pitch; cur.view2_fov = d.scene.view2_fov;
      renderView(); toast(cur.view_yaw == null ? 'Pogled 2 sačuvan. Postavi i početni pogled (pogled 1).' : 'Pogled 2 sačuvan.');
    });
  };
  $('viewLock').onclick = function () {
    var on = !cur.view_lock;
    if (on && cur.view_yaw == null) return toast('Prvo postavi početni pogled (Postavi trenutni pogled), pa ga zaključaj.', 'err');
    api('PUT', '/scenes/' + cur.id, { view_lock: on }).then(function (d) {
      if (!d.ok) return toast(d.error, 'err');
      cur.view_lock = !!d.scene.view_lock; renderView();
      toast(on ? 'Zaključano — ova slika se uvijek otvara na početnom pogledu.' : 'Otključano — preko strelice se gleda u pravcu kretanja.');
    });
  };
  $('sceneTurn').onchange = function () {
    var v = this.value;
    api('PUT', '/scenes/' + cur.id, { turn: v || null }).then(function (d) {
      if (!d.ok) return toast(d.error, 'err');
      cur.turn = d.scene.turn || ''; renderView();
      toast(v ? 'Okretanje u ovoj slici: ' + TURN_NAME[v] + '.' : 'Ova slika se okreće kao cijela tura (' + TURN_NAME[T.turn || 'mid'] + ').');
    });
  };
  $('viewGo2').onclick = function () { if (cur.view2_yaw != null) V.animateTo(view2Of(cur), 900); };
  $('viewDel2').onclick = function () {
    api('PUT', '/scenes/' + cur.id, { view2_yaw: null }).then(function (d) {
      if (!d.ok) return toast(d.error, 'err');
      cur.view2_yaw = cur.view2_pitch = cur.view2_fov = null;
      renderView(); toast('Pogled 2 uklonjen.');
    });
  };
  $('viewSet').onclick = function () {
    var v = V.getView();
    api('PUT', '/scenes/' + cur.id, { view_yaw: v.yaw, view_pitch: v.pitch, view_fov: v.fov }).then(function (d) {
      if (!d.ok) return toast(d.error, 'err');
      cur.view_yaw = d.scene.view_yaw; cur.view_pitch = d.scene.view_pitch; cur.view_fov = d.scene.view_fov;
      renderView(); toast('Početni pogled sačuvan.');
    });
  };
  $('viewGo').onclick = function () { V.animateTo(startView(cur), 600); };

  // ───────── horizont ─────────
  function renderHorizon() {
    $('tiltR').value = cur.tilt || 0; $('tiltN').value = r1(cur.tilt || 0);
    $('rollR').value = cur.roll || 0; $('rollN').value = r1(cur.roll || 0);
  }
  var horT = null;
  function horChanged(tilt, roll, save) {
    cur.tilt = tilt; cur.roll = roll;
    V.setCorrection({ tilt: tilt, roll: roll });
    clearTimeout(horT);
    if (save) horT = setTimeout(function () {
      api('PUT', '/scenes/' + cur.id, { tilt: cur.tilt, roll: cur.roll }).then(function (d) {
        if (!d.ok) toast(d.error, 'err'); else toast('Horizont sačuvan.');
      });
    }, 400);
  }
  function bindPair(rangeId, numId, key) {
    $(rangeId).addEventListener('input', function () {
      $(numId).value = r1(+this.value);
      horChanged(key === 'tilt' ? +this.value : cur.tilt, key === 'roll' ? +this.value : cur.roll, false);
    });
    $(rangeId).addEventListener('change', function () { horChanged(cur.tilt, cur.roll, true); });
    $(numId).addEventListener('change', function () {
      var v = Math.max(-180, Math.min(180, parseFloat(this.value) || 0));
      this.value = v; $(rangeId).value = v;
      horChanged(key === 'tilt' ? v : cur.tilt, key === 'roll' ? v : cur.roll, true);
    });
  }
  bindPair('tiltR', 'tiltN', 'tilt'); bindPair('rollR', 'rollN', 'roll');
  $('horReset').onclick = function () { horChanged(0, 0, true); renderHorizon(); };
  $('gridOn').onchange = function () { V.setGrid(this.checked); };

  // ───────── smjer na tlocrtu (mini-plan) ─────────
  var planImg = new Image(), planImgUrl = null, mp = { box: null };
  planImg.onload = function () { drawMiniPlan(); };
  function drawMiniPlan() {
    if (!cur) return;
    var f = floor(cur.floor_id), cv = $('miniPlan'), wrap = $('miniPlanWrap');
    var W = wrap.clientWidth || 300, pw = f && f.plan_url ? f.plan_w : GRID_W, ph = f && f.plan_url ? f.plan_h : Math.round(GRID_W * (f.area_h || 25) / (f.area_w || 40));
    var H = Math.round(Math.min(260, W * ph / pw)), dpr = window.devicePixelRatio || 1;
    cv.width = W * dpr; cv.height = H * dpr; cv.style.width = W + 'px'; cv.style.height = H + 'px';
    var ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    var sc = Math.min(W / pw, H / ph), bw = pw * sc, bh = ph * sc, ox = (W - bw) / 2, oy = (H - bh) / 2;
    mp.box = { ox: ox, oy: oy, bw: bw, bh: bh, pw: pw, ph: ph };
    ctx.clearRect(0, 0, W, H);
    if (f && f.plan_url) {
      if (planImgUrl !== f.plan_url) { planImgUrl = f.plan_url; planImg.src = f.plan_url; }
      ctx.fillStyle = '#fff'; ctx.fillRect(ox, oy, bw, bh);
      if (planImg.complete && planImg.naturalWidth) ctx.drawImage(planImg, ox, oy, bw, bh);
    } else {
      ctx.fillStyle = '#12161c'; ctx.fillRect(ox, oy, bw, bh);
      ctx.strokeStyle = 'rgba(255,255,255,.07)'; ctx.lineWidth = 1;
      for (var gx = 0; gx <= pw; gx += 200) { ctx.beginPath(); ctx.moveTo(ox + gx * sc, oy); ctx.lineTo(ox + gx * sc, oy + bh); ctx.stroke(); }
      for (var gy = 0; gy <= ph; gy += 200) { ctx.beginPath(); ctx.moveTo(ox, oy + gy * sc); ctx.lineTo(ox + bw, oy + gy * sc); ctx.stroke(); }
    }
    // ostale panorame na etaži
    T.scenes.forEach(function (s) {
      if (s.floor_id !== cur.floor_id || s.x == null || s.id === cur.id) return;
      ctx.beginPath(); ctx.arc(ox + s.x * bw, oy + s.y * bh, 4, 0, Math.PI * 2);
      ctx.fillStyle = '#1d232c'; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(255,122,46,.7)'; ctx.stroke();
    });
    var placed = cur.x != null, has = cur.plan_offset != null;
    var manual = (cur.plan_src || (has ? 'manual' : 'auto')) === 'manual', pa = cur.plan_auto || {};
    $('planStatus').textContent = !placed ? 'nije na rasporedu' : (!has ? 'nije postavljen' : (manual ? 'ručno ✓' : 'automatski ✓'));
    $('planStatus').className = 'tag ' + (placed && has ? 'okt' : 'warn');
    $('planClear').hidden = !manual || !placed;
    var MANUAL_HOW = 'okreni pogled prema nečemu prepoznatljivom (prozor, ugao sobe), pa klikni tu istu tačku na planu ispod.';
    var help;
    if (!placed) help = 'Ova panorama još nije postavljena na raspored. Vrati se na <b>← Raspored</b> i prevuci je na plan — smjer se onda računa sam.';
    else if (manual) help = 'Smjer je postavljen <b>ručno</b> (klikom na plan) i ne mijenja se sam. „Vrati na automatski“ = računa se iz strelica. ' +
      'Za novi ručni smjer ' + MANUAL_HOW;
    else if (has && pa.n) help = 'Smjer se računa <b>sam</b> iz ' + pa.n + (pa.n % 10 >= 1 && pa.n % 10 <= 4 && !(pa.n % 100 >= 11 && pa.n % 100 <= 14) ? ' strelice' : ' strelica') +
      ' ka drugim panoramama na ovoj etaži' +
      (pa.spread > 30 ? ' — <b>pažnja:</b> strelice se ne slažu (razlika do ' + pa.spread + '°); provjeri da li stoje tačno u pravcu panorame u koju vode.' : '.') +
      ' Ako ne valja, ' + MANUAL_HOW;
    else if (has) help = 'Zadnji automatski izračunat smjer (sad nema strelice ka drugoj panorami na ovoj etaži). Ako ne valja, ' + MANUAL_HOW;
    else help = 'Dodaj bar jednu strelicu ka drugoj panorami na ovoj etaži i smjer se izračuna sam. Ili ručno: ' + MANUAL_HOW;
    $('planHelp').innerHTML = help;
    if (!placed) return;
    var cx = ox + cur.x * bw, cy = oy + cur.y * bh;
    if (cur.plan_offset != null) {               // čunj pogleda
      var v = V.getView(), ang = (v.yaw + cur.plan_offset) * Math.PI / 180;
      var half = Math.min(60, v.fov * 0.75) * Math.PI / 360, R = 46;
      ctx.beginPath(); ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, R, ang - half - Math.PI / 2, ang + half - Math.PI / 2);
      ctx.closePath();
      var gr = ctx.createRadialGradient(cx, cy, 2, cx, cy, R);
      gr.addColorStop(0, 'rgba(255,122,46,.55)'); gr.addColorStop(1, 'rgba(255,122,46,0)');
      ctx.fillStyle = gr; ctx.fill();
    }
    ctx.beginPath(); ctx.arc(cx, cy, 6, 0, Math.PI * 2);
    ctx.fillStyle = '#ff7a2e'; ctx.fill(); ctx.lineWidth = 2.5; ctx.strokeStyle = '#fff'; ctx.stroke();
  }
  var mpRaf = 0;
  V.on('view', function () { if (!mpRaf) mpRaf = requestAnimationFrame(function () { mpRaf = 0; drawMiniPlan(); drawEdMap(); }); });
  window.addEventListener('resize', drawMiniPlan);
  $('miniPlan').addEventListener('click', function (e) {
    if (!cur || cur.x == null || !mp.box) return;
    var r = this.getBoundingClientRect(), b = mp.box;
    var fx = (e.clientX - r.left - b.ox) / b.bw, fy = (e.clientY - r.top - b.oy) / b.bh;
    var dx = (fx - cur.x) * b.pw, dy = (fy - cur.y) * b.ph;
    if (Math.hypot(dx, dy) < 3) return toast('Klikni malo dalje od tačke panorame.', 'err');
    var heading = Math.atan2(dx, -dy) * 180 / Math.PI, offset = heading - V.getView().yaw;
    offset = ((offset + 180) % 360 + 360) % 360 - 180;
    api('PUT', '/scenes/' + cur.id, { plan_offset: offset }).then(function (d) {
      if (!d.ok) return toast(d.error, 'err');
      applyPo(d); renderDoorForm(); toast('Smjer postavljen ručno.');
    });
  });
  $('planClear').onclick = function () {
    api('PUT', '/scenes/' + cur.id, { plan_offset: null }).then(function (d) {
      if (!d.ok) return toast(d.error, 'err');
      applyPo(d); renderDoorForm();
      toast(cur.plan_offset != null ? 'Smjer se sada računa sam iz strelica.' : 'Nema strelice ka drugoj panorami na ovoj etaži — smjer nije postavljen.',
            cur.plan_offset != null ? '' : 'err');
    });
  };

  // sekcije forme (otvoreno / zatvoreno) — pamti se
  Array.prototype.forEach.call(document.querySelectorAll('.mf-sec'), function (d) {
    var k = 'igni_sec_' + d.closest('.door-form').id + '_' + d.getAttribute('data-s'), v = LS(k);
    if (v === '1') d.open = true; else if (v === '0') d.open = false;
    d.addEventListener('toggle', function () { LS(k, d.open ? '1' : '0'); });
  });

  // start
  loadTour().then(function () {
    if (!T) return;
    IgniPano.setBrand(brandHex());
    renderAddArrow();
    if (!scene(SID0)) { location.href = P + '/panel/tura/' + TID; return; }
    $('trSel').value = T.transition || 'walk';
    $('turnSel').value = T.turn || 'mid';
    trOpts();
    $('backLink').href = P + '/panel/tura/' + TID + '#f=' + scene(SID0).floor_id;
    openScene(SID0, null, false);
  });
  // link „← Raspored“ uvijek vodi na etažu trenutne panorame
  $('backLink').addEventListener('click', function () { if (cur) this.href = P + '/panel/tura/' + TID + '#f=' + cur.floor_id; });
})();
