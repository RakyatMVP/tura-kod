/* Virtuelna tura IGNI — javni pregled ture (faza 4, 23.10.2026)
   Ono što vidi klijent / kupac: puni ekran, vrata, etaže desno, mini-mapa, spisak soba, brojanje posjeta. */
(function () {
  'use strict';
  var P = document.body.getAttribute('data-prefix');
  var CODE = document.body.getAttribute('data-code');
  var BASE = P + '/t/' + CODE;
  var $ = function (id) { return document.getElementById(id); };
  var GRID_W = 1600, GRID_H = 1000;
  var SMALL = window.innerWidth < 640;
  var BIG = window.innerWidth >= 900 && !(window.matchMedia && matchMedia('(pointer:coarse)').matches);

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  var T = null, cur = null, busy = false;
  var V = IgniPano.create($('pv'));

  function scene(id) { for (var i = 0; i < T.scenes.length; i++) if (T.scenes[i].id === id) return T.scenes[i]; return null; }
  function floor(id) { for (var i = 0; i < T.floors.length; i++) if (T.floors[i].id === id) return T.floors[i]; return null; }
  function startView(s) {
    return { yaw: s.view_yaw != null ? s.view_yaw : 0, pitch: s.view_pitch != null ? s.view_pitch : 0, fov: s.view_fov || IgniPano.FOV_DEF };
  }
  function floorsWithScenes() { return T.floors.filter(function (f) { return T.scenes.some(function (s) { return s.floor_id === f.id; }); }); }

  // ───────── otvaranje sobe ─────────
  function effect() { return (T && T.transition) || 'walk'; }
  // via: false = odmah · true = prelaz (lista, mapa, etaže) · {pt} = prolazak kroz vrata/oznaku u toj tački
  function openScene(id, view, viaTransition) {
    var s = scene(id); if (!s) return Promise.resolve();
    var go = function () {
      var prevFloor = cur ? cur.floor_id : null;
      cur = s;
      V.setHotspots([]); V.hideInfo();
      var fl0 = floor(s.floor_id);
      V.setCompass(s.plan_offset != null && fl0 && fl0.north != null ? s.plan_offset - fl0.north : null);
      $('tRoom').textContent = s.name;
      document.title = s.name + ' · ' + T.name;
      history.replaceState(null, '', '#s=' + s.id);
      if (prevFloor !== s.floor_id) renderFloors();
      else markFloor();
      drawMap(); markList(); layoutMenu();
      stats.scene(s.id);
      return V.load({ low: s.mob, high: BIG ? s.web : s.mob, full: BIG ? s.full : null, mr: s.mr }, { correction: { tilt: s.tilt || 0, roll: s.roll || 0 }, view: view || startView(s) })
        .then(function () {
          V.setHotspots(T.hotspots.filter(function (h) { return h.scene_id === s.id; })
            .map(function (h) {
              return { id: h.id, kind: h.kind || 'door', points: h.points, label: h.label, icon: h.icon, color: h.color,
                       size: h.size, labelAlways: h.label_always, rot: h.rot, mount: h.mount, scale: h.scale,
                       wall: h.wall, anim: h.anim, style: h.style, opacity: h.opacity, opacityH: h.opacity_h, edge: h.edge,
                       sub: h.sub, action: h.action, flip: h.flip, num: h.num };
            }));
          preloadNeighbours(s);
        });
    };
    // pločice: dok traje okretanje ka strelici, već se skidaju oštre pločice nove panorame za pogled u kom stižeš
    if (viaTransition && s.mr && V.prefetch) V.prefetch(s.mr, view || startView(s), { tilt: s.tilt || 0, roll: s.roll || 0 });
    if (viaTransition && viaTransition.pt) return V.travel(viaTransition.pt, viaTransition.eff || effect(), go);
    return viaTransition ? V.transition(go, { effect: effect() }) : go();
  }
  function preloadNeighbours(s) {
    T.hotspots.forEach(function (h) {
      if (h.scene_id !== s.id || !isNav(h)) return;
      var t = scene(h.target_id); if (!t) return;
      if (t.mr && V.prefetch) V.prefetch(t.mr);          // samo mala slika (oko 150 KB)
      else { var im = new Image(); im.src = t.mob; }
    });
  }

  function isNav(h) { return !h.kind || h.kind === 'door' || (h.action || 'scene') === 'scene'; }
  function goThrough(h) {
    if (busy || !h) return;
    var t = scene(h.target_id); if (!t) return;
    busy = true; stopSpin(); V.hideInfo();
    var c = h.kind && h.kind !== 'door' ? { lon: h.points[0][0], lat: h.points[0][1] } : IgniPano.polygonCenter(h.points);
    var w = V.panoToWorld(c.lon, c.lat);
    var arrive = null;
    // katanac na slici (view_lock): uvijek početni pogled, odakle god da dođeš
    if (h.arrive === 'auto' && !t.view_lock && cur.plan_offset != null && t.plan_offset != null)
      arrive = { yaw: w.yaw + cur.plan_offset - t.plan_offset, pitch: 0, fov: IgniPano.FOV_DEF };
    openScene(t.id, arrive, { pt: c, eff: h.trans || null })
      .then(function () { busy = false; guide(t, arrive ? 'arrive' : 'start'); }, function () { busy = false; });
  }
  function jumpTo(id) {
    if (busy || !id || (cur && cur.id === id)) return;
    busy = true; stopSpin();
    openScene(id, null, true).then(function () { busy = false; guide(scene(id), 'start'); }, function () { busy = false; });
  }

  function runAction(h) {
    var a = isNav(h) ? 'scene' : h.action;
    if (a === 'scene') return goThrough(h);
    stopSpin();
    if (a === 'info') V.showInfo({ title: h.label, text: h.info, prem: IgniPano.isPrem(h), color: h.color });
    else if (a === 'url' && h.url) window.open(h.url, '_blank', 'noopener');
  }
  V.on('click', function (e) {
    if (!e.hotspot) { V.hideInfo(); return; }
    var id = parseInt(e.hotspot, 10);
    for (var i = 0; i < T.hotspots.length; i++) if (T.hotspots[i].id === id) return runAction(T.hotspots[i]);
  });

  // ───────── etaže (desno) ─────────
  function renderFloors() {
    var fl = floorsWithScenes();
    $('floors').hidden = fl.length < 2 || !!(UI && UI.menu && UI.menu.on);
    if (fl.length < 2) return;
    $('floors').innerHTML = '<div class="fl-h"><svg><use href="#j-layers"/></svg>Etaže</div>' +
      fl.slice().reverse().map(function (f) {          // gornja etaža gore
        return '<button class="fl' + (cur && f.id === cur.floor_id ? ' on' : '') + '" data-f="' + f.id + '">' + esc(f.name) + '</button>';
      }).join('');
  }
  function markFloor() {
    Array.prototype.forEach.call($('floors').querySelectorAll('.fl'), function (b) {
      b.classList.toggle('on', cur && +b.getAttribute('data-f') === cur.floor_id);
    });
  }
  $('floors').addEventListener('click', function (e) {
    var b = e.target.closest('.fl'); if (!b) return;
    var fid = +b.getAttribute('data-f');
    if (cur && fid === cur.floor_id) return;
    var st = scene(T.start_scene_id);
    var target = (st && st.floor_id === fid) ? st : T.scenes.filter(function (s) { return s.floor_id === fid; })[0];
    if (target) jumpTo(target.id);
  });

  // ───────── mini-mapa ─────────
  var planImg = new Image(), planUrl = null, mmBox = null, mmHidden = SMALL;
  planImg.onload = function () { drawMap(); };
  function drawMap() {
    if (!cur) return;
    var f = floor(cur.floor_id);
    var placed = T.scenes.filter(function (s) { return s.floor_id === cur.floor_id && s.x != null; });
    var show = placed.length >= 2 || (f && f.plan_url && placed.length);
    $('mm').hidden = !show || mmHidden; $('mmOpen').hidden = !show || !mmHidden;
    if (!show || mmHidden) return;
    $('mmFloor').textContent = floorsWithScenes().length > 1 && f ? f.name : 'Mapa';
    var cv = $('mmCanvas'), W = $('mm').clientWidth || 260;
    var pw = f && f.plan_url ? f.plan_w : GRID_W, ph = f && f.plan_url ? f.plan_h : Math.round(GRID_W * (f.area_h || 25) / (f.area_w || 40));
    var H = Math.round(Math.min(SMALL || window.innerHeight < 650 ? 140 : 200, W * ph / pw)), dpr = window.devicePixelRatio || 1;
    cv.width = W * dpr; cv.height = H * dpr; cv.style.width = W + 'px'; cv.style.height = H + 'px';
    var ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
    var pad = 8, sc = Math.min((W - pad * 2) / pw, (H - pad * 2) / ph), bw = pw * sc, bh = ph * sc, ox = (W - bw) / 2, oy = (H - bh) / 2;
    mmBox = { ox: ox, oy: oy, bw: bw, bh: bh };
    if (f && f.plan_url) {
      if (planUrl !== f.plan_url) { planUrl = f.plan_url; planImg.src = f.plan_url; }
      ctx.fillStyle = 'rgba(255,255,255,.92)'; roundRect(ctx, ox, oy, bw, bh, 6); ctx.fill();
      if (planImg.complete && planImg.naturalWidth) { ctx.save(); roundRect(ctx, ox, oy, bw, bh, 6); ctx.clip(); ctx.drawImage(planImg, ox, oy, bw, bh); ctx.restore(); }
    }
    // veze
    ctx.strokeStyle = f && f.plan_url ? 'rgba(255,122,46,.75)' : 'rgba(255,179,107,.6)'; ctx.lineWidth = 2;
    T.hotspots.forEach(function (h) {
      var a = scene(h.scene_id), b = isNav(h) ? scene(h.target_id) : null;
      if (!a || !b || a.floor_id !== cur.floor_id || b.floor_id !== cur.floor_id || a.x == null || b.x == null || h.scene_id > h.target_id) return;
      ctx.beginPath(); ctx.moveTo(ox + a.x * bw, oy + a.y * bh); ctx.lineTo(ox + b.x * bw, oy + b.y * bh); ctx.stroke();
    });
    // čunj pogleda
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
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  $('mmCanvas').addEventListener('click', function (e) {
    if (!mmBox || !cur) return;
    var r = this.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top, best = null, bd = 18;
    T.scenes.forEach(function (s) {
      if (s.floor_id !== cur.floor_id || s.x == null) return;
      var d = Math.hypot(mmBox.ox + s.x * mmBox.bw - mx, mmBox.oy + s.y * mmBox.bh - my);
      if (d < bd) { bd = d; best = s; }
    });
    if (best) jumpTo(best.id);
  });
  $('mmClose').onclick = function () { mmHidden = true; drawMap(); layoutMenu(); };
  $('mmOpen').onclick = function () { mmHidden = false; drawMap(); layoutMenu(); };
  var mmRaf = 0;
  V.on('view', function () { if (!mmRaf) mmRaf = requestAnimationFrame(function () { mmRaf = 0; drawMap(); }); });
  window.addEventListener('resize', function () { drawMap(); });

  // ───────── spisak soba ─────────
  function renderList() {
    var html = '', fl = floorsWithScenes();
    fl.forEach(function (f) {
      if (fl.length > 1) html += '<div class="dr-floor">' + esc(f.name) + '</div>';
      T.scenes.forEach(function (s) {
        if (s.floor_id !== f.id) return;
        html += '<button class="dr-item" data-s="' + s.id + '"><img src="' + esc(s.thumb) + '" alt="" loading="lazy"><span>' + esc(s.name) + '</span></button>';
      });
    });
    $('drBody').innerHTML = html;
  }
  function markList() {
    Array.prototype.forEach.call($('drBody').querySelectorAll('.dr-item'), function (b) {
      b.classList.toggle('on', cur && +b.getAttribute('data-s') === cur.id);
    });
    markMenu();
  }
  function openDrawer(on) { $('drawer').hidden = !on; $('scrim').hidden = !on; }
  $('bList').onclick = function () { openDrawer($('drawer').hidden); };
  $('drClose').onclick = function () { openDrawer(false); };
  $('scrim').onclick = function () { openDrawer(false); };
  $('drBody').addEventListener('click', function (e) {
    var b = e.target.closest('.dr-item'); if (!b) return;
    openDrawer(false); jumpTo(+b.getAttribute('data-s'));
  });

  // ───────── puni ekran, zum, tastatura ─────────
  var fsOk = !!(document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen);
  $('bFull').hidden = !fsOk;
  $('bFull').onclick = function () {
    var d = document, el = d.documentElement;
    if (d.fullscreenElement || d.webkitFullscreenElement) (d.exitFullscreen || d.webkitExitFullscreen).call(d);
    else (el.requestFullscreen || el.webkitRequestFullscreen).call(el);
  };
  document.addEventListener('fullscreenchange', function () {
    $('bFull').querySelector('use').setAttribute('href', document.fullscreenElement ? '#j-exit' : '#j-full');
  });
  $('zIn').onclick = function () { userAct(); V.animateTo({ fov: V.getView().fov / 1.3 }, 250); };
  $('zOut').onclick = function () { userAct(); V.animateTo({ fov: V.getView().fov * 1.3 }, 250); };
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') { openDrawer(false); V.hideInfo(); }
    var v = V.getView(), step = e.shiftKey ? 30 : 10;
    if (e.key === 'ArrowLeft') { userAct(); V.animateTo({ yaw: v.yaw - step }, 200); }
    if (e.key === 'ArrowRight') { userAct(); V.animateTo({ yaw: v.yaw + step }, 200); }
    if (e.key === 'ArrowUp') { userAct(); V.animateTo({ pitch: v.pitch + step }, 200); }
    if (e.key === 'ArrowDown') { userAct(); V.animateTo({ pitch: v.pitch - step }, 200); }
    if (e.key === '+' || e.key === '=') $('zIn').click();
    if (e.key === '-') $('zOut').click();
  });

  // ───────── lagana rotacija dok posjetilac ne dirne sliku ─────────
  var spinRaf = 0, spinOn = false;
  function startSpin() {
    spinOn = true; var last = performance.now();
    var step = function (now) {
      if (!spinOn) return;
      var dt = Math.min(50, now - last); last = now;
      if (document.visibilityState === 'visible') V.setView({ yaw: V.getView().yaw + dt * 0.006 });
      spinRaf = requestAnimationFrame(step);
    };
    spinRaf = requestAnimationFrame(step);
  }
  function stopSpin() { spinOn = false; cancelAnimationFrame(spinRaf); }
  ['pointerdown', 'wheel', 'touchstart'].forEach(function (ev) { $('pv').addEventListener(ev, stopSpin, { passive: true }); });

  // ───────── vođenje pogleda (08.12.2026) ─────────
  // Dolazak preko strelice: prvo gledaš u pravcu kretanja, pa se kamera sama okrene na završni pogled
  // (pogled 2 ako postoji, inače početni). Otvaranje na početnom pogledu: ako postoji pogled 2, kamera krene na njega.
  // Kad posjetilac pomjeri sliku, ostaje gdje je ostavio; posle 5 s mirovanja kamera se vrati na završni pogled.
  // Brzina po turi (T.turn): off | slow | mid | fast. U editoru ovoga nema — samo u javnoj turi.
  var TURN_SPEED = { slow: [14, 3800, 13000], mid: [24, 2600, 8000], fast: [42, 1600, 5000] };   // [°/s, najkraće ms, najduže ms] — 08.12.2026: sve duplo sporije   // [stepeni u sekundi, najkraće ms]
  // blago ubrzanje na početku i usporavanje na kraju (bez trzaja) — „smootherstep“; ko je u sistemu tražio manje pokreta → kratko
  var SMOOTH = function (t) { return t * t * t * (t * (t * 6 - 15) + 10); };
  var REDUCED = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  var gTimer = 0, idleTimer = 0, dragging = false;
  function speedOf(s) { return (s && s.turn) || (T && T.turn) || 'mid'; }      // slika ima prednost nad turom
  function turnOn() { return !!(T && cur && speedOf(cur) !== 'off'); }
  function view1(s) { return s && s.view_yaw != null ? { yaw: s.view_yaw, pitch: s.view_pitch || 0, fov: s.view_fov || IgniPano.FOV_DEF } : null; }
  function view2(s) { return s && s.view2_yaw != null ? { yaw: s.view2_yaw, pitch: s.view2_pitch || 0, fov: s.view2_fov || IgniPano.FOV_DEF } : null; }
  function finalView(s) { return view2(s) || view1(s); }
  function turnTo(v) {
    var c = V.getView();
    var deg = Math.max(Math.abs(IgniPano.wrap(v.yaw - c.yaw)), Math.abs(v.pitch - c.pitch), Math.abs(v.fov - c.fov) * 0.6);
    if (deg < 1.5) return;
    var sp = TURN_SPEED[speedOf(cur)] || TURN_SPEED.mid;
    V.animateTo(v, REDUCED ? 300 : Math.min(sp[2], Math.max(sp[1], deg / sp[0] * 1000)), SMOOTH);
  }
  function guide(s, mode) {
    clearTimeout(gTimer); clearTimeout(idleTimer);
    if (!turnOn() || !s || cur !== s) return false;
    var f = finalView(s); if (!f) return false;
    if (mode === 'arrive' || view2(s)) gTimer = setTimeout(function () { if (cur === s && !busy && !dragging) turnTo(f); }, mode === 'arrive' ? 500 : 800);
    return true;
  }
  function armIdle() {
    clearTimeout(idleTimer);
    if (turnOn() && finalView(cur)) idleTimer = setTimeout(idleBack, 5000);
  }
  function idleBack() {
    if (!turnOn() || busy || dragging) return;
    if (document.visibilityState !== 'visible' || $('pv').querySelector('.ipv-card')) { idleTimer = setTimeout(idleBack, 2000); return; }
    var f = finalView(cur); if (f) turnTo(f);
  }
  function userAct() { stopSpin(); clearTimeout(gTimer); armIdle(); }
  $('pv').addEventListener('pointerdown', function () { dragging = true; clearTimeout(gTimer); clearTimeout(idleTimer); }, { passive: true });
  $('pv').addEventListener('touchstart', function () { dragging = true; clearTimeout(gTimer); clearTimeout(idleTimer); }, { passive: true });
  ['pointerup', 'pointercancel', 'touchend'].forEach(function (ev) {
    window.addEventListener(ev, function () { if (dragging) { dragging = false; armIdle(); } }, { passive: true });
  });
  $('pv').addEventListener('wheel', function () { clearTimeout(gTimer); armIdle(); }, { passive: true });

  // ───────── brojanje posjeta (bez kolačića; admini se ne broje) ─────────
  var stats = (function () {
    var vid = null, key = null, sceneId = null, acc = 0, last = performance.now(), started = false, queue = [];
    function tick() {
      var now = performance.now();
      if (document.visibilityState === 'visible') acc += (now - last) / 1000;
      last = now;
    }
    function body(a, extra) {
      tick();
      var sec = Math.min(60, Math.floor(acc)); acc -= sec;
      var o = { a: a, vid: vid, key: key, sid: sceneId, sec: sec };
      for (var k in extra) o[k] = extra[k];
      return JSON.stringify(o);
    }
    function post(txt, beacon) {
      if (beacon && navigator.sendBeacon) { try { navigator.sendBeacon(BASE + '/v', txt); return; } catch (e) { /* */ } }
      fetch(BASE + '/v', { method: 'POST', body: txt, keepalive: true, credentials: 'same-origin', headers: { 'Content-Type': 'text/plain' } }).catch(function () {});
    }
    function start(sid) {
      started = true; sceneId = sid;
      if (/[?&]demo=1\b/.test(location.search)) return;   // pregled sa stranice „Primjeri ugradnje“ — ne broji se
      var emb = false; try { emb = window.top !== window.self; } catch (e) { emb = true; }
      fetch(BASE + '/v', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'text/plain' },
        body: JSON.stringify({ a: 'start', sid: sid, ref: document.referrer || '', emb: emb ? 1 : 0 }) })
        .then(function (r) { return r.json(); })
        .then(function (d) {
          if (!d.ok || d.skip) return;
          vid = d.vid; key = d.key; last = performance.now(); acc = 0;
          queue.forEach(function (sidq) { sceneId = sidq; post(body('scene')); }); queue = [];
          setInterval(function () { if (vid && document.visibilityState === 'visible') post(body('ping')); }, 15000);
        }).catch(function () {});
    }
    return {
      scene: function (sid) {
        if (!started) return start(sid);
        if (!vid) { queue.push(sid); return; }
        var txt = body('scene', {}); sceneId = sid;
        var o = JSON.parse(txt); o.sid = sid; post(JSON.stringify(o));
      },
      flush: function () { if (vid) post(body('ping'), true); }
    };
  })();
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') stats.flush(); });
  window.addEventListener('pagehide', function () { stats.flush(); });

  // ───────── IZGLED ZA KLIJENTA: meni sa lijeve strane, naslov, dugmad dolje ─────────
  var UI = null, smOpen = false;
  var BTN = IgniBar.BTN;

  var jtT;
  function jtoast(t) { var e = $('jtoast'); e.textContent = t; e.classList.add('on'); clearTimeout(jtT); jtT = setTimeout(function () { e.classList.remove('on'); }, 2400); }
  function hexA(hex, a) { var r = parseInt(hex.substr(1, 2), 16), g = parseInt(hex.substr(3, 2), 16), b = parseInt(hex.substr(5, 2), 16); return 'rgba(' + r + ',' + g + ',' + b + ',' + a + ')'; }
  function applyUI(u) {
    UI = u || {};
    var m = UI.menu || {}, app = $('app');
    // naslov gore lijevo
    $('tTitle').hidden = UI.title && UI.title.on === false;
    // meni
    var menuOn = !!m.on;
    app.classList.toggle('has-menu', menuOn);
    if (menuOn) {
      var sm = $('smenu'), dark = m.theme === 'dark', op = m.opacity != null ? m.opacity : 0.9;
      sm.style.setProperty('--sm-bg', dark ? 'rgba(16,18,22,' + op + ')' : 'rgba(255,255,255,' + op + ')');
      sm.style.setProperty('--sm-ink', dark ? '#eef0f3' : '#1b1d21');
      sm.style.setProperty('--sm-mut', dark ? 'rgba(238,240,243,.6)' : 'rgba(27,29,33,.6)');
      sm.style.setProperty('--sm-line', dark ? 'rgba(255,255,255,.1)' : 'rgba(0,0,0,.09)');
      sm.style.setProperty('--sm-hov', dark ? 'rgba(255,255,255,.08)' : 'rgba(0,0,0,.06)');
      sm.style.setProperty('--sm-acc', m.accent || '#a57c2c');
      sm.style.setProperty('--sm-acc-bg', hexA(m.accent || '#a57c2c', dark ? .22 : .12));
      sm.className = 'smenu sh-' + (m.shape || 'soft') + (dark ? ' dark' : ' light');
      $('smLogo').innerHTML = UI.logo_url ? '<img src="' + esc(UI.logo_url) + '" alt="' + esc(T.name) + '">'
        : '<div class="sm-name">' + esc(T.name) + '</div>' + (T.client ? '<div class="sm-client">' + esc(T.client) + '</div>' : '');
      renderMenu();
      setMenu(m.open !== false && !SMALL);
      $('floors').hidden = true; $('bList').hidden = true;
    }
    // dugmad dolje
    var btns = (UI.buttons || []).filter(function (b) { return b.on && BTN[b.type] && (b.value || b.type === 'share' || b.type === 'fullscreen'); });
    var bar = $('jbar'), barOn = !!(UI.bar && UI.bar.on && btns.length), bo = UI.bar || {};
    app.classList.toggle('has-bar', barOn); bar.hidden = !barOn;
    if (barOn) {
      var an = bo.anim === false ? 'none' : (bo.anim === true || !bo.anim ? 'hop' : bo.anim);
      IgniBar.render(bar, btns, { style: bo.style || 'white', size: bo.size || 'm', opacity: bo.opacity != null ? bo.opacity : 1, anim: an,
                                   accent: (UI.menu && UI.menu.accent) || '#a57c2c' });
      bar._btns = btns;
      app.classList.toggle('bar-l', bo.size === 'l');
    }
  }
  $('jbar').addEventListener('click', function (e) {
    var el = e.target.closest('[data-b]'); if (!el) return;
    var type = el.getAttribute('data-b'), b = null;
    ($('jbar')._btns || []).forEach(function (x) { if (x.type === type) b = x; });
    if (!b) return;
    var v = b.value || '';
    if (type === 'email') location.href = 'mailto:' + v;
    else if (type === 'phone') location.href = 'tel:' + v;
    else if (type === 'whatsapp') window.open('https://wa.me/' + v.replace(/\D/g, ''), '_blank', 'noopener');
    else if (type === 'fullscreen') $('bFull').click();
    else if (type === 'share') {
      var url = location.href.split('#')[0];
      if (navigator.share) navigator.share({ title: T.name, url: url }).catch(function () {});
      else if (navigator.clipboard) navigator.clipboard.writeText(url).then(function () { jtoast('Link je kopiran — možeš ga nalijepiti bilo gdje.'); }, function () { jtoast(url); });
      else jtoast(url);
    } else if (v) window.open(v, '_blank', 'noopener');
  });
  // meni: etaže kao harmonika, sobe ispod
  var smExp = {};
  function renderMenu() {
    var fl = floorsWithScenes(), html = '', mm = UI.menu || {};
    if (mm.mode === 'custom' && mm.items && mm.items.length) {          // meni koji je admin sam složio
      var it = function (n, cls) {
        return scene(n.scene_id) ? '<button class="sm-it' + (cls || '') + '" data-s="' + n.scene_id + '">' + esc(n.label || scene(n.scene_id).name) + '</button>' : '';
      };
      mm.items.forEach(function (n, gi) {
        if (Array.isArray(n.children)) {
          var sub = n.children.map(function (c) { return it(c); }).join('');
          if (!sub && !scene(n.scene_id)) return;
          html += '<div class="sm-fl" data-f="g' + gi + '"><button class="sm-fh" data-fh="g' + gi + '"' + (scene(n.scene_id) ? ' data-gs="' + n.scene_id + '"' : '') + '><span>' + esc(n.label) + '</span>' +
            '<svg viewBox="0 0 24 24"><path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>' +
            '<div class="sm-sub">' + sub + '</div></div>';
        } else html += it(n, ' top');
      });
      $('smList').innerHTML = html; markMenu(); return;
    }
    if (fl.length < 2) {
      html = T.scenes.map(function (s) { return '<button class="sm-it" data-s="' + s.id + '">' + esc(s.name) + '</button>'; }).join('');
    } else {
      fl.forEach(function (f) {
        var list = T.scenes.filter(function (s) { return s.floor_id === f.id; });
        if (list.length === 1) { html += '<button class="sm-it top" data-s="' + list[0].id + '">' + esc(list[0].name) + '</button>'; return; }
        html += '<div class="sm-fl" data-f="' + f.id + '"><button class="sm-fh" data-fh="' + f.id + '"><span>' + esc(f.name) + '</span>' +
          '<svg viewBox="0 0 24 24"><path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>' +
          '<div class="sm-sub">' + list.map(function (s) { return '<button class="sm-it" data-s="' + s.id + '">' + esc(s.name) + '</button>'; }).join('') + '</div></div>';
      });
    }
    $('smList').innerHTML = html;
    markMenu();
  }
  function markMenu() {
    if (!UI || !UI.menu || !UI.menu.on || !cur) return;
    Array.prototype.forEach.call($('smList').querySelectorAll('[data-s]'), function (b) { b.classList.toggle('on', +b.getAttribute('data-s') === cur.id); });
    Array.prototype.forEach.call($('smList').querySelectorAll('.sm-fl'), function (f) {
      var key = f.getAttribute('data-f'), fid = /^g/.test(key) ? key : +key;
      var has = /^g/.test(key) ? !!f.querySelector('[data-s="' + cur.id + '"]') || (f.querySelector('[data-gs]') && +f.querySelector('[data-gs]').getAttribute('data-gs') === cur.id) : fid === cur.floor_id;
      if (smExp[fid] === undefined && has) smExp[fid] = true;
      f.classList.toggle('open', !!smExp[fid]); f.classList.toggle('cur', has);
    });
  }
  $('smList').addEventListener('click', function (e) {
    var fh = e.target.closest('[data-fh]');
    if (fh) {
      var k = fh.getAttribute('data-fh'), fid = /^g/.test(k) ? k : +k;
      var gs = fh.getAttribute('data-gs');
      if (gs && (!cur || +gs !== cur.id)) { smExp[fid] = true; markMenu(); jumpTo(+gs); return; }
      smExp[fid] = !smExp[fid]; markMenu(); return;
    }
    var it = e.target.closest('[data-s]'); if (!it) return;
    if (SMALL) setMenu(false);
    jumpTo(+it.getAttribute('data-s'));
  });
  function setMenu(on) {
    smOpen = on;
    $('smenu').hidden = !on; $('smX').hidden = !on; $('smOpen').hidden = on;
    $('app').classList.toggle('menu-open', on);
    layoutMenu();
  }
  function layoutMenu() {
    var mmv = !$('mm').hidden ? $('mm').offsetHeight + 12 : (!$('mmOpen').hidden ? 56 : 0);
    $('app').style.setProperty('--mmh', mmv + 'px');
  }
  $('smX').onclick = function () { setMenu(false); };
  $('smOpen').onclick = function () { setMenu(true); };
  window.addEventListener('resize', layoutMenu);

  // ───────── start ─────────
  fetch(BASE + '/data.json', { credentials: 'same-origin' }).then(function (r) { return r.json(); }).then(function (d) {
    if (!d.ok) throw new Error(d.error);
    T = d.tour;
    IgniPano.setBrand(T.ui && T.ui.brand);           // boja brenda za premium oznake
    if (!T.scenes.length) { $('intro').querySelector('.intro-s').textContent = 'Tura još nema panorama.'; return; }
    renderList(); renderFloors(); applyUI(T.ui);
    var fromHash = parseInt((location.hash.match(/s=(\d+)/) || [])[1], 10);
    var first = scene(fromHash) || scene(T.start_scene_id) || T.scenes[0];
    openScene(first.id, null, false).then(function () {
      $('intro').classList.add('out');
      setTimeout(function () { $('intro').hidden = true; }, 700);
      if (!guide(first, 'start') && !fromHash) setTimeout(startSpin, 900);
    }).catch(function () {
      $('intro').querySelector('.intro-s').textContent = 'Panorama se ne može učitati. Pokušajte ponovo.';
      $('intro').querySelector('.intro-ring').style.display = 'none';
    });
  }).catch(function () {
    $('intro').querySelector('.intro-s').textContent = 'Tura nije dostupna.';
    $('intro').querySelector('.intro-ring').style.display = 'none';
  });
})();
