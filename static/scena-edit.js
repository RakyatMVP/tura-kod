/* Virtuelna tura IGNI — editor panorame (faza 3, 23.10.2026; oznake 23.10.2026)
   Vrata (crtanje, natpis, cilj, pomjeranje tačaka), oznake (strelice, strelica na podu, info, link),
   početni pogled, horizont, smjer na tlocrtu, Pregled.
   30.10.2026: smjer na tlocrtu se računa sam iz strelica (server, plan_src auto/manual; ručno ostaje kao opcija),
   kvačica „Strelica na Google mapi“ kod svake strelice koja vodi u drugu panoramu (podrazumijevano uključena). */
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
  function toast(msg, kind) {
    var t = $('toast'); t.textContent = msg; t.className = 'toast show ' + (kind || 'ok');
    clearTimeout(toastT); toastT = setTimeout(function () { t.className = 'toast ' + (kind || 'ok'); }, 2600);
  }
  function r1(x) { return Math.round(x * 10) / 10; }

  // modal (samo potvrde)
  var modalSubmit = null;
  function confirmBox(title, sub, okText, fn) {
    $('mTitle').textContent = title; $('mSub').textContent = sub || ''; $('mSub').hidden = !sub;
    $('mBody').innerHTML = ''; $('mErr').hidden = true;
    $('mOk').textContent = okText; $('mOk').className = 'btn danger'; $('mOk').disabled = false;
    modalSubmit = fn; $('modalBack').hidden = false; setTimeout(function () { $('mOk').focus(); }, 30);
  }
  function closeModal() { $('modalBack').hidden = true; modalSubmit = null; }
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
  // početna podešavanja po vrsti znaka (sve se poslije može promijeniti)
  var NAV_ICONS = ['arrow-up', 'arrow-ur', 'arrow-right', 'arrow-down', 'arrow-left', 'arrow-ul', 'chevron-up', 'chevrons-up', 'stairs-up',
                   'stairs-down', 'circle', 'enter', 'home', 'bed', 'sofa', 'kitchen', 'bath', 'car', 'tree'];
  function mkDefaults(ic) {
    if (ic === 'floor') ic = 's:arrow';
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
  function mkName(h) { return MK_NAME[h.kind === 'floor' ? 's:' + h.icon : h.icon] || 'Oznaka'; }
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
  function openScene(id, view, viaTransition) {
    var s = scene(id); if (!s) return Promise.resolve();
    var go = function () {
      cur = s; sel = null; cancelDraw(true); cancelPlace(true);
      V.setHandles(null); V.select(null); V.setHotspots([]); V.hideInfo();
      updateCompass(s);
      renderHeader(); renderDoors(); renderView(); renderHorizon(); drawMiniPlan(); drawEdMap();
      history.replaceState(null, '', P + '/panel/tura/' + TID + '/scena/' + s.id);
      return V.load({ low: s.mob, high: BIG ? s.web : s.mob, full: BIG ? s.full : null }, { correction: { tilt: s.tilt || 0, roll: s.roll || 0 }, view: view || startView(s) })
        .then(function () { refreshHotspots(); preloadNeighbours(s); })
        .catch(function () { toast('Slika se ne može učitati.', 'err'); });
    };
    if (viaTransition && viaTransition.pt) return V.travel(viaTransition.pt, effect(), go);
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
      var t = scene(h.target_id); if (t) { var im = new Image(); im.src = t.mob; }
    });
  }

  // ───────── efekat prelaza (za cijelu turu) ─────────
  var TR_NAME = { walk: 'Hod naprijed', fly: 'Uletanje', fade: 'Pretapanje', black: 'Kroz crno', blur: 'Zamućenje', slide: 'Klizanje', none: 'Bez efekta' };
  $('trSel').onchange = function () {
    var v = this.value;
    api('PUT', '/tours/' + TID, { transition: v }).then(function (d) {
      if (!d.ok) return toast(d.error, 'err');
      T.transition = v;
      toast('Prelaz za cijelu turu: ' + TR_NAME[v] + '. Probaj u „Pregled“ klikom na vrata.');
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
    hint(m === 'preview' ? 'Pregled: ovako vidi posjetilac. Klikni na vrata ili oznaku.' : '');
    renderDoors(); refreshHotspots();
  }
  function hint(t) { $('pvHint').innerHTML = t || ''; $('pvHint').hidden = !t; }

  // ───────── vrata ─────────
  function refreshHotspots() {
    if (!cur) return;
    V.setHotspots(doorsOf(cur.id).map(function (h) {
      return { id: h.id, kind: h.kind || 'door', points: h.points, label: h.label,
               cls: (hsBroken(h) ? 'broken' : '') + (dHover && h.id === sel && !isMk(h) && mode === 'edit' ? ' hover' : ''),
               icon: h.icon, color: h.color, size: h.size, labelAlways: h.label_always, rot: h.rot,
               mount: h.mount, scale: h.scale, wall: h.wall, anim: h.anim, style: h.style, opacity: h.opacity,
               opacityH: h.opacity_h, edge: h.edge };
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
      var icon = mk ? mkBadge(mkKey(h), h.color, h.style) : '<svg class="ic"><use href="#i-door"/></svg>';
      var title = h.label || (mk ? mkName(h) : 'bez natpisa');
      var canGo = a !== 'none';
      return '<div class="door-row' + (h.id === sel ? ' sel' : '') + (hsBroken(h) ? ' broken' : '') + '" data-id="' + h.id + '">' + icon +
        '<div class="dr-main"><b>' + esc(title) + '</b><span>' + sub + '</span></div>' +
        (canGo ? '<button class="icon-btn" data-go="' + h.id + '" title="' + (a === 'scene' ? 'Prođi' : 'Isprobaj') + '"><svg><use href="#i-go"/></svg></button>' : '') + '</div>';
    }).join('') : (drawing || placing ? '' : '<div class="empty-sm">Ništa još. <b>+ Vrata</b> = nacrtaš prolaz preko vrata. <b>+ Oznaka</b> = strelica, tačka ili info ikona na jednom mjestu.</div>');
    renderDoorForm();
  }
  $('doorList').addEventListener('click', function (e) {
    var g = e.target.closest('[data-go]');
    if (g) { runAction(door(parseInt(g.getAttribute('data-go'), 10))); return; }
    var row = e.target.closest('.door-row'); if (!row) return;
    selectDoor(parseInt(row.getAttribute('data-id'), 10), true);
  });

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
    var t = h.target_id ? scene(h.target_id) : null;
    $('dGo').disabled = !t;
    var note = '';
    if (h.arrive === 'auto' && t && (cur.plan_offset == null || t.plan_offset == null))
      note = 'Za „nastavi u smjeru kretanja“ obje panorame trebaju imati postavljen <b>smjer na tlocrtu</b>. Dok se to ne postavi, koristi se početni pogled.';
    $('arriveNote').innerHTML = note; $('arriveNote').hidden = !note;
    $('dGsv').checked = onGoogle(h); $('dGsv').disabled = !t;
    // povratna vrata (ako u ciljnoj sobi još ne postoje vrata nazad)
    var back = t && !T.hotspots.some(function (x) { return x.scene_id === t.id && x.target_id === cur.id; });
    $('dBack').hidden = !back;
    if (back) $('dBackTxt').textContent = 'Napravi povratna vrata u „' + t.name + '“';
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
    if (!all.length) return toast('Nema drugih vrata u turi.');
    var st = { color: h.color, opacity: h.opacity, opacity_h: h.opacity_h, edge: h.edge, anim: h.anim };
    setTimeout(function () { $('mOk').className = 'btn primary'; }, 0);
    confirmBox('Primijeniti izgled na sva vrata?', 'Boja, providnost, ivica i animacija ovih vrata kopiraju se na još ' + all.length + ' vrata u turi.', 'Primijeni', function () {
      return Promise.all(all.map(function (x) { return api('PUT', '/hotspots/' + x.id, st).then(function (d) { if (d.ok) for (var k in d.hotspot) x[k] = d.hotspot[k]; return d.ok; }); }))
        .then(function (r) { refreshHotspots(); toast('Izgled primijenjen na ' + r.filter(Boolean).length + ' vrata.'); return true; });
    });
  };

  // ───────── forma oznake (fino podešavanje) ─────────
  function segSet(id, v) { Array.prototype.forEach.call($(id).children, function (b) { b.classList.toggle('on', b.getAttribute('data-v') === v); }); }
  function renderMkForm(h) {
    var fl = h.kind === 'floor', a = h.action || 'scene', mount = mkMount(h), style = fl ? 'bare' : (h.style || 'badge');
    segSet('mkAct', a);
    $('mkScene').hidden = a !== 'scene';
    if (a === 'scene') {
      $('mkTarget').innerHTML = targetOptions(h); $('mkArrive').value = h.arrive || 'auto';
      $('mkGsv').checked = onGoogle(h); $('mkGsv').disabled = !h.target_id;
    }
    $('mkInfoRow').hidden = a !== 'info'; $('mkUrlRow').hidden = a !== 'url';
    $('mkLabelT').textContent = a === 'info' ? 'Naslov (i natpis na oznaci)' : 'Natpis';
    $('mkLabel').placeholder = a === 'info' ? 'npr. Kuhinja Gorenje' : (a === 'url' ? 'npr. Pogledaj video' : 'npr. Kuhinja');
    if (document.activeElement !== $('mkLabel')) $('mkLabel').value = h.label || '';
    if (document.activeElement !== $('mkInfo')) $('mkInfo').value = h.info || '';
    if (document.activeElement !== $('mkUrl')) $('mkUrl').value = h.url || '';
    $('mkAlways').checked = !!h.label_always;
    // izgled
    $('mkStyleRow').hidden = fl;
    var all = []; Object.keys(MK_GROUPS).forEach(function (k) { MK_GROUPS[k].forEach(function (ic) { if ((ic.indexOf('s:') === 0) === fl) all.push(ic); }); });
    $('mkIcons').innerHTML = all.map(function (ic) { return mkTile(ic, h.color, style, ic === mkKey(h)); }).join('');
    $('mkIcons').classList.toggle('shapes', fl);
    segSet('mkStyle', style); segSet('mkMount', mount);
    var custom = !/^(orange|white|dark|blue|green|red|yellow|purple)$/.test(h.color || '');
    $('mkColors').innerHTML = MK_COLORS.map(function (c) {
      return '<button type="button" data-c="' + c[0] + '" title="' + c[1] + '" class="' + (c[0] === h.color ? 'on' : '') + '" style="background:' + IgniPano.colorCss(c[0]) + '"></button>';
    }).join('') + '<button type="button" class="mk-cust' + (custom ? ' on' : '') + '" title="Bilo koja boja"' + (custom ? ' style="background:' + h.color + '"' : '') +
      '><input type="color" id="mkColorC" value="' + (custom ? h.color : '#ff7a2e') + '"></button>';
    setSl('mkScale', Math.round((h.scale || 1) * 100));
    setSl('mkRot', Math.round(h.rot || 0));
    setSl('mkWall', Math.round(h.wall || 0));
    setSl('mkOp', Math.round((h.opacity != null ? h.opacity : 1) * 100));
    $('mkWallRow').hidden = mount !== 'wall';
    $('mkRotT').textContent = mount === 'floor' ? 'Smjer' : 'Rotacija';
    $('mkAnim').value = h.anim || 'none';
    $('mkTest').disabled = a === 'none' || hsBroken(h);
    $('mkTest').lastChild.textContent = a === 'scene' ? 'Prođi' : 'Isprobaj';
    $('mkHint').textContent = mount === 'floor' ? 'Uhvati oznaku mišem i prevuci je po podu. Smjer okrećeš klizačem ili strelicama ⟲ ⟳.'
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
  $('mkStyle').addEventListener('click', function (e) { var b = e.target.closest('[data-v]'), h = curMk(); if (b && h) saveDoor(h, { style: b.getAttribute('data-v') }); });
  $('mkMount').addEventListener('click', function (e) {
    var b = e.target.closest('[data-v]'), h = curMk(); if (!b || !h) return;
    var m = b.getAttribute('data-v'), data = { mount: m };
    if (m === 'floor') ensureOnFloor(h, data);
    saveDoor(h, data, m === 'floor' ? 'Oznaka je sada na podu.' : (m === 'wall' ? 'Oznaka je na zidu — podesi ugao zida.' : 'Oznaka je uspravna.'));
  });
  $('mkColors').addEventListener('click', function (e) {
    var b = e.target.closest('[data-c]'), h = curMk(); if (b && h) saveDoor(h, { color: b.getAttribute('data-c') });
  });
  $('mkColors').addEventListener('input', function (e) {
    if (e.target.id !== 'mkColorC') return;
    var h = curMk(); if (!h) return; h.color = e.target.value; refreshHotspots();
    e.target.parentNode.style.background = e.target.value;
  });
  $('mkColors').addEventListener('change', function (e) {
    if (e.target.id !== 'mkColorC') return;
    var h = curMk(); if (h) saveDoor(h, { color: e.target.value });
  });
  $('mkTarget').onchange = function () {
    var h = curMk(); if (!h) return;
    var tid = this.value ? parseInt(this.value, 10) : null, data = { target_id: tid };
    var t = tid ? scene(tid) : null, oldT = h.target_id ? scene(h.target_id) : null;
    if (t && (!h.label || (oldT && h.label === oldT.name))) { data.label = t.name; $('mkLabel').value = t.name; }
    saveDoor(h, data, 'Sačuvano.');
  };
  $('mkArrive').onchange = function () { var h = curMk(); if (h) saveDoor(h, { arrive: this.value }, 'Sačuvano.'); };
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
    ['icon', 'label', 'target_id', 'arrive', 'action', 'color', 'size', 'url', 'info', 'label_always', 'rot', 'mount', 'scale', 'wall', 'anim', 'style', 'opacity', 'gsv']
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
  $('newMk').onclick = function () {
    if (mode !== 'edit') setMode('edit');
    cancelDraw(); cancelPlace(true);
    var open = $('mkPick').hidden;
    $('mkPick').hidden = !open;
    if (open) { sel = null; renderDoors(); refreshHotspots(); }
  };
  $('mkPickX').onclick = function () { $('mkPick').hidden = true; };
  $('mkPick').addEventListener('click', function (e) {
    var b = e.target.closest('[data-ic]'); if (!b) return;
    startPlace(b.getAttribute('data-ic'));
  });
  function startPlace(ic) {
    $('mkPick').hidden = true; sel = null;
    placing = mkDefaults(ic); placing.pick = ic;
    $('placeBox').hidden = false; $('newDoor').disabled = true; $('newMk').disabled = true;
    $('placeT').textContent = 'Postavljanje: ' + (MK_NAME[ic] || 'oznaka');
    var onFloor = placing.mount === 'floor';
    $('placeP').innerHTML = onFloor ? 'Klikni <b>na pod</b> u panorami, tamo gdje oznaka treba da stoji. Smjer i veličinu podesiš poslije.'
      : 'Klikni u panorami gdje da stoji oznaka. Izgled, položaj (uspravno / pod / zid) i animaciju podesiš poslije.';
    hint(onFloor ? 'Klikni na pod gdje da stoji oznaka.' : 'Klikni gdje da stoji oznaka.');
    V.setHandles(null); V.select(null);
    $('pv').classList.add('placing');
    renderDoors(); refreshHotspots();
  }
  function cancelPlace(silent) {
    $('mkPick').hidden = true;
    if (!placing) return;
    placing = null; $('placeBox').hidden = true; $('newDoor').disabled = false; $('newMk').disabled = false;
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
                 action: p.action, color: p.color, style: p.style, mount: mount, anim: p.anim, scale: 1, rot: 0, label_always: false };
    api('POST', '/scenes/' + cur.id + '/hotspots', body).then(function (r) {
      if (!r.ok) { toast(r.error, 'err'); renderDoors(); return; }
      T.hotspots.push(r.hotspot); sel = r.hotspot.id; applyPo(r);
      renderDoors(); refreshHotspots();
      if (body.action === 'scene') { toast('Oznaka postavljena — izaberi kuda vodi.'); setTimeout(function () { $('mkTarget').focus(); }, 50); }
      else { toast('Oznaka postavljena — upiši naslov i tekst.'); setTimeout(function () { $('mkLabel').focus(); }, 50); }
    });
  }

  // radnja na klik (pregled, dugme „Isprobaj“)
  function runAction(h) {
    if (!h) return Promise.resolve();
    var a = isMk(h) ? (h.action || 'scene') : 'scene';
    if (a === 'scene') return goThrough(h);
    if (a === 'info') { V.showInfo({ title: h.label, text: h.info }); return Promise.resolve(); }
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
  $('dGo').onclick = function () { goThrough(door(sel)); };
  $('dDel').onclick = function () {
    var h = door(sel); if (!h) return;
    var mk = isMk(h), nm = h.label || (mk ? mkName(h) : 'bez natpisa');
    confirmBox(mk ? 'Obrisati oznaku?' : 'Obrisati vrata?', '„' + nm + '“' + (targetName(h) ? ' → ' + targetName(h) : ''), 'Obriši', function () {
      return api('DELETE', '/hotspots/' + h.id).then(function (d) {
        if (!d.ok) return d.error;
        T.hotspots = T.hotspots.filter(function (x) { return x.id !== h.id; });
        sel = null; applyPo(d); renderDoors(); refreshHotspots(); toast(mk ? 'Oznaka obrisana.' : 'Vrata obrisana.'); return true;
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
    $('drawBox').hidden = false; $('newDoor').disabled = true; $('newMk').disabled = true; $('doorForm').hidden = true; $('mkForm').hidden = true;
    updateDrawUi();
    hint(o.redrawId ? 'Precrtavanje: klikći nove uglove vrata.' :
      (o.pendingTarget ? 'Povratna vrata prema „' + esc((scene(o.pendingTarget) || {}).name) + '“: klikći uglove vrata.' : 'Klikći uglove vrata. Završi klikom na prvu (narandžastu) tačku ili Enter.'));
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
    $('drawBox').hidden = true; $('newDoor').disabled = false; $('newMk').disabled = false;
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
      saveDoor(h, { points: pts }, 'Vrata precrtana.').then(function () { sel = h.id; renderDoors(); refreshHotspots(); });
      return;
    }
    var body = { points: pts, label: '', target_id: null, arrive: 'auto' };
    if (d.pendingTarget) { body.target_id = d.pendingTarget; body.label = (scene(d.pendingTarget) || {}).name || ''; }
    api('POST', '/scenes/' + cur.id + '/hotspots', body).then(function (r) {
      if (!r.ok) { toast(r.error, 'err'); renderDoors(); return; }
      T.hotspots.push(r.hotspot); sel = r.hotspot.id; applyPo(r);
      renderDoors(); refreshHotspots();
      if (!d.pendingTarget) { toast('Vrata nacrtana — izaberi kuda vode.'); setTimeout(function () { $('dTarget').focus(); }, 50); }
      else toast('Povratna vrata napravljena.');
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
    if (!t) { toast((isMk(h) ? 'Ova oznaka' : 'Ova vrata') + ' još ne vode nigdje — izaberi „Vodi u“.', 'err'); return Promise.resolve(); }
    V.hideInfo();
    var c = hsCenter(h), w = V.panoToWorld(c.lon, c.lat);
    var arrive = null;
    if (h.arrive === 'auto' && cur.plan_offset != null && t.plan_offset != null) {
      arrive = { yaw: w.yaw + cur.plan_offset - t.plan_offset, pitch: 0, fov: IgniPano.FOV_DEF };
    }
    return openScene(t.id, arrive, { pt: c });
  }

  // ───────── početni pogled ─────────
  function renderView() {
    var s = cur;
    $('viewInfo').innerHTML = s.view_yaw != null
      ? 'Postavljen: smjer ' + r1(s.view_yaw) + '°, nagib ' + r1(s.view_pitch) + '°, zum ' + Math.round(s.view_fov) + '°.'
      : 'Nije postavljen — panorama se otvara gledajući u sredinu slike.';
  }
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

  // start
  loadTour().then(function () {
    if (!T) return;
    if (!scene(SID0)) { location.href = P + '/panel/tura/' + TID; return; }
    $('trSel').value = T.transition || 'walk';
    $('backLink').href = P + '/panel/tura/' + TID + '#f=' + scene(SID0).floor_id;
    openScene(SID0, null, false);
  });
  // link „← Raspored“ uvijek vodi na etažu trenutne panorame
  $('backLink').addEventListener('click', function () { if (cur) this.href = P + '/panel/tura/' + TID + '#f=' + cur.floor_id; });
})();
