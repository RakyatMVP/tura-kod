/* Virtuelna tura IGNI — uređivanje ture (faza 2, 23.10.2026; faza 3: veze između soba + otvaranje editora panorame;
   24.10.2026: razmjera, mreža u metrima, snap, kote, mjerenje, ishodište, X/Y unos)
   Etaže, tlocrt, upload panorama, raspored prevlačenjem, početna panorama. */
(function () {
  'use strict';
  var P = document.body.getAttribute('data-prefix');
  var TID = parseInt(document.body.getAttribute('data-tour-id'), 10);
  var $ = function (id) { return document.getElementById(id); };
  var MAX_MB = 100;
  var GRID_W = 1600, GRID_H = 1000;          // "papir" kad nema tlocrta

  // ───────── Pomoćno ─────────
  function api(method, path, body) {
    var opt = { method: method, credentials: 'same-origin', headers: { 'X-Tura': '1' } };
    if (body !== undefined) { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body); }
    return fetch(P + '/api' + path, opt).then(function (r) {
      if (r.status === 401) { location.href = P + '/login'; return new Promise(function () {}); }
      return r.json().catch(function () { return { ok: false, error: 'Greška servera (' + r.status + ').' }; });
    }, function () { return { ok: false, error: 'Nema veze sa serverom.' }; });
  }
  function uploadXHR(path, file, onProgress) {
    return new Promise(function (resolve) {
      var x = new XMLHttpRequest();
      x.open('POST', P + '/api' + path);
      x.setRequestHeader('X-Tura', '1');
      x.upload.onprogress = function (e) { if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total); };
      x.onload = function () {
        if (x.status === 401) { location.href = P + '/login'; return; }
        var d; try { d = JSON.parse(x.responseText); } catch (e) { d = { ok: false, error: 'Greška servera (' + x.status + ').' }; }
        resolve(d);
      };
      x.onerror = function () { resolve({ ok: false, error: 'Veza prekinuta tokom slanja.' }); };
      var fd = new FormData(); fd.append('file', file, file.name);
      x.send(fd);
    });
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function mb(b) { return b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB'; }
  var toastT;
  function toast(msg, kind) {
    var t = $('toast'); t.textContent = msg; t.className = 'toast show ' + (kind || 'ok');
    clearTimeout(toastT); toastT = setTimeout(function () { t.className = 'toast ' + (kind || 'ok'); }, 2800);
  }

  // ───────── Modal ─────────
  var modalSubmit = null;
  function modal(o) {
    $('modal').classList.remove('wide', 'gwide');
    $('mTitle').textContent = o.title;
    $('mSub').textContent = o.sub || ''; $('mSub').hidden = !o.sub;
    $('mBody').innerHTML = o.body || '';
    $('mErr').hidden = true;
    $('mOk').textContent = o.ok || 'Sačuvaj';
    $('mOk').className = 'btn ' + (o.danger ? 'danger' : 'primary');
    $('mOk').disabled = false;
    $('mCancel').hidden = !!o.noCancel;
    modalSubmit = o.submit;
    $('modalBack').hidden = false;
    if (o.after) o.after();
    var first = $('mBody').querySelector('input:not([type=checkbox]),select,textarea');
    setTimeout(function () { (first || $('mOk')).focus(); if (first && first.select) first.select(); }, 30);
  }
  function closeModal() { $('modalBack').hidden = true; modalSubmit = null; }
  function modalErr(t) { $('mErr').textContent = t; $('mErr').hidden = !t; }
  $('mCancel').onclick = closeModal;
  $('modalBack').addEventListener('mousedown', function (e) { if (e.target === $('modalBack')) closeModal(); });
  $('modal').addEventListener('submit', function (e) {
    e.preventDefault();
    if (!modalSubmit) return;
    modalErr(''); $('mOk').disabled = true;
    Promise.resolve(modalSubmit()).then(function (res) {
      if (res === true) { closeModal(); return; }
      if (typeof res === 'string') modalErr(res);
      $('mOk').disabled = false;
    });
  });
  function field(id, label, type, extra) {
    return '<label class="field"><span>' + esc(label) + '</span><input class="input" id="' + id + '" type="' + (type || 'text') + '" ' + (extra || '') + '></label>';
  }
  function val(id) { var el = $(id); return el ? el.value : ''; }
  function confirmBox(title, sub, okText, fn) {
    modal({ title: title, sub: sub, ok: okText, danger: true, submit: fn });
  }

  // ───────── Stanje ─────────
  var T = null;            // tura
  var curFloor = null;     // id etaže
  var sel = null;          // id izabrane panorame
  var placing = null;      // id panorame koja čeka klik na plan (telefon)

  function floor() { for (var i = 0; i < T.floors.length; i++) if (T.floors[i].id === curFloor) return T.floors[i]; return T.floors[0]; }
  function floorScenes() { return T.scenes.filter(function (s) { return s.floor_id === curFloor; }); }
  function scene(id) { for (var i = 0; i < T.scenes.length; i++) if (T.scenes[i].id === id) return T.scenes[i]; return null; }
  function countFloor(fid) { return T.scenes.filter(function (s) { return s.floor_id === fid; }).length; }

  function load(keepFloor) {
    return api('GET', '/tours/' + TID).then(function (d) {
      if (!d.ok) { toast(d.error, 'err'); return; }
      T = d.tour;
      var fromHash = parseInt((location.hash.match(/f=(\d+)/) || [])[1], 10);
      var want = keepFloor || fromHash || curFloor;
      curFloor = T.floors.some(function (f) { return f.id === want; }) ? want : T.floors[0].id;
      renderAll();
    });
  }
  function setFloor(fid) {
    curFloor = fid; sel = null; placing = null; tool = null; meas = null;
    wrap.classList.remove('tooling'); $('toolHint').hidden = true;
    history.replaceState(null, '', '#f=' + fid);
    if (typeof MAP !== 'undefined' && MAP) { MAP.draft = null; MAP.align = false; }
    renderAll(); fitView();
    if (typeof MAP !== 'undefined' && MAP && MAP.on) mapFloorChanged();
  }

  // ───────── Render ─────────
  function renderAll() {
    $('tName').textContent = T.name;
    $('tClient').textContent = T.client || '';
    $('tPubTxt').textContent = T.published ? 'Objavljena · link' : 'Objavi';
    $('tPublish').classList.toggle('on', !!T.published);
    document.title = T.name + ' · Virtuelna tura IGNI';
    renderFloors(); renderStage(); renderList();
  }

  function renderFloors() {
    $('floorTabs').innerHTML = T.floors.map(function (f) {
      return '<button class="ftab' + (f.id === curFloor ? ' active' : '') + '" data-fid="' + f.id + '">' + esc(f.name) +
        '<span>' + countFloor(f.id) + '</span></button>';
    }).join('') + '<button class="ftab add" id="floorAdd2" title="Dodaj etažu"><svg class="ic"><use href="#i-plus"/></svg></button>';
    var f = floor();
    $('floorName').textContent = f.name;
    var idx = T.floors.indexOf(f);
    $('floorUp').disabled = idx <= 0;
    $('floorDown').disabled = idx >= T.floors.length - 1;
    $('floorDel').disabled = T.floors.length <= 1;
    $('planEmpty').hidden = !!f.plan_url;
    $('planHas').hidden = !f.plan_url;
    if (f.plan_url) {
      $('planThumb').src = f.plan_url;
      $('planInfo').textContent = f.plan_w + ' × ' + f.plan_h + ' px';
    }
  }
  $('floorTabs').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    if (b.id === 'floorAdd2') { addFloor(); return; }
    var fid = parseInt(b.getAttribute('data-fid'), 10);
    if (fid && fid !== curFloor) setFloor(fid);
  });

  // ───────── Raspored (stage) ─────────
  var view = { z: 1, tx: 0, ty: 0, fitZ: 1, w: GRID_W, h: GRID_H, userMoved: false };
  var stage = $('stage'), wrap = $('stageWrap');

  function renderStage() {
    var f = floor();
    if (f.plan_url) {
      view.w = f.plan_w; view.h = f.plan_h;
      $('planImg').src = f.plan_url; $('planImg').hidden = false;
      stage.classList.remove('grid');
    } else {
      view.w = GRID_W; view.h = Math.round(GRID_W * (f.area_h || 25) / (f.area_w || 40));
      $('planImg').hidden = true; $('planImg').removeAttribute('src');
      stage.classList.add('grid');
    }
    stage.style.width = view.w + 'px';
    stage.style.height = view.h + 'px';
    renderDots();
    renderHint();
    renderBar();
    renderCompass();
  }

  function renderDots() {
    var list = floorScenes();
    var n = 0;
    $('dots').innerHTML = list.map(function (s) {
      n++;
      if (s.x == null || s.y == null) return '';
      var cls = 'dot' + (s.id === T.start_scene_id ? ' start' : '') + (s.id === sel ? ' sel' : '');
      return '<div class="' + cls + '" data-id="' + s.id + '" style="left:' + (s.x * 100) + '%;top:' + (s.y * 100) + '%">' +
        '<div class="dot-in">' +
          '<div class="dot-c">' + (s.id === T.start_scene_id ? '<svg><use href="#i-star"/></svg>' : n) + '</div>' +
          '<div class="dot-l">' + esc(s.name) + '</div>' +
          '<div class="dot-tip"><img src="' + esc(s.thumb) + '" alt="" loading="lazy"></div>' +
        '</div></div>';
    }).join('');
    renderLinks();
    renderOverlay(); renderSelBox();
  }

  // Linije između povezanih panorama (puna = strelice u oba smjera, isprekidana = samo u jednom)
  function renderLinks(ov) {
    var svg = $('links'); if (!svg) return;
    svg.setAttribute('viewBox', '0 0 ' + view.w + ' ' + view.h);
    var pos = {};
    floorScenes().forEach(function (s) {
      if (s.x != null) pos[s.id] = [s.x * view.w, s.y * view.h];
    });
    if (ov && pos[ov.id]) pos[ov.id] = [ov.x * view.w, ov.y * view.h];
    var pairs = {};
    (T.hotspots || []).forEach(function (h) {
      if (!h.target_id || (h.kind && h.kind !== 'door' && (h.action || 'scene') !== 'scene') || !pos[h.scene_id] || !pos[h.target_id]) return;
      var a = Math.min(h.scene_id, h.target_id), b = Math.max(h.scene_id, h.target_id), k = a + '-' + b;
      pairs[k] = pairs[k] || { a: a, b: b, dirs: {} };
      pairs[k].dirs[h.scene_id] = 1;
    });
    svg.innerHTML = Object.keys(pairs).map(function (k) {
      var q = pairs[k], A = pos[q.a], B = pos[q.b], both = q.dirs[q.a] && q.dirs[q.b];
      return '<line x1="' + A[0] + '" y1="' + A[1] + '" x2="' + B[0] + '" y2="' + B[1] + '" class="' + (both ? 'both' : 'one') + '"/>';
    }).join('');
  }
  function doorCount(sid) { return (T.hotspots || []).filter(function (h) { return h.scene_id === sid; }).length; }
  function openEditor(id) { location.href = P + '/panel/tura/' + TID + '/scena/' + id; }

  function renderHint() {
    var list = floorScenes();
    var un = list.filter(function (s) { return s.x == null; }).length;
    var h = '';
    if (placing) h = 'Klikni na plan gdje je slikana „' + esc((scene(placing) || {}).name) + '“ · <a href="#" id="cancelPlace">otkaži</a>';
    else if (!list.length) h = 'Ova etaža još nema panorama — dodaj ih desno (Upload) ili ih prevuci ovdje.';
    else if (un) h = un + (un === 1 ? ' panorama nije' : ' panorame nisu') + ' na rasporedu — prevuci ' + (un === 1 ? 'je' : 'ih') + ' iz liste na plan.';
    else if (!list.some(function (s) { return doorCount(s.id); })) h = 'Dvaput klikni na tačku (ili ⋯ → Otvori editor) da u panorami postaviš strelice ka drugim panoramama.';
    $('stageHint').innerHTML = h;
    $('stageHint').hidden = !h;
    wrap.classList.toggle('placing', !!placing);
    var c = $('cancelPlace'); if (c) c.onclick = function (e) { e.preventDefault(); placing = null; renderHint(); renderList(); };
  }

  function applyView() {
    stage.style.transform = 'translate(' + view.tx + 'px,' + view.ty + 'px) scale(' + view.z + ')';
    stage.style.setProperty('--inv', (1 / view.z).toFixed(5));
    scheduleOverlay();
    mapSync();
  }
  function fitView() {
    var W = wrap.clientWidth, H = wrap.clientHeight, pad = 36;
    if (!W || !H) return;
    view.fitZ = Math.min((W - pad * 2) / view.w, (H - pad * 2) / view.h);
    view.z = view.fitZ;
    view.tx = (W - view.w * view.z) / 2;
    view.ty = (H - view.h * view.z) / 2;
    view.userMoved = false;
    applyView();
  }
  function zoomAt(factor, cx, cy) {
    var lo = view.fitZ * 0.5, hi = view.fitZ * 8, mm = MAP && MAP.on ? mpp() : null;
    if (mm) { lo = Math.min(lo, mm / 80); hi = Math.max(hi, mm / 0.03); }   // na mapi: od grada (80 m/px) do 3 cm/px
    var nz = Math.min(Math.max(view.z * factor, lo), hi);
    view.tx = cx - (cx - view.tx) * nz / view.z;
    view.ty = cy - (cy - view.ty) * nz / view.z;
    view.z = nz; view.userMoved = true;
    applyView();
  }
  $('zIn').onclick = function () { zoomAt(1.35, wrap.clientWidth / 2, wrap.clientHeight / 2); };
  $('zOut').onclick = function () { zoomAt(1 / 1.35, wrap.clientWidth / 2, wrap.clientHeight / 2); };
  $('zFit').onclick = fitView;
  wrap.addEventListener('wheel', function (e) {
    e.preventDefault();
    if (e.shiftKey && MAP && MAP.align && MAP.draft) { mapRotate((e.deltaY || e.deltaX) < 0 ? 0.5 : -0.5); return; }
    if (e.target.closest && e.target.closest('.map-box')) return;
    var r = wrap.getBoundingClientRect();
    var zf = MAP && MAP.on ? 1.3 : 1.15;               // na mapi brže (kao Google mapa)
    zoomAt(e.deltaY < 0 ? zf : 1 / zf, e.clientX - r.left, e.clientY - r.top);
  }, { passive: false });
  if (window.ResizeObserver) new ResizeObserver(function () { if (!view.userMoved) fitView(); }).observe(wrap);
  else window.addEventListener('resize', function () { if (!view.userMoved) fitView(); });

  function fracFromEvent(e) {
    var r = stage.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  }
  function clamp01(v) { return Math.min(1, Math.max(0, v)); }

  function saveScene(id, data) {
    return api('PUT', '/scenes/' + id, data).then(function (d) {
      if (!d.ok) { toast(d.error, 'err'); return null; }
      var s = scene(id); if (s) for (var k in d.scene) s[k] = d.scene[k];
      return s;
    });
  }
  function placeScene(id, fx, fy) {
    var s = scene(id); if (!s) return;
    if (fx < -0.02 || fy < -0.02 || fx > 1.02 || fy > 1.02) { toast('Spusti tačku unutar plana.', 'err'); return; }
    s.x = clamp01(fx); s.y = clamp01(fy);
    sel = id;
    renderDots(); renderList(); renderHint();
    saveScene(id, { x: s.x, y: s.y });
  }

  // Pomjeranje tačke / pomjeranje plana (miš i prst)
  var drag = null, lastTap = { id: 0, t: 0 };
  wrap.addEventListener('pointerdown', function (e) {
    if (e.button !== 0 || e.target.closest('.zoom-ctl') || e.target.closest('.stage-hint') || e.target.closest('.cmp-w') || e.target.closest('.sel-box') || e.target.closest('.map-box')) return;
    var dot = MAP && MAP.align ? null : e.target.closest('.dot');
    drag = { sx: e.clientX, sy: e.clientY, moved: false, id: dot ? parseInt(dot.getAttribute('data-id'), 10) : null,
             tx: view.tx, ty: view.ty, el: dot, pid: e.pointerId,
             planMove: !!(MAP && MAP.align && MAP.draft && e.target.closest('#stage')) };
    wrap.setPointerCapture(e.pointerId);
  });
  wrap.addEventListener('pointermove', function (e) {
    if (!drag || e.pointerId !== drag.pid) return;
    var dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
    if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 4) return;
    drag.moved = true;
    if (drag.id) {
      var f = snapFrac(fracFromEvent(e), e.shiftKey);
      drag.el.style.left = (clamp01(f.x) * 100) + '%';
      drag.el.style.top = (clamp01(f.y) * 100) + '%';
      drag.el.classList.add('dragging');
      dragPos = { id: drag.id, x: clamp01(f.x), y: clamp01(f.y) };
      renderLinks(dragPos); renderOverlay();
    } else if (drag.planMove) {                    // poravnanje: plan se pomjera preko mape (mapa stoji)
      var ddx = e.clientX - (drag.lx == null ? drag.sx : drag.lx), ddy = e.clientY - (drag.ly == null ? drag.sy : drag.ly);
      drag.lx = e.clientX; drag.ly = e.clientY;
      mapDragBy(-ddx, -ddy, true);
      view.tx += ddx; view.ty += ddy; view.userMoved = true;
      applyView();
      wrap.classList.add('panning');
    } else {
      view.tx = drag.tx + dx; view.ty = drag.ty + dy; view.userMoved = true;
      applyView();
      wrap.classList.add('panning');
    }
  });
  function endDrag(e) {
    if (!drag || e.pointerId !== drag.pid) return;
    var d = drag; drag = null; dragPos = null;
    wrap.classList.remove('panning');
    if (tool && !d.moved) {                       // mjerenje / razmjera / ishodište
      var sp = d.id ? scene(d.id) : null;
      toolClick(sp && sp.x != null ? { x: sp.x, y: sp.y } : fracFromEvent(e), e.shiftKey);
      return;
    }
    if (d.id && d.moved) {
      var f = snapFrac(fracFromEvent(e), e.shiftKey);
      placeScene(d.id, clamp01(f.x), clamp01(f.y));
    } else if (d.id && !d.moved) {
      var t = Date.now();
      if (lastTap.id === d.id && t - lastTap.t < 400) { openEditor(d.id); return; }
      lastTap = { id: d.id, t: t };
      selectScene(d.id, true);
    } else if (!d.moved && placing) {
      var g = snapFrac(fracFromEvent(e), e.shiftKey);
      var id = placing; placing = null;
      placeScene(id, g.x, g.y);
    } else if (!d.moved) {
      if (sel) { sel = null; renderDots(); renderList(); }
    }
  }
  wrap.addEventListener('pointerup', endDrag);
  wrap.addEventListener('pointercancel', function (e) { if (drag && e.pointerId === drag.pid) { drag = null; renderDots(); } });

  // Prevlačenje iz liste na plan (HTML5) + fajlovi sa računara
  var dragOverCount = 0;
  wrap.addEventListener('dragover', function (e) {
    var types = Array.prototype.slice.call(e.dataTransfer.types || []);
    if (types.indexOf('text/scene') >= 0 || types.indexOf('Files') >= 0) e.preventDefault();
  });
  wrap.addEventListener('dragenter', function (e) {
    var types = Array.prototype.slice.call(e.dataTransfer.types || []);
    if (types.indexOf('Files') >= 0) { dragOverCount++; $('dropOverlay').hidden = false; }
  });
  wrap.addEventListener('dragleave', function () { dragOverCount = Math.max(0, dragOverCount - 1); if (!dragOverCount) $('dropOverlay').hidden = true; });
  wrap.addEventListener('drop', function (e) {
    e.preventDefault();
    dragOverCount = 0; $('dropOverlay').hidden = true;
    if (e.dataTransfer.files && e.dataTransfer.files.length) { addFiles(e.dataTransfer.files); return; }
    var id = parseInt(e.dataTransfer.getData('text/scene'), 10);
    if (id) { var f = snapFrac(fracFromEvent(e), e.shiftKey); placeScene(id, f.x, f.y); }
  });

  // ───────── METRI: razmjera, mreža, snap, kote, mjerenje, ishodište ─────────
  var NS = 'http://www.w3.org/2000/svg';
  var pref = { grid: true, snap: false, step: 10, dims: 2, dimType: 'd' };
  try { var sp0 = JSON.parse(localStorage.getItem('igni_raspored') || 'null'); if (sp0) for (var k0 in sp0) pref[k0] = sp0[k0]; } catch (x) { /* */ }
  function savePref() { try { localStorage.setItem('igni_raspored', JSON.stringify(pref)); } catch (x) { /* */ } }
  var tool = null;          // null | 'measure' | 'cal' | 'origin'
  var meas = null;          // { a: {x,y}, b: {x,y}|null, cur: {x,y} }  (udio 0–1)
  var dragPos = null;       // panorama koja se trenutno prevlači

  // metara po jedinici prikaza (piksel plana / jedinica radne površine)
  function mpp() {
    var f = floor();
    if (f.plan_url) return f.mpp || null;
    return (f.area_w || 40) / GRID_W;
  }
  function originU() { var o = floor().origin; return o ? { x: o.x * view.w, y: o.y * view.h } : { x: 0, y: 0 }; }
  function toM(fx, fy) { var m = mpp(), o = originU(); return { x: (fx * view.w - o.x) * m, y: (fy * view.h - o.y) * m }; }
  function fromM(mx, my) { var m = mpp(), o = originU(); return { x: (mx / m + o.x) / view.w, y: (my / m + o.y) / view.h }; }
  function snapFrac(f, free) {
    if (!pref.snap || free || !mpp()) return f;
    var st = pref.step / 100, q = toM(f.x, f.y);
    return fromM(Math.round(q.x / st) * st, Math.round(q.y / st) * st);
  }
  function fmtM(v, dec) { return (+v).toFixed(dec == null ? 2 : dec).replace('.', ','); }
  function parseM(t) { var v = parseFloat(String(t).replace(',', '.').replace(/[^\d.\-]/g, '')); return isNaN(v) ? null : v; }
  function distU(a, b) { return Math.hypot((a.x - b.x) * view.w, (a.y - b.y) * view.h); }

  // traka sa alatima
  function renderBar() {
    if (!T) return;
    var f = floor(), m = mpp();
    var txt;
    if (f.plan_url) txt = m ? 'Razmjera: 1 m = ' + (1 / m).toFixed(1).replace('.', ',') + ' px' : 'Razmjera: nije postavljena';
    else txt = 'Površina ' + fmtM(f.area_w || 40, 1).replace(',0', '') + ' × ' + fmtM(f.area_h || 25, 1).replace(',0', '') + ' m';
    $('tbScaleTxt').textContent = txt;
    $('tbScale').classList.toggle('warn', !m);
    $('tbGrid').classList.toggle('on', !!pref.grid);
    $('tbSnap').classList.toggle('on', !!pref.snap);
    $('tbStep').value = String(pref.step); $('tbDims').value = String(pref.dims); $('tbDimType').value = pref.dimType;
    $('tbMeasure').classList.toggle('on', tool === 'measure');
    $('tbOrigin').classList.toggle('on', tool === 'origin');
    ['tbGrid', 'tbSnap', 'tbStep', 'tbDims', 'tbDimType', 'tbMeasure', 'tbOrigin'].forEach(function (id) {
      $(id).disabled = !m; $(id).title = m ? $(id).title.replace(/ — prvo postavi razmjeru$/, '') : ($(id).title.replace(/ — prvo postavi razmjeru$/, '') + ' — prvo postavi razmjeru');
    });
  }
  $('tbGrid').onclick = function () { pref.grid = !pref.grid; savePref(); renderBar(); renderOverlay(); };
  $('tbSnap').onclick = function () { pref.snap = !pref.snap; if (pref.snap && !pref.grid) pref.grid = true; savePref(); renderBar(); renderOverlay(); toast(pref.snap ? 'Snap uključen: ' + stepTxt() + ' (Shift = slobodno)' : 'Snap isključen'); };
  $('tbStep').onchange = function () { pref.step = parseInt(this.value, 10); if (!pref.snap) pref.snap = true; savePref(); renderBar(); renderOverlay(); };
  $('tbDims').onchange = function () { pref.dims = parseInt(this.value, 10); savePref(); renderOverlay(); };
  $('tbDimType').onchange = function () { pref.dimType = this.value; savePref(); renderOverlay(); };
  $('tbMeasure').onclick = function () { setTool(tool === 'measure' ? null : 'measure'); };
  $('tbOrigin').onclick = function () { setTool(tool === 'origin' ? null : 'origin'); };
  function stepTxt() { return pref.step >= 100 ? '1 m' : pref.step + ' cm'; }

  function setTool(t) {
    tool = t; meas = null;
    wrap.classList.toggle('tooling', !!t);
    var h = '';
    if (t === 'measure') h = 'Mjerenje: klikni prvu pa drugu tačku. Esc = kraj.';
    if (t === 'cal') h = 'Razmjera: klikni <b>početak</b> pa <b>kraj</b> dužine koju znaš (npr. zid, prozor). Esc = otkaži.';
    if (t === 'origin') h = 'Ishodište: klikni tačku koja će biti 0,0 (npr. ugao zgrade). Esc = otkaži.';
    $('toolHint').innerHTML = h; $('toolHint').hidden = !h;
    renderBar(); renderOverlay();
  }
  function toolClick(fr, free) {
    fr = { x: clamp01(fr.x), y: clamp01(fr.y) };
    if (tool === 'origin') {
      var f = floor(), o = { x: fr.x, y: fr.y };
      api('PUT', '/floors/' + f.id, { origin: o }).then(function (d) {
        if (!d.ok) return toast(d.error, 'err');
        f.origin = o; setTool(null); renderDots(); toast('Ishodište postavljeno — X/Y se sada mjere od te tačke.');
      });
      return;
    }
    if (tool === 'measure' || tool === 'cal') {
      if (!meas || meas.b) { meas = { a: fr, b: null, cur: fr }; renderOverlay(); return; }
      meas.b = fr; renderOverlay();
      if (tool === 'cal') askCalLength();
    }
  }
  wrap.addEventListener('pointermove', function (e) {
    if (!tool || !meas || meas.b) return;
    meas.cur = fracFromEvent(e); scheduleOverlay();
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && tool && $('modalBack').hidden) setTool(null);
  });

  // razmjera: plan → mjerenje poznate dužine · bez plana → radna površina u metrima
  $('tbScale').onclick = function () {
    var f = floor();
    if (!f.plan_url) {
      modal({
        title: 'Radna površina etaže', sub: 'Etaža nema tlocrt — upiši koliko je prostor veliki. Panorame ostaju na svojim mjestima u metrima.',
        body: '<div class="two-col">' + field('aW', 'Širina (m)', 'text', 'inputmode="decimal" value="' + fmtM(f.area_w || 40, 2).replace(/,00$/, '') + '"') +
              field('aH', 'Dužina (m)', 'text', 'inputmode="decimal" value="' + fmtM(f.area_h || 25, 2).replace(/,00$/, '') + '"') + '</div>',
        submit: function () {
          var w = parseM(val('aW')), h = parseM(val('aH'));
          if (!w || !h || w < 1 || h < 1) return 'Upiši širinu i dužinu u metrima (najmanje 1 m).';
          return api('PUT', '/floors/' + f.id, { area_w: w, area_h: h }).then(function (d) {
            if (!d.ok) return d.error;
            return load(curFloor).then(function () {
              fitView();
              toast(d.clamped ? d.clamped + (d.clamped === 1 ? ' panorama je bila' : ' panorame su bile') + ' van nove površine — stavljene su na ivicu.'
                              : 'Radna površina: ' + fmtM(w, 2) + ' × ' + fmtM(h, 2) + ' m', d.clamped ? 'err' : 'ok');
              return true;
            });
          });
        }
      });
      return;
    }
    var m = f.mpp;
    modal({
      title: 'Razmjera tlocrta',
      sub: m ? 'Trenutno: 1 m = ' + (1 / m).toFixed(1).replace('.', ',') + ' px plana' + (f.cal ? ' (izmjereno: ' + fmtM(f.cal.m, 2) + ' m)' : '') + '.'
             : 'Tlocrt još nema razmjeru. Izmjeri jednu dužinu koju znaš — što dužu, to tačnije.',
      body: '<p class="hint-sm">Klikni <b>Izmjeri</b>, pa na planu klikni početak i kraj poznate dužine (npr. vanjski zid 12,40 m) i upiši je.</p>',
      ok: 'Izmjeri',
      submit: function () { setTimeout(function () { setTool('cal'); }, 30); return true; }
    });
  };
  function askCalLength() {
    var du = distU(meas.a, meas.b);
    if (du < 5) { toast('Tačke su preblizu — izaberi dužu dužinu.', 'err'); meas = null; renderOverlay(); return; }
    var f = floor(), a = meas.a, b = meas.b;
    modal({
      title: 'Kolika je ova dužina u stvarnosti?', sub: 'Na planu: ' + du.toFixed(1).replace('.', ',') + ' px',
      body: field('calM', 'Dužina (m)', 'text', 'inputmode="decimal" placeholder="npr. 12,40"'),
      submit: function () {
        var L = parseM(val('calM'));
        if (!L || L <= 0) return 'Upiši dužinu u metrima.';
        var cal = { x1: a.x * view.w, y1: a.y * view.h, x2: b.x * view.w, y2: b.y * view.h, m: L };
        return api('PUT', '/floors/' + f.id, { mpp: L / du, cal: cal }).then(function (d) {
          if (!d.ok) return d.error;
          f.mpp = L / du; f.cal = cal; setTool(null); renderBar(); renderDots();
          toast('Razmjera postavljena: 1 m = ' + (du / L).toFixed(1).replace('.', ',') + ' px');
          return true;
        });
      }
    });
  }

  // ───────── crtanje: mreža + kote + mjerenje ─────────
  var ovRaf = 0;
  function scheduleOverlay() { if (!ovRaf) ovRaf = requestAnimationFrame(function () { ovRaf = 0; renderOverlay(); }); }
  function el(tag, at, txt) { var e = document.createElementNS(NS, tag); for (var k in at) e.setAttribute(k, at[k]); if (txt != null) e.textContent = txt; return e; }
  function renderGrid() {
    var g = $('gridSvg'); g.setAttribute('viewBox', '0 0 ' + view.w + ' ' + view.h); g.innerHTML = '';
    var m = mpp(), f = floor();
    stage.classList.toggle('mg', !!(m && pref.grid));
    g.setAttribute('class', 'mgrid ' + (f.plan_url ? 'light' : 'dark'));
    if (!m || !pref.grid) return;
    var pxM = view.z / m;                         // ekranskih piksela po metru
    var major = pxM >= 22 ? 1 : (pxM * 5 >= 22 ? 5 : 10);
    var minor = pref.snap ? pref.step / 100 : (major === 1 ? 0.5 : major / 5);
    if (minor * pxM < 7) minor = null;
    var o = originU(), paths = { mi: '', ma: '' };
    function lines(stepM, key) {
      var su = stepM / m, n = 0;
      if (view.w / su + view.h / su > 3000) return;
      for (var x = o.x - Math.floor(o.x / su) * su; x <= view.w + 0.01; x += su) { paths[key] += 'M' + x.toFixed(2) + ' 0V' + view.h; n++; }
      for (var y = o.y - Math.floor(o.y / su) * su; y <= view.h + 0.01; y += su) { paths[key] += 'M0 ' + y.toFixed(2) + 'H' + view.w; n++; }
    }
    if (minor && minor < major) lines(minor, 'mi');
    lines(major, 'ma');
    if (paths.mi) g.appendChild(el('path', { d: paths.mi, 'class': 'mi' }));
    if (paths.ma) g.appendChild(el('path', { d: paths.ma, 'class': 'ma' }));
    // brojevi metara uz gornju i lijevu ivicu
    var lstep = major; while (lstep * pxM < 46) lstep *= (String(lstep).charAt(0) === '2' ? 2.5 : 2);
    var lu = lstep / m, fs = 10 / view.z, pad = 3 / view.z;
    if (view.w / lu + view.h / lu < 400) {
      for (var gx = o.x - Math.floor(o.x / lu) * lu; gx <= view.w + 0.01; gx += lu)
        g.appendChild(el('text', { x: gx + pad, y: fs + pad, 'font-size': fs, 'class': 'rl' }, fmtM((gx - o.x) * m, 0)));
      for (var gy = o.y - Math.floor(o.y / lu) * lu; gy <= view.h + 0.01; gy += lu)
        if (gy > fs * 2) g.appendChild(el('text', { x: pad, y: gy - pad, 'font-size': fs, 'class': 'rl' }, fmtM((gy - o.y) * m, 0)));
    }
    // ishodište
    if (f.origin) {
      var r = 9 / view.z;
      g.appendChild(el('path', { d: 'M' + (o.x - r * 1.6) + ' ' + o.y + 'H' + (o.x + r * 1.6) + 'M' + o.x + ' ' + (o.y - r * 1.6) + 'V' + (o.y + r * 1.6), 'class': 'org' }));
      g.appendChild(el('circle', { cx: o.x, cy: o.y, r: r * 0.6, 'class': 'org' }));
    }
  }
  function label(g, x, y, txt, cls) {
    var fs = 12 / view.z, pad = 4 / view.z, w = (txt.length * 0.6 + 0.4) * fs + pad * 2, h = fs + pad * 2;
    g.appendChild(el('rect', { x: x - w / 2, y: y - h / 2, width: w, height: h, rx: 3 / view.z, 'class': 'lb ' + (cls || '') }));
    g.appendChild(el('text', { x: x, y: y + fs * 0.35, 'font-size': fs, 'class': 'lt ' + (cls || '') }, txt));
  }
  function dimLine(g, A, B, txt, cls) {           // kota: linija sa kosim crticama na krajevima + tekst
    var dx = B.x - A.x, dy = B.y - A.y, L = Math.hypot(dx, dy); if (L < 1e-6) return;
    var t = 6 / view.z, ux = dx / L, uy = dy / L, nx = -uy, ny = ux;
    var d = 'M' + A.x + ' ' + A.y + 'L' + B.x + ' ' + B.y;
    [A, B].forEach(function (P) { d += 'M' + (P.x + (nx - ux) * t * 0.7) + ' ' + (P.y + (ny - uy) * t * 0.7) + 'L' + (P.x - (nx - ux) * t * 0.7) + ' ' + (P.y - (ny - uy) * t * 0.7); });
    g.appendChild(el('path', { d: d, 'class': 'dl ' + (cls || '') }));
    label(g, (A.x + B.x) / 2, (A.y + B.y) / 2, txt, cls);
  }
  function renderOverlay() {
    if (!T) return;
    renderGrid();
    var g = $('ovl'); g.setAttribute('viewBox', '0 0 ' + view.w + ' ' + view.h); g.innerHTML = '';
    var m = mpp();
    // kote do najbližih
    var focus = dragPos || (sel && scene(sel) && scene(sel).x != null && scene(sel).floor_id === curFloor ? { id: sel, x: scene(sel).x, y: scene(sel).y } : null);
    if (m && pref.dims > 0 && focus && !tool) {
      var A = { x: focus.x * view.w, y: focus.y * view.h };
      var others = floorScenes().filter(function (s) { return s.x != null && s.id !== focus.id; })
        .map(function (s) { var B = { x: s.x * view.w, y: s.y * view.h }; return { s: s, B: B, d: Math.hypot(B.x - A.x, B.y - A.y) }; })
        .sort(function (a, b) { return a.d - b.d; }).slice(0, pref.dims);
      others.forEach(function (o) {
        if (pref.dimType === 'xy') {
          var C = { x: o.B.x, y: A.y };
          if (Math.abs(C.x - A.x) > 1e-3) dimLine(g, A, C, fmtM(Math.abs(C.x - A.x) * m) + ' m', 'x');
          if (Math.abs(o.B.y - C.y) > 1e-3) dimLine(g, C, o.B, fmtM(Math.abs(o.B.y - C.y) * m) + ' m', 'y');
        } else dimLine(g, A, o.B, fmtM(o.d * m) + ' m');
      });
    }
    // mjerenje / razmjera
    if (meas && meas.a) {
      var P1 = { x: meas.a.x * view.w, y: meas.a.y * view.h }, b = meas.b || meas.cur, P2 = { x: b.x * view.w, y: b.y * view.h };
      var du = Math.hypot(P2.x - P1.x, P2.y - P1.y);
      var txt = tool === 'cal' ? du.toFixed(0) + ' px' : (m ? fmtM(du * m) + ' m' : du.toFixed(0) + ' px');
      dimLine(g, P1, P2, txt, 'ms');
      [P1, P2].forEach(function (P) { g.appendChild(el('circle', { cx: P.x, cy: P.y, r: 4 / view.z, 'class': 'mp' })); });
    }
  }

  // ───────── kompas: sjever na planu ─────────
  (function () {
    var t = '';
    for (var a = 0; a < 360; a += 15) t += '<line x1="50" y1="5" x2="50" y2="' + (a % 90 ? (a % 45 ? 9 : 11) : 13) + '" transform="rotate(' + a + ' 50 50)"/>';
    document.querySelector('#cmpRose .cw-ticks').innerHTML = t;
  })();
  var cmpLive = null;
  function renderCompass() {
    if (!T) return;
    var f = floor(), n = cmpLive != null ? cmpLive : (MAP && MAP.draft ? MAP.draft.north : f.north);
    $('cmpRose').setAttribute('transform', 'rotate(' + (n || 0) + ' 50 50)');
    $('cmpW').classList.toggle('unset', n == null);
    $('cmpLab').textContent = n == null ? 'Sjever ?' : 'Sjever ' + Math.round(n) + '°';
  }
  var cmpDrag = null;
  $('cmpSvg').addEventListener('pointerdown', function (e) {
    e.preventDefault(); e.stopPropagation();
    if (MAP && MAP.on && !MAP.align && floor().geo) { toast('Sjever je vezan za mapu — prebaci prekidač na „Mapa“ da ga mijenjaš.', 'err'); return; }
    var r = this.getBoundingClientRect();
    cmpDrag = { cx: r.left + r.width / 2, cy: r.top + r.height / 2, pid: e.pointerId, moved: false };
    this.setPointerCapture(e.pointerId);
  });
  $('cmpSvg').addEventListener('pointermove', function (e) {
    if (!cmpDrag || e.pointerId !== cmpDrag.pid) return;
    var a = Math.atan2(e.clientX - cmpDrag.cx, -(e.clientY - cmpDrag.cy)) * 180 / Math.PI;
    a = ((a % 360) + 360) % 360;
    a = e.shiftKey ? Math.round(a / 15) * 15 % 360 : Math.round(a) % 360;
    cmpDrag.moved = true; cmpLive = a; renderCompass(); mapSync();
  });
  function cmpEnd(e) {
    if (!cmpDrag || e.pointerId !== cmpDrag.pid) return;
    var moved = cmpDrag.moved; cmpDrag = null;
    if (!moved) { cmpLive = null; return; }
    if (MAP && MAP.draft) { MAP.draft.north = cmpLive; cmpLive = null; mapDraftChanged(); return; }
    saveNorth(cmpLive);
  }
  $('cmpSvg').addEventListener('pointerup', cmpEnd);
  $('cmpSvg').addEventListener('pointercancel', function () { cmpDrag = null; cmpLive = null; renderCompass(); });
  function saveNorth(v) {
    var f = floor();
    api('PUT', '/floors/' + f.id, { north: v }).then(function (d) {
      cmpLive = null;
      if (!d.ok) { toast(d.error, 'err'); renderCompass(); return; }
      f.north = v == null ? null : Math.round(v * 10) / 10; renderCompass(); mapSync(); mapBoxRender();
      toast(v == null ? 'Sjever uklonjen.' : 'Sjever etaže: ' + Math.round(v) + '° (od vrha plana, u smjeru kazaljke).');
    });
  }
  $('cmpLab').onclick = function (e) {
    e.stopPropagation();
    var f = floor();
    modal({
      title: 'Sjever na planu', sub: 'Ugao od vrha plana u smjeru kazaljke na satu (0° = sjever je gore na planu, 90° = desno).',
      body: field('nDeg', 'Ugao (°)', 'text', 'inputmode="decimal" value="' + (f.north != null ? String(f.north).replace('.', ',') : '') + '" placeholder="npr. 0 ili 32,5"') +
            '<p class="hint-sm">Najlakše: uhvati kompas mišem i okreni ga da crvena strelica pokazuje sjever (sa tlocrta ili sa satelitskog snimka). ' +
            'Panorame pokazuju kompas kad im je postavljen i „Smjer na tlocrtu“.</p>' +
            (f.north != null ? '<label class="check small"><input type="checkbox" id="nDel"> ukloni sjever</label>' : ''),
      submit: function () {
        if ($('nDel') && $('nDel').checked) { saveNorth(null); return true; }
        var v = parseM(val('nDeg')); if (v == null) return 'Upiši ugao u stepenima.';
        saveNorth(((v % 360) + 360) % 360); return true;
      }
    });
  };

  // ───────── izabrana panorama: X / Y u metrima + strelice ─────────
  function renderSelBox() {
    if (!T) return;
    var s = sel ? scene(sel) : null, m = mpp();
    var show = !!(s && s.floor_id === curFloor && s.x != null && m);
    $('selBox').hidden = !show;
    if (!show) return;
    var q = toM(s.x, s.y);
    $('selName').textContent = s.name;
    if (document.activeElement !== $('selX')) $('selX').value = fmtM(q.x);
    if (document.activeElement !== $('selY')) $('selY').value = fmtM(q.y);
    var ll = geoOfScene(s);
    $('selGeo').hidden = !ll;
    if (ll) $('selGeo').textContent = '📍 ' + ll[0].toFixed(6) + ', ' + ll[1].toFixed(6);
  }
  function setXY() {
    var s = sel ? scene(sel) : null; if (!s || !mpp()) return;
    var x = parseM($('selX').value), y = parseM($('selY').value);
    if (x == null || y == null) { renderSelBox(); return; }
    var f = fromM(x, y);
    if (f.x < -0.001 || f.y < -0.001 || f.x > 1.001 || f.y > 1.001) { toast('Ta tačka je van plana.', 'err'); renderSelBox(); return; }
    placeScene(s.id, clamp01(f.x), clamp01(f.y));
  }
  ['selX', 'selY'].forEach(function (id) {
    $(id).addEventListener('change', setXY);
    $(id).addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); this.blur(); } });
  });
  var nudgeT = null;
  document.addEventListener('keydown', function (e) {
    if (!/^Arrow/.test(e.key) || !sel || !$('modalBack').hidden) return;
    if (/INPUT|SELECT|TEXTAREA/.test((document.activeElement || {}).tagName || '')) return;
    var s = scene(sel), m = mpp(); if (!s || s.x == null || !m) return;
    e.preventDefault();
    var st = (pref.snap ? pref.step : 10) / 100 * (e.shiftKey ? 10 : 1), q = toM(s.x, s.y);
    if (e.key === 'ArrowLeft') q.x -= st; if (e.key === 'ArrowRight') q.x += st;
    if (e.key === 'ArrowUp') q.y -= st; if (e.key === 'ArrowDown') q.y += st;
    if (pref.snap) { var ss = pref.step / 100; q.x = Math.round(q.x / ss) * ss; q.y = Math.round(q.y / ss) * ss; }
    var f = fromM(q.x, q.y); s.x = clamp01(f.x); s.y = clamp01(f.y);
    renderDots();
    clearTimeout(nudgeT); nudgeT = setTimeout(function () { saveScene(s.id, { x: s.x, y: s.y }); }, 450);
  });

  // ───────── Lista panorama ─────────
  function renderList() {
    var list = floorScenes();
    $('scCount').textContent = list.length ? '(' + list.length + ')' : '';
    $('dropZone').hidden = list.length > 0;
    if (!list.length) { $('scList').innerHTML = ''; return; }
    var n = 0;
    $('scList').innerHTML = list.map(function (s) {
      n++;
      var placed = s.x != null;
      var isStart = s.id === T.start_scene_id;
      var nd = doorCount(s.id);
      var sub = (isStart ? '<span class="tag star"><svg><use href="#i-star"/></svg>Početna</span>' : '') +
        (nd ? '<span class="tag door" title="Strelice i oznake u ovoj panorami">➜ ' + nd + '</span>' : '') +
        (placed ? '<span class="tag">Na rasporedu</span>'
                : '<span class="tag warn">Nije na rasporedu</span>');
      return '<div class="sc-item' + (s.id === sel ? ' sel' : '') + (placed ? '' : ' unplaced') + (placing === s.id ? ' placing' : '') +
          '" data-id="' + s.id + '" draggable="true">' +
        '<div class="sc-thumb"><img src="' + esc(s.thumb) + '" alt="" loading="lazy" draggable="false"><span>' + n + '</span>' +
          // pregled 360° u novom tabu (09.12.2026) — javna tura otvorena baš na ovoj panorami (admin vidi i neobjavljenu)
          '<a class="sc-view" href="' + P + '/t/' + esc(T.code) + '#s=' + s.id + '" target="_blank" rel="noopener" draggable="false" title="Pregled 360° u novom tabu">' +
          '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><circle cx="12" cy="12" r="2.8" fill="none" stroke="currentColor" stroke-width="2"/></svg></a></div>' +
        '<div class="sc-info"><div class="sc-name-row"><div class="sc-name" title="Dvaput klikni za preimenovanje' + (s.src_name ? ' · fajl: ' + esc(s.src_name) : '') + '">' + esc(s.name) + '</div>' +
          '<button class="icon-btn ren" data-act="rename" title="Preimenuj"><svg><use href="#i-edit"/></svg></button></div><div class="sc-sub">' + sub + '</div></div>' +
        (placed ? '' : '<button class="icon-btn pin" data-act="place" title="Postavi na plan"><svg><use href="#i-pin"/></svg></button>') +
        '<button class="icon-btn" data-act="menu" title="Opcije"><svg><use href="#i-dots"/></svg></button>' +
      '</div>';
    }).join('');
  }
  function selectScene(id, fromStage) {
    sel = id; renderDots(); renderList();
    if (fromStage) { var a = document.activeElement; if (a && a.blur && /INPUT|SELECT/.test(a.tagName)) a.blur(); }
    var el = document.querySelector('.sc-item[data-id="' + id + '"]');
    if (el && fromStage) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  $('scList').addEventListener('dragstart', function (e) {
    var it = e.target.closest('.sc-item'); if (!it) return;
    e.dataTransfer.setData('text/scene', it.getAttribute('data-id'));
    e.dataTransfer.effectAllowed = 'move';
    var img = it.querySelector('img'); if (img && e.dataTransfer.setDragImage) e.dataTransfer.setDragImage(img, 30, 15);
  });
  $('scList').addEventListener('click', function (e) {
    var it = e.target.closest('.sc-item'); if (!it) return;
    if (e.target.closest('.sc-view')) return;                // pregled 360° — link sam otvara novi tab
    var id = parseInt(it.getAttribute('data-id'), 10);
    var b = e.target.closest('button[data-act]');
    if (b && b.getAttribute('data-act') === 'menu') { openMenu(id, b); return; }
    if (b && b.getAttribute('data-act') === 'rename') { inlineRename(id); return; }
    if (e.target.closest('.sc-rename')) return;
    if (b && b.getAttribute('data-act') === 'place') {
      placing = id; sel = id; renderList(); renderHint(); renderDots();
      return;
    }
    selectScene(id);
    // ako je na planu i plan je zumiran — centriraj na tačku
    var s = scene(id);
    if (s && s.x != null && view.userMoved) {
      view.tx = wrap.clientWidth / 2 - s.x * view.w * view.z;
      view.ty = wrap.clientHeight / 2 - s.y * view.h * view.z;
      applyView();
    }
  });

  // preimenovanje u mjestu (olovka ili dupli klik na naziv)
  $('scList').addEventListener('dblclick', function (e) {
    var nm = e.target.closest('.sc-name'), it = e.target.closest('.sc-item'); if (!nm || !it) return;
    inlineRename(parseInt(it.getAttribute('data-id'), 10));
  });
  function inlineRename(id) {
    var s = scene(id), it = document.querySelector('.sc-item[data-id="' + id + '"]'); if (!s || !it) return;
    var row = it.querySelector('.sc-name-row');
    row.innerHTML = '<input class="input sc-rename" maxlength="80" value="' + esc(s.name) + '">';
    it.setAttribute('draggable', 'false');
    var inp = row.firstChild, done = false;
    inp.focus(); inp.select();
    var finish = function (save) {
      if (done) return; done = true;
      var n = inp.value.trim();
      if (!save || !n || n === s.name) { renderList(); return; }
      saveScene(s.id, { name: n }).then(function (r) { renderDots(); renderList(); if (r) toast('Preimenovano u „' + n + '“.'); });
    };
    inp.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); finish(true); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); }
    });
    inp.addEventListener('blur', function () { finish(true); });
    inp.addEventListener('mousedown', function (e) { e.stopPropagation(); });
  }

  // Meni ⋯
  function openMenu(id, btn) {
    var s = scene(id); if (!s) return;
    var others = T.floors.filter(function (f) { return f.id !== s.floor_id; });
    var pop = $('pop');
    pop.innerHTML =
      '<button data-m="open"><svg><use href="#i-door"/></svg>Otvori editor (strelice, pogled)</button>' +
      '<button data-m="rename"><svg><use href="#i-edit"/></svg>Preimenuj</button>' +
      (s.id !== T.start_scene_id ? '<button data-m="start"><svg><use href="#i-star"/></svg>Postavi kao početnu</button>' : '') +
      (s.x != null ? '<button data-m="unplace"><svg><use href="#i-pin"/></svg>Skloni sa rasporeda</button>'
                   : '<button data-m="place"><svg><use href="#i-pin"/></svg>Postavi na plan</button>') +
      (others.length ? '<button data-m="move"><svg><use href="#i-plan"/></svg>Prebaci na drugu etažu</button>' : '') +
      '<button data-m="info"><svg><use href="#i-plan"/></svg>Podaci o slici</button>' +
      '<button data-m="dl"><svg><use href="#i-dl"/></svg>Preuzmi original' + (s.bytes ? ' <small class="pop-hint">' + mb(s.bytes) + '</small>' : '') + '</button>' +
      '<div class="pop-sep"></div>' +
      '<button data-m="del" class="danger"><svg><use href="#i-trash"/></svg>Obriši</button>';
    pop.hidden = false;
    var r = btn.getBoundingClientRect();
    var pw = pop.offsetWidth, ph = pop.offsetHeight;
    pop.style.left = Math.max(8, Math.min(window.innerWidth - pw - 8, r.right - pw)) + 'px';
    pop.style.top = (r.bottom + ph + 8 > window.innerHeight ? Math.max(8, r.top - ph - 4) : r.bottom + 4) + 'px';
    pop.onclick = function (e) {
      var b = e.target.closest('button[data-m]'); if (!b) return;
      closePop();
      sceneAction(b.getAttribute('data-m'), s);
    };
  }
  function closePop() { $('pop').hidden = true; }
  document.addEventListener('mousedown', function (e) { if (!$('pop').hidden && !e.target.closest('#pop')) closePop(); });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') { closePop(); if (!$('modalBack').hidden) closeModal(); if (placing) { placing = null; renderHint(); renderList(); } }
  });
  window.addEventListener('scroll', closePop, true);

  function sceneAction(m, s) {
    if (m === 'open') { openEditor(s.id); return; }
    if (m === 'rename') {
      modal({
        title: 'Naziv panorame', sub: 'Ovaj naziv vidi posjetilac (npr. Dnevna soba).',
        body: field('fName', 'Naziv', 'text', 'maxlength="80" value="' + esc(s.name) + '"'),
        submit: function () {
          var n = val('fName').trim(); if (!n) return 'Upišite naziv.';
          return saveScene(s.id, { name: n }).then(function (r) { if (!r) return 'Nije sačuvano.'; renderDots(); renderList(); return true; });
        }
      });
    }
    if (m === 'start') {
      api('PUT', '/tours/' + TID, { start_scene_id: s.id }).then(function (d) {
        if (!d.ok) return toast(d.error, 'err');
        T.start_scene_id = s.id; renderDots(); renderList(); toast('„' + s.name + '“ je početna panorama ture.');
      });
    }
    if (m === 'place') { placing = s.id; sel = s.id; renderList(); renderHint(); }
    if (m === 'unplace') {
      saveScene(s.id, { x: null, y: null }).then(function () { renderDots(); renderList(); renderHint(); });
    }
    if (m === 'move') {
      var opts = T.floors.filter(function (f) { return f.id !== s.floor_id; })
        .map(function (f) { return '<option value="' + f.id + '">' + esc(f.name) + '</option>'; }).join('');
      modal({
        title: 'Prebaci na drugu etažu', sub: '„' + s.name + '“ — pozicija na rasporedu se poništava.',
        body: '<label class="field"><span>Etaža</span><select class="input" id="fFloor">' + opts + '</select></label>',
        ok: 'Prebaci',
        submit: function () {
          var fid = parseInt(val('fFloor'), 10);
          return saveScene(s.id, { floor_id: fid }).then(function (r) {
            if (!r) return 'Nije prebačeno.';
            sel = null; renderAll(); toast('Prebačeno.'); return true;
          });
        }
      });
    }
    if (m === 'dl') {                                  // 11.12.2026: original jedne panorame
      var a = document.createElement('a');
      a.href = P + '/api/scenes/' + s.id + '/original'; a.setAttribute('download', '');
      document.body.appendChild(a); a.click(); a.remove();
      toast('Preuzimanje originala „' + s.name + '“ je krenulo' + (s.bytes > 50 * 1048576 ? ' (' + mb(s.bytes) + ' — prati ga u browseru, Preuzimanja)' : '') + '.');
    }
    if (m === 'info') {
      modal({
        title: s.name,
        body: '<img class="info-img" src="' + esc(s.mob) + '" alt="">' +
          '<table class="kv"><tr><td>Originalni fajl</td><td>' + esc(s.src_name || '—') + '</td></tr>' +
          '<tr><td>Rezolucija</td><td>' + s.width + ' × ' + s.height + ' px (' + (s.width * s.height / 1e6).toFixed(0) + ' MP)</td></tr>' +
          '<tr><td>Veličina</td><td>' + mb(s.bytes || 0) + '</td></tr></table>',
        ok: 'Zatvori', noCancel: true, submit: function () { return true; }
      });
    }
    if (m === 'del') {
      confirmBox('Obrisati panoramu?', '„' + s.name + '“ — briše se i slika sa servera.', 'Obriši', function () {
        return api('DELETE', '/scenes/' + s.id).then(function (d) {
          if (!d.ok) return d.error;
          T.scenes = T.scenes.filter(function (x) { return x.id !== s.id; });
          T.start_scene_id = d.start_scene_id;
          if (sel === s.id) sel = null;
          renderAll(); toast('Panorama obrisana.'); return true;
        });
      });
    }
  }

  // ───────── Upload panorama ─────────
  var queue = [];          // {file, status: wait|up|proc|ok|err, p, msg, floor}
  var busy = false;
  $('upBtn').onclick = function () { $('upInput').click(); };
  $('dropZone').onclick = function () { $('upInput').click(); };
  $('upInput').onchange = function () { addFiles(this.files); this.value = ''; };
  ['dragover', 'dragenter'].forEach(function (ev) {
    $('dropZone').addEventListener(ev, function (e) { e.preventDefault(); $('dropZone').classList.add('over'); });
  });
  $('dropZone').addEventListener('dragleave', function () { $('dropZone').classList.remove('over'); });
  $('dropZone').addEventListener('drop', function (e) {
    e.preventDefault(); $('dropZone').classList.remove('over');
    if (e.dataTransfer.files && e.dataTransfer.files.length) addFiles(e.dataTransfer.files);
  });

  function addFiles(files) {
    Array.prototype.forEach.call(files, function (f) {
      var q = { file: f, status: 'wait', p: 0, msg: '', floor: curFloor, id: Math.random().toString(36).slice(2) };
      if (f.size > MAX_MB * 1048576) { q.status = 'err'; q.msg = 'veći od ' + MAX_MB + ' MB — ubaci ga WinSCP-om u folder uvoz pa klikni „Sa servera“'; }
      else if (!/\.(jpe?g|png|webp|tiff?)$/i.test(f.name)) { q.status = 'err'; q.msg = 'nije JPG/PNG slika'; }
      queue.push(q);
    });
    renderQueue(); renderList(); pump();
  }
  function pump() {
    if (busy) return;
    var q = queue.filter(function (x) { return x.status === 'wait'; })[0];
    if (!q) { renderQueue(); return; }
    busy = true; q.status = q.srv ? 'proc' : 'up'; renderQueue();
    (q.srv ? api('POST', '/floors/' + q.floor + '/import', { name: q.srv.name }) :
     uploadXHR('/floors/' + q.floor + '/scenes', q.file, function (p) {
      q.p = p; if (p >= 0.999) q.status = 'proc'; renderQueueItem(q);
    })).then(function (d) {
      busy = false;
      if (d.ok) {
        q.status = 'ok';
        T.scenes.push(d.scene);
        T.start_scene_id = d.start_scene_id;
        if (d.scene.floor_id === curFloor) { renderDots(); renderList(); renderHint(); }
        tlRefresh();                                           // nova panorama → pločice se prave same
        renderFloors();
        setTimeout(function () { queue = queue.filter(function (x) { return x !== q; }); renderQueue(); renderList(); }, 2500);
      } else {
        q.status = 'err'; q.msg = (d.error || 'greška').replace(qName(q) + ': ', '');
      }
      renderQueue(); pump();
    });
  }
  function qName(q) { return q.srv ? q.srv.name : q.file.name; }

  // ───────── Uvoz sa servera (09.12.2026): velike panorame ubačene WinSCP-om u /mnt/storage/tura-data/uvoz/ ─────────
  function openImport() {
    modal({ title: 'Uvoz sa servera', ok: 'Uvezi',
      sub: 'Za panorame veće od 100 MB: ubaci ih WinSCP-om u folder /mnt/storage/tura-data/uvoz/ pa ih ovdje izaberi. ' +
           'Idu na etažu „' + floor().name + '“; posle uvoza fajl se premjesti u turu.',
      body: '<div class="imp-list" id="impList"><p class="hint-sm">Učitavam…</p></div>' +
            '<button type="button" class="btn sm ghost" id="impRef">Osvježi listu</button>',
      after: impLoad,
      submit: function () {
        var names = Array.prototype.map.call(document.querySelectorAll('#impList input:checked'), function (c) { return c.value; });
        if (!names.length) return 'Označi bar jednu panoramu.';
        var fid = curFloor;
        names.forEach(function (n) {
          var it = (impFiles || []).filter(function (x) { return x.name === n; })[0];
          if (!it || queue.some(function (q) { return q.srv && q.srv.name === n && q.status !== 'err'; })) return;
          queue.push({ srv: it, status: 'wait', p: 0, msg: '', floor: fid, id: Math.random().toString(36).slice(2) });
        });
        renderQueue(); renderList(); pump();
        return true;
      } });
    $('impRef').onclick = impLoad;
  }
  var impFiles = null;
  function impLoad() {
    var box = $('impList'); if (!box) return;
    box.innerHTML = '<p class="hint-sm">Učitavam…</p>';
    api('GET', '/import').then(function (d) {
      if (!$('impList')) return;
      if (!d.ok) { box.innerHTML = '<p class="hint-sm err">' + esc(d.error || 'Greška.') + '</p>'; return; }
      impFiles = d.files;
      if (!d.files.length) {
        box.innerHTML = '<p class="hint-sm">Folder <b>uvoz</b> je prazan. Ubaci panorame WinSCP-om u <code>' + esc(d.folder) + '</code> pa klikni „Osvježi listu“.</p>';
        return;
      }
      box.innerHTML = d.files.map(function (f) {
        var busyQ = queue.some(function (q) { return q.srv && q.srv.name === f.name && q.status !== 'err' && q.status !== 'ok'; });
        var ok = f.ok && !busyQ;
        return '<label class="imp-it' + (ok ? '' : ' off') + '">' +
          '<input type="checkbox" value="' + esc(f.name) + '"' + (ok ? ' checked' : ' disabled') + '>' +
          '<span class="imp-n">' + esc(f.name) + '</span>' +
          '<span class="imp-m">' + mb(f.bytes) + (f.w ? ' · ' + f.w + '×' + f.h + ' · ' + Math.round(f.w * f.h / 1e6) + ' MP' : '') + '</span>' +
          (f.ok && busyQ ? '<span class="imp-e">već se uvozi</span>' : (f.msg ? '<span class="imp-e">' + esc(f.msg) + '</span>' : '')) +
        '</label>';
      }).join('');
    });
  }
  $('impBtn').onclick = openImport;

  function qText(q) {
    if (q.status === 'wait') return 'čeka…';
    if (q.status === 'up') return 'šaljem ' + Math.round(q.p * 100) + '%';
    if (q.status === 'proc') return q.srv ? 'uvozim sa servera i obrađujem… (velika slika: do 1–2 min)' : 'obrađujem…';
    if (q.status === 'ok') return '✓ dodata';
    return '✗ ' + q.msg;
  }
  function renderQueueItem(q) {
    var el = document.querySelector('.q-item[data-q="' + q.id + '"]'); if (!el) return renderQueue();
    el.className = 'q-item ' + q.status;
    el.querySelector('.q-bar i').style.width = (q.status === 'proc' || q.status === 'ok' ? 100 : Math.round(q.p * 100)) + '%';
    el.querySelector('.q-st').textContent = qText(q);
  }
  function renderQueue() {
    var errs = queue.filter(function (x) { return x.status === 'err'; }).length;
    $('queue').innerHTML = queue.map(function (q) {
      return '<div class="q-item ' + q.status + '" data-q="' + q.id + '">' +
        '<div class="q-top"><span class="q-name">' + esc(qName(q)) + '</span><span class="q-size">' + mb(q.srv ? q.srv.bytes : q.file.size) + '</span></div>' +
        '<div class="q-bar"><i style="width:' + (q.status === 'proc' || q.status === 'ok' ? 100 : Math.round(q.p * 100)) + '%"></i></div>' +
        '<div class="q-st">' + esc(qText(q)) + '</div></div>';
    }).join('') + (errs ? '<button class="btn sm ghost" id="qClear">Ukloni poruke o greškama</button>' : '');
    var c = $('qClear'); if (c) c.onclick = function () { queue = queue.filter(function (x) { return x.status !== 'err'; }); renderQueue(); renderList(); };
  }
  window.addEventListener('beforeunload', function (e) {
    if (queue.some(function (q) { return q.status === 'wait' || q.status === 'up' || q.status === 'proc'; })) {
      e.preventDefault(); e.returnValue = '';
    }
  });

  // ───────── Etaže ─────────
  function addFloor() {
    api('POST', '/tours/' + TID + '/floors', {}).then(function (d) {
      if (!d.ok) return toast(d.error, 'err');
      load(d.id).then(function () { setFloor(d.id); toast('Dodata „' + d.name + '“ — preimenuj je olovkom desno.'); });
    });
  }
  $('floorAdd').onclick = addFloor;
  $('floorRename').onclick = function () {
    var f = floor();
    modal({
      title: 'Naziv etaže', sub: 'Npr. Prizemlje, Sprat, Potkrovlje, Podrum.',
      body: field('fName', 'Naziv', 'text', 'maxlength="60" value="' + esc(f.name) + '"'),
      submit: function () {
        var n = val('fName').trim(); if (!n) return 'Upišite naziv.';
        return api('PUT', '/floors/' + f.id, { name: n }).then(function (d) {
          if (!d.ok) return d.error;
          f.name = n; renderFloors(); return true;
        });
      }
    });
  };
  function moveFloor(dir) {
    api('PUT', '/floors/' + curFloor, { move: dir }).then(function (d) { if (!d.ok) return toast(d.error, 'err'); load(curFloor); });
  }
  $('floorUp').onclick = function () { moveFloor(-1); };
  $('floorDown').onclick = function () { moveFloor(1); };
  $('floorDel').onclick = function () {
    var f = floor(), n = countFloor(f.id);
    confirmBox('Obrisati etažu „' + f.name + '“?',
      n ? 'Briše se i ' + n + (n === 1 ? ' panorama' : ' panorama/e') + ' sa ove etaže, kao i tlocrt. Ovo se ne može vratiti.' : 'Etaža je prazna.',
      'Obriši etažu', function () {
        return api('DELETE', '/floors/' + f.id).then(function (d) {
          if (!d.ok) return d.error;
          curFloor = null; load().then(function () { fitView(); }); toast('Etaža obrisana.'); return true;
        });
      });
  };

  // ───────── Tlocrt ─────────
  function pickPlan() { $('planInput').click(); }
  $('planUpBtn').onclick = pickPlan;
  $('planReplace').onclick = pickPlan;
  $('planInput').onchange = function () {
    var file = this.files[0]; this.value = '';
    if (!file) return;
    if (file.size > MAX_MB * 1048576) return toast('Tlocrt je veći od ' + MAX_MB + ' MB.', 'err');
    var f = floor();
    var hadPlaced = floorScenes().some(function (s) { return s.x != null; });
    $('planBusy').hidden = false; $('planEmpty').hidden = true; $('planHas').hidden = true;
    uploadXHR('/floors/' + f.id + '/plan', file).then(function (d) {
      $('planBusy').hidden = true;
      if (!d.ok) { renderFloors(); return toast(d.error, 'err'); }
      for (var k in d.floor) if (k !== 'count') f[k] = d.floor[k];
      renderFloors(); renderStage(); fitView();
      toast(hadPlaced ? 'Tlocrt ubačen — provjeri da su panorame na pravim mjestima.' : 'Tlocrt ubačen.');
    });
  };
  $('planRemove').onclick = function () {
    var f = floor();
    confirmBox('Ukloniti tlocrt?', 'Raspored ostaje (biće na mreži umjesto na planu).', 'Ukloni', function () {
      return api('DELETE', '/floors/' + f.id + '/plan').then(function (d) {
        if (!d.ok) return d.error;
        f.plan_url = null; f.plan_w = null; f.plan_h = null;
        renderFloors(); renderStage(); fitView(); return true;
      });
    });
  };

  // ───────── Objava: javne adrese (više važećih linkova) + kod za ugradnju ─────────
  function publicUrl() { return T.public_url || (location.origin + T.public_path); }
  function embedCode(url) {
    return '<iframe src="' + (url || publicUrl()) + '" width="100%" height="600" style="border:0;border-radius:12px" ' +
      'allow="fullscreen; gyroscope; accelerometer" allowfullscreen loading="lazy" title="' + esc(T.name) + ' — 360° tura"></iframe>';
  }
  function copyText(txt, btn) {
    var done = function () { var o = btn.dataset.o || btn.textContent; btn.dataset.o = o; btn.textContent = 'Kopirano ✓';
      setTimeout(function () { btn.textContent = o; }, 1500); };
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(txt).then(done, function () { fallback(); });
    else fallback();
    function fallback() { var ta = document.createElement('textarea'); ta.value = txt; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); done(); } catch (e) { toast('Označi tekst i kopiraj ručno (Ctrl+C).', 'err'); } ta.remove(); }
  }
  function visitsTxt(n) { return n === 1 ? '1 posjeta' : n + ' posjeta'; }
  function renderAddr() {
    var L = T.links || [{ id: 0, main: true, code: T.code, label: '', url: publicUrl(), visits: 0 }];
    $('pLinks').innerHTML = L.map(function (l) {
      return '<div class="lk' + (l.main ? ' main' : '') + '" data-id="' + l.id + '">' +
        '<div class="lk-top"><input class="input lk-name" maxlength="60" value="' + esc(l.label) + '" placeholder="' +
          (l.main ? 'Glavna adresa — npr. Sajt hotela' : 'Naziv — npr. Booking, Facebook…') + '">' +
          '<span class="lk-n" title="Posjete preko ove adrese">' + visitsTxt(l.visits) + '</span>' +
          (l.main ? '<span class="lk-tag">glavna</span>' :
            '<button type="button" class="icon-btn sm lk-del" title="Ugasi ovu adresu" aria-label="Ugasi ovu adresu">✕</button>') + '</div>' +
        '<input class="input mono lk-url" readonly value="' + esc(l.url) + '">' +
        '<div class="lk-acts">' +
          '<button type="button" class="btn sm" data-a="link">Kopiraj link</button>' +
          '<button type="button" class="btn sm" data-a="code">Kopiraj kod</button>' +
          '<a class="btn sm ghost" href="' + esc(l.url) + '/ugradnja" target="_blank" rel="noopener" title="Stranica sa 28 primjera ugradnje — pošalji je klijentu">Primjeri ↗</a>' +
          '<button type="button" class="btn sm ghost" data-a="ex" title="Kopiraj link stranice sa primjerima">Kopiraj primjere</button>' +
          '<a class="btn sm ghost" href="' + esc(l.url) + '" target="_blank" rel="noopener">Otvori ↗</a>' +
        '</div></div>';
    }).join('');
  }
  function addrOf(el) {
    var id = +el.closest('.lk').dataset.id;
    return (T.links || []).filter(function (l) { return l.id === id; })[0];
  }
  function publishModal() {
    modal({
      title: 'Javne adrese ture',
      sub: 'Svaka adresa vodi na istu turu. Bez prijave, ali samo dok je tura objavljena.',
      body:
        '<label class="switch-row"><input type="checkbox" id="pOn"' + (T.published ? ' checked' : '') + '><span class="sw"></span>' +
          '<span><b id="pState">' + (T.published ? 'Objavljena — adrese rade' : 'Nije objavljena — adrese ne rade') + '</b>' +
          '<small>Isključi kad klijent više ne treba turu (sve adrese odmah prestaju da rade).</small></span></label>' +
        '<div class="lk-list" id="pLinks"></div>' +
        '<div class="pub-acts"><button type="button" class="btn sm primary" id="pAdd">+ Nova adresa</button>' +
          '<button type="button" class="btn sm ghost" id="pNew" title="Glavna adresa se mijenja novom — stara prestaje da radi">Zamijeni glavnu…</button></div>' +
        '<p class="hint-sm">Daj posebnu adresu svakom mjestu gdje dijeliš turu (sajt, Booking, Facebook…) — ovdje vidiš koliko je posjeta došlo preko koje, ' +
          'a svaku možeš ugasiti posebno. „Kopiraj kod“ daje standardni okvir visine 600 px; ostale veličine su na stranici <b>Primjeri</b>. ' +
          'Pregled možeš otvoriti i prije objave — dok si prijavljen kao admin vidiš ga samo ti. Tvoje posjete se ne broje.</p>',
      ok: 'Zatvori', noCancel: true, submit: function () { return true; },
      after: function () {
        renderAddr();
        var box = $('pLinks');
        box.addEventListener('click', function (e) {
          var b = e.target.closest('button'); if (!b) return;
          var l = addrOf(b); if (!l) return;
          if (b.dataset.a === 'link') copyText(l.url, b);
          else if (b.dataset.a === 'code') copyText(embedCode(l.url), b);
          else if (b.dataset.a === 'ex') copyText(l.url + '/ugradnja', b);
          else if (b.classList.contains('lk-del')) {
            if (!confirm('Ugasiti adresu' + (l.label ? ' „' + l.label + '“' : '') + '?\n\n' + l.url +
                '\n\nOva adresa (i kod sa njom na nečijem sajtu) odmah prestaje da radi. Ostale adrese rade i dalje.')) return;
            api('DELETE', '/tours/' + TID + '/links/' + l.id).then(function (d) {
              if (!d.ok) return toast(d.error, 'err');
              T.links = d.links; renderAddr(); toast('Adresa je ugašena.');
            });
          }
        });
        box.addEventListener('keydown', function (e) {
          if (e.key === 'Enter' && e.target.classList.contains('lk-name')) { e.preventDefault(); e.target.blur(); }
        });
        box.addEventListener('change', function (e) {
          if (!e.target.classList.contains('lk-name')) return;
          var l = addrOf(e.target); if (!l) return;
          api('PUT', '/tours/' + TID + '/links/' + l.id, { label: e.target.value }).then(function (d) {
            if (!d.ok) return toast(d.error, 'err');
            T.links = d.links; toast('Naziv adrese je sačuvan.');
          });
        });
        $('pAdd').onclick = function () {
          api('POST', '/tours/' + TID + '/links', { label: '' }).then(function (d) {
            if (!d.ok) return toast(d.error, 'err');
            T.links = d.links; renderAddr();
            var last = box.querySelector('.lk:last-child .lk-name'); if (last) last.focus();
            toast('Nova adresa je spremna — upiši naziv (npr. Booking).');
          });
        };
        $('pOn').onchange = function () {
          var on = this.checked, sw = this;
          api('PUT', '/tours/' + TID, { published: on }).then(function (d) {
            if (!d.ok) { sw.checked = !on; return toast(d.error, 'err'); }
            T.published = on; renderAll();
            $('pState').textContent = on ? 'Objavljena — adrese rade' : 'Nije objavljena — adrese ne rade';
            toast(on ? 'Tura je objavljena.' : 'Tura je sakrivena — adrese više ne rade.');
          });
        };
        $('pNew').onclick = function () {
          if (!confirm('Zamijeniti GLAVNU adresu novom?\n\nStara glavna adresa (i kod sa njom na sajtu klijenta) odmah prestaje da radi. Dodatne adrese rade i dalje.')) return;
          api('PUT', '/tours/' + TID, { new_code: true }).then(function (d) {
            if (!d.ok) return toast(d.error, 'err');
            load().then(function () { renderAddr(); toast('Nova glavna adresa je spremna.'); });
          });
        };
      }
    });
  }
  $('tPublish').onclick = publishModal;

  // ───────── Podešavanja ture ─────────
  // ───────── IZGLED ZA KLIJENTA (meni sa grbom, naslov, dugmad dolje) ─────────
  var UI_BTNS = [
    ['whatsapp', 'WhatsApp', 'broj, npr. +38267123456'], ['phone', 'Telefon (poziv)', 'broj, npr. +38267123456'],
    ['email', 'E-mail', 'npr. info@hotel.me'], ['web', 'Web sajt', 'https://…'], ['booking', 'Rezervacija', 'https://… (Booking, Airbnb, sajt)'],
    ['location', 'Lokacija', 'Google Maps link — https://maps.app.goo.gl/…'], ['facebook', 'Facebook', 'https://facebook.com/…'],
    ['instagram', 'Instagram', 'https://instagram.com/…'], ['youtube', 'YouTube', 'https://youtube.com/…'],
    ['share', 'Podijeli turu', ''], ['fullscreen', 'Cijeli ekran', '']
  ];
  var UI_ACC = ['#a57c2c', '#ff7a2e', '#2563eb', '#16a34a', '#dc2626', '#7c3aed', '#0f766e', '#1b1d21'];
  $('tLook').onclick = function () {
    api('GET', '/tours/' + TID).then(function (d) { if (d.ok) { T.ui = d.tour.ui; openLook(); } else toast(d.error, 'err'); });
  };
  function openLook() {
    var u = T.ui || {}, m = u.menu || {}, have = {};
    (u.buttons || []).forEach(function (b) { have[b.type] = b; });
    var seg = function (id, opts, v) {
      return '<div class="seg full" id="' + id + '">' + opts.map(function (o) { return '<button type="button" data-v="' + o[0] + '"' + (o[0] === v ? ' class="on"' : '') + '>' + o[1] + '</button>'; }).join('') + '</div>';
    };
    var body =
      '<div class="lk-sec"><label class="check"><input type="checkbox" id="lkMenu"' + (m.on ? ' checked' : '') + '> <b>Meni sa lijeve strane</b> (grb + sobe po etažama)</label>' +
      '<div class="lk-in" id="lkMenuBox">' +
        '<div class="lk-logo"><div class="lk-logo-prev" id="lkLogoPrev">' + (u.logo_url ? '<img src="' + esc(u.logo_url) + '" alt="">' : '<span>Nema grba</span>') + '</div>' +
          '<div class="lk-logo-acts"><button type="button" class="btn sm" id="lkLogoUp">Ubaci grb / logo</button>' +
          '<button type="button" class="btn sm ghost" id="lkLogoDel"' + (u.logo_url ? '' : ' hidden') + '>Ukloni</button>' +
          '<small>PNG sa providnom pozadinom izgleda najljepše.</small></div>' +
          '<input type="file" id="lkLogoIn" accept=".png,.jpg,.jpeg,.webp,image/*" hidden></div>' +
        '<div class="field"><span>Šta piše u meniju</span>' + seg('lkMode', [['auto', 'Automatski (etaže → sobe)'], ['custom', 'Moj meni (ja slažem)']], m.mode || 'auto') + '</div>' +
        '<div class="lk-items-box" id="lkItemsBox">' +
          '<p class="hint-sm">Stavka = naziv u meniju + panorama koju otvara. Grupa = podmeni (npr. „Sprat 1“) sa svojim stavkama.</p>' +
          '<div class="lk-items" id="lkItems"></div>' +
          '<div class="row-btns"><button type="button" class="btn sm" id="lkAddItem">+ Stavka</button><button type="button" class="btn sm" id="lkAddGroup">+ Grupa (podmeni)</button>' +
          '<button type="button" class="btn sm ghost" id="lkFill" title="Napravi meni od etaža i soba, pa ga doradi">Popuni iz etaža</button></div>' +
        '</div>' +
        '<div class="field"><span>Tema</span>' + seg('lkTheme', [['light', 'Svijetla'], ['dark', 'Tamna']], m.theme || 'light') + '</div>' +
        '<div class="field"><span>Oblik</span>' + seg('lkShape', [['square', 'Oštri uglovi'], ['soft', 'Zaobljen'], ['round', 'Jako zaobljen']], m.shape || 'soft') + '</div>' +
        '<div class="mk-sl"><span>Providnost</span><input type="range" id="lkOp" min="30" max="100" step="1" value="' + Math.round((m.opacity || 0.9) * 100) + '"><input class="input num" id="lkOpN" type="number" min="30" max="100" value="' + Math.round((m.opacity || 0.9) * 100) + '"><i>%</i></div>' +
        '<div class="field"><span>Boja naglaska (izabrana soba, naziv)</span><div class="mk-sw" id="lkAcc">' +
          UI_ACC.map(function (c) { return '<button type="button" data-c="' + c + '" style="background:' + c + '"' + ((m.accent || '#a57c2c') === c ? ' class="on"' : '') + '></button>'; }).join('') +
          '<button type="button" class="mk-cust" title="Bilo koja boja"><input type="color" id="lkAccC" value="' + (m.accent || '#a57c2c') + '"></button></div></div>' +
        '<label class="check small"><input type="checkbox" id="lkOpen"' + (m.open !== false ? ' checked' : '') + '> otvoren kad se tura učita (na računaru; na telefonu je uvijek zatvoren)</label>' +
      '</div></div>' +
      '<div class="lk-sec"><label class="check"><input type="checkbox" id="lkTitle"' + (!u.title || u.title.on !== false ? ' checked' : '') + '> <b>Naslov ture gore</b> (naziv ture i sobe)</label></div>' +
      '<div class="lk-sec"><label class="check"><input type="checkbox" id="lkBar"' + (u.bar && u.bar.on ? ' checked' : '') + '> <b>Dugmad dolje</b> (kontakt, mreže, dijeljenje)</label>' +
      '<div class="lk-in" id="lkBarBox">' +
        '<div class="lk-prev" id="lkPrev"' + (T.scenes && T.scenes[0] ? ' style="background-image:url(' + esc(T.scenes[0].card) + ')"' : '') + '><div id="lkPrevBar"></div></div>' +
        '<div class="field"><span>Set dugmadi</span><div class="lk-sets" id="lkSets">' +
          IgniBar.STYLES.map(function (st) { return '<button type="button" class="lk-set" data-st="' + st[0] + '"><div class="lk-set-p"></div><span>' + st[1] + '</span></button>'; }).join('') +
        '</div></div>' +
        '<div class="field"><span>Veličina</span>' + seg('lkSize', [['s', 'Mala'], ['m', 'Srednja'], ['l', 'Velika']], (u.bar && u.bar.size) || 'm') + '</div>' +
        '<div class="mk-sl"><span>Providnost</span><input type="range" id="lkBOp" min="30" max="100" step="1" value="' + Math.round(((u.bar && u.bar.opacity) || 1) * 100) + '"><input class="input num" id="lkBOpN" type="number" min="30" max="100" value="' + Math.round(((u.bar && u.bar.opacity) || 1) * 100) + '"><i>%</i></div>' +
        '<label class="field"><span>Animacija</span><select class="input" id="lkBAnim">' +
          [['hop', 'Skakutanje talasom (s lijeva na desno)'], ['float', 'Lebdenje'], ['pulse', 'Puls oko dugmeta'], ['wiggle', 'Mahanje (povremeno se zaljulja)'], ['none', 'Bez animacije']]
            .map(function (o) { var cur = u.bar ? (u.bar.anim === true ? 'hop' : (u.bar.anim === false ? 'none' : (u.bar.anim || 'hop'))) : 'hop'; return '<option value="' + o[0] + '"' + (o[0] === cur ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') +
        '</select></label>' +
        '<div class="field"><span>Dugmad</span></div>' +
        UI_BTNS.map(function (b) {
          var h = have[b[0]] || {};
          return '<div class="lk-btn"><label class="check small"><input type="checkbox" data-bt="' + b[0] + '"' + (h.on ? ' checked' : '') + '> ' + b[1] + '</label>' +
            (b[2] ? '<input class="input" data-bv="' + b[0] + '" placeholder="' + esc(b[2]) + '" value="' + esc(h.value || '') + '">' : '<span class="lk-none">bez podešavanja</span>') + '</div>';
        }).join('') +
      '</div></div>' +
      '<p class="hint-sm">Promjene se vide na javnom linku ture odmah posle čuvanja — otvori ga u novom tabu i osvježi.</p>';
    modal({
      title: 'Izgled za klijenta', sub: 'Šta posjetilac vidi oko panorame.', body: body, ok: 'Sačuvaj izgled',
      after: function () {
        $('modal').classList.add('wide');
        var sync = function () { $('lkMenuBox').classList.toggle('off', !$('lkMenu').checked); $('lkBarBox').classList.toggle('off', !$('lkBar').checked); };
        $('lkMenu').onchange = sync; $('lkBar').onchange = sync; sync();
        // ── graditelj menija ──
        var items = JSON.parse(JSON.stringify(m.items || []));
        var scOpts = function (sel, emptyTxt) {
          var h = '<option value="">' + emptyTxt + '</option>';
          T.floors.forEach(function (f) {
            var l = T.scenes.filter(function (x) { return x.floor_id === f.id; }); if (!l.length) return;
            h += '<optgroup label="' + esc(f.name) + '">' + l.map(function (x) { return '<option value="' + x.id + '"' + (x.id === sel ? ' selected' : '') + '>' + esc(x.name) + '</option>'; }).join('') + '</optgroup>';
          });
          return h;
        };
        var rowHtml = function (n, path, isGroup, child) {
          return '<div class="lk-it' + (isGroup ? ' grp' : '') + (child ? ' child' : '') + '" data-p="' + path + '">' +
            '<span class="lk-ic">' + (isGroup ? '▾' : (child ? '↳' : '•')) + '</span>' +
            '<input class="input" data-k="label" maxlength="60" placeholder="' + (isGroup ? 'Naziv grupe, npr. Sprat 1' : 'Naziv, npr. Dnevna soba') + '" value="' + esc(n.label || '') + '">' +
            '<select class="input" data-k="scene_id">' + scOpts(n.scene_id, isGroup ? '— samo otvara podmeni —' : '— izaberi panoramu —') + '</select>' +
            '<span class="lk-acts">' +
              (isGroup ? '<button type="button" class="icon-btn sm" data-a="addc" title="Dodaj stavku u ovu grupu">+</button>' : '') +
              '<button type="button" class="icon-btn sm" data-a="up" title="Gore">↑</button><button type="button" class="icon-btn sm" data-a="dn" title="Dolje">↓</button>' +
              '<button type="button" class="icon-btn sm danger" data-a="del" title="Obriši">×</button></span></div>';
        };
        var renderItems = function () {
          var h = '';
          items.forEach(function (n, i) {
            var g = Array.isArray(n.children);
            h += rowHtml(n, String(i), g, false);
            if (g) n.children.forEach(function (c, j) { h += rowHtml(c, i + '.' + j, false, true); });
          });
          $('lkItems').innerHTML = h || '<div class="empty-sm">Meni je prazan — dodaj stavku ili grupu, ili klikni „Popuni iz etaža“.</div>';
        };
        var ref = function (p) { var a = p.split('.').map(Number); return a.length === 1 ? { list: items, i: a[0] } : { list: items[a[0]].children, i: a[1] }; };
        $('lkItems').addEventListener('input', function (e) {
          var r = e.target.closest('[data-p]'), k = e.target.getAttribute('data-k'); if (!r || !k) return;
          var x = ref(r.getAttribute('data-p')), n = x.list[x.i];
          if (k === 'label') n.label = e.target.value;
        });
        $('lkItems').addEventListener('change', function (e) {
          var r = e.target.closest('[data-p]'), k = e.target.getAttribute('data-k'); if (!r || k !== 'scene_id') return;
          var x = ref(r.getAttribute('data-p')), n = x.list[x.i];
          n.scene_id = e.target.value ? parseInt(e.target.value, 10) : null;
          if (n.scene_id && !n.label) { var sc = T.scenes.filter(function (q) { return q.id === n.scene_id; })[0]; if (sc) { n.label = sc.name; renderItems(); } }
        });
        $('lkItems').addEventListener('click', function (e) {
          var b = e.target.closest('[data-a]'); if (!b) return;
          var x = ref(b.closest('[data-p]').getAttribute('data-p')), a = b.getAttribute('data-a');
          if (a === 'del') x.list.splice(x.i, 1);
          if (a === 'up' && x.i > 0) x.list.splice(x.i - 1, 0, x.list.splice(x.i, 1)[0]);
          if (a === 'dn' && x.i < x.list.length - 1) x.list.splice(x.i + 1, 0, x.list.splice(x.i, 1)[0]);
          if (a === 'addc') x.list[x.i].children.push({ label: '', scene_id: null });
          renderItems();
          if (a === 'addc') { var ins = $('lkItems').querySelectorAll('.lk-it[data-p^="' + x.i + '."] input'); if (ins.length) ins[ins.length - 1].focus(); }
        });
        $('lkAddItem').onclick = function () { items.push({ label: '', scene_id: null }); renderItems(); var ins = $('lkItems').querySelectorAll('.lk-it:not(.child) input'); ins[ins.length - 1].focus(); };
        $('lkAddGroup').onclick = function () { items.push({ label: '', scene_id: null, children: [{ label: '', scene_id: null }] }); renderItems(); };
        $('lkFill').onclick = function () {
          var fl = T.floors.filter(function (f) { return T.scenes.some(function (x) { return x.floor_id === f.id; }); });
          var mk = function (x) { return { label: x.name, scene_id: x.id }; };
          items = fl.length < 2 ? T.scenes.map(mk) : fl.map(function (f) {
            var l = T.scenes.filter(function (x) { return x.floor_id === f.id; });
            return l.length === 1 ? mk(l[0]) : { label: f.name, scene_id: null, children: l.map(mk) };
          });
          renderItems();
        };
        var syncMode = function () { var md = ($('lkMode').querySelector('.on') || {}).getAttribute ? $('lkMode').querySelector('.on').getAttribute('data-v') : 'auto'; $('lkItemsBox').hidden = md !== 'custom'; };
        $('lkMode').addEventListener('click', function (e) {
          var b = e.target.closest('[data-v]'); if (!b) return;
          Array.prototype.forEach.call(this.children, function (x) { x.classList.toggle('on', x === b); });
          if (b.getAttribute('data-v') === 'custom' && !items.length) $('lkFill').onclick();
          syncMode();
        });
        renderItems(); syncMode();
        $('modal')._menuItems = function () { return items; };
        var curSt = (T.ui.bar && T.ui.bar.style) || 'white';
        var segVal = function (id) { var b = $(id).querySelector('.on'); return b ? b.getAttribute('data-v') : null; };
        var barOpts = function (st) {
          return { style: st || curSt, size: segVal('lkSize') || 'm', opacity: (parseInt($('lkBOpN').value, 10) || 100) / 100,
                   anim: $('lkBAnim').value, accent: $('lkAccC').value };
        };
        var sample = [{ type: 'whatsapp' }, { type: 'web' }, { type: 'location' }];
        var prevBtns = function () {
          var l = UI_BTNS.filter(function (b) { return document.querySelector('[data-bt="' + b[0] + '"]').checked; }).map(function (b) { return { type: b[0] }; });
          return l.length ? l : sample;
        };
        var refreshPrev = function () {
          Array.prototype.forEach.call($('lkSets').querySelectorAll('.lk-set'), function (t) {
            var st = t.getAttribute('data-st'); t.classList.toggle('on', st === curSt);
            var o = barOpts(st); o.size = 's'; IgniBar.render(t.firstChild, sample, o);
          });
          IgniBar.render($('lkPrevBar'), prevBtns(), barOpts());
        };
        $('lkSets').addEventListener('click', function (e) { var t = e.target.closest('[data-st]'); if (t) { curSt = t.getAttribute('data-st'); refreshPrev(); } });
        $('lkSize').addEventListener('click', function (e) { var b = e.target.closest('[data-v]'); if (!b) return; Array.prototype.forEach.call(this.children, function (x) { x.classList.toggle('on', x === b); }); refreshPrev(); });
        $('lkBOp').oninput = function () { $('lkBOpN').value = this.value; refreshPrev(); };
        $('lkBOpN').onchange = function () { $('lkBOp').value = this.value; refreshPrev(); };
        $('lkBAnim').onchange = refreshPrev;
        $('lkBarBox').addEventListener('change', function (e) { if (e.target.hasAttribute('data-bt')) refreshPrev(); });
        $('lkAcc').addEventListener('click', function () { setTimeout(refreshPrev, 0); });
        $('lkAccC').addEventListener('input', refreshPrev);
        $('lkPrevBar').addEventListener('click', function (e) { e.preventDefault(); });
        refreshPrev();
        $('modal')._barStyle = function () { return curSt; };
        ['lkTheme', 'lkShape'].forEach(function (id) {
          $(id).addEventListener('click', function (e) { var b = e.target.closest('[data-v]'); if (!b) return; Array.prototype.forEach.call(this.children, function (x) { x.classList.toggle('on', x === b); }); });
        });
        $('lkOp').oninput = function () { $('lkOpN').value = this.value; };
        $('lkOpN').onchange = function () { $('lkOp').value = this.value; };
        $('lkAcc').addEventListener('click', function (e) {
          var b = e.target.closest('[data-c]'); if (!b) return;
          Array.prototype.forEach.call(this.querySelectorAll('button'), function (x) { x.classList.toggle('on', x === b); });
          $('lkAccC').value = b.getAttribute('data-c');
        });
        $('lkAccC').oninput = function () { Array.prototype.forEach.call($('lkAcc').querySelectorAll('button'), function (x) { x.classList.toggle('on', x.classList.contains('mk-cust')); }); };
        $('lkLogoUp').onclick = function () { $('lkLogoIn').click(); };
        $('lkLogoIn').onchange = function () {
          var f = this.files[0]; this.value = ''; if (!f) return;
          $('lkLogoPrev').innerHTML = '<span>Šaljem…</span>';
          uploadXHR('/tours/' + TID + '/logo', f).then(function (d) {
            if (!d.ok) { toast(d.error, 'err'); $('lkLogoPrev').innerHTML = T.ui.logo_url ? '<img src="' + esc(T.ui.logo_url) + '">' : '<span>Nema grba</span>'; return; }
            T.ui = d.ui; $('lkLogoPrev').innerHTML = '<img src="' + esc(d.ui.logo_url) + '">'; $('lkLogoDel').hidden = false; toast('Grb ubačen.');
          });
        };
        $('lkLogoDel').onclick = function () {
          api('DELETE', '/tours/' + TID + '/logo').then(function (d) {
            if (!d.ok) return toast(d.error, 'err');
            T.ui = d.ui; $('lkLogoPrev').innerHTML = '<span>Nema grba</span>'; $('lkLogoDel').hidden = true;
          });
        };
      },
      submit: function () {
        var on = function (id) { var b = $(id).querySelector('.on'); return b ? b.getAttribute('data-v') : null; };
        var buttons = UI_BTNS.map(function (b) {
          var v = document.querySelector('[data-bv="' + b[0] + '"]');
          return { type: b[0], on: document.querySelector('[data-bt="' + b[0] + '"]').checked, value: v ? v.value.trim() : '' };
        });
        if ($('lkMenu').checked && on('lkMode') === 'custom') {
          var bad = [];
          $('modal')._menuItems().forEach(function (n) {
            if (!Array.isArray(n.children) && !n.scene_id) bad.push(n.label || '(bez naziva)');
            (n.children || []).forEach(function (c) { if (!c.scene_id) bad.push(c.label || '(bez naziva)'); });
          });
          if (bad.length) return 'Izaberi panoramu za: ' + bad.join(', ');
        }
        var miss = buttons.filter(function (b) { return b.on && !b.value && b.type !== 'share' && b.type !== 'fullscreen'; });
        if ($('lkBar').checked && miss.length) return 'Upiši podatak za: ' + miss.map(function (b) { return UI_BTNS.filter(function (x) { return x[0] === b.type; })[0][1]; }).join(', ');
        var ui = {
          menu: { on: $('lkMenu').checked, open: $('lkOpen').checked, theme: on('lkTheme') || 'light', shape: on('lkShape') || 'soft',
                  mode: on('lkMode') || 'auto', items: $('modal')._menuItems(),
                  opacity: Math.max(30, Math.min(100, parseInt($('lkOpN').value, 10) || 90)) / 100, accent: $('lkAccC').value },
          title: { on: $('lkTitle').checked },
          bar: { on: $('lkBar').checked, anim: $('lkBAnim').value, style: $('modal')._barStyle(), size: on('lkSize') || 'm',
                 opacity: Math.max(30, Math.min(100, parseInt($('lkBOpN').value, 10) || 100)) / 100 },
          buttons: buttons
        };
        return api('PUT', '/tours/' + TID, { ui: ui }).then(function (d) {
          if (!d.ok) return d.error;
          toast('Izgled sačuvan — osvježi javni link da vidiš.'); return true;
        });
      }
    });
  }

  $('tSettings').onclick = function () {
    api('GET', '/admins').then(function (ad) { openSettings(ad.ok ? ad.admins : []); });
  };
  function openSettings(admins) {
    var ownSel = admins.length ? '<label class="field"><span>Kod koga je tura (tab na stranici Ture)</span><select class="input" id="fOwner">' +
      admins.map(function (a) { return '<option value="' + a.id + '"' + (a.id === T.owner_id ? ' selected' : '') + '>' + esc(a.name || a.username) + (a.is_me ? ' (ti)' : '') + '</option>'; }).join('') +
      '</select></label>' : '';
    modal({
      title: 'Podešavanja ture',
      body: field('fName', 'Naziv ture', 'text', 'maxlength="120" value="' + esc(T.name) + '"') +
            field('fClient', 'Klijent', 'text', 'maxlength="120" value="' + esc(T.client) + '"') + ownSel +
            '<label class="field"><span>Napomena (vide samo admini)</span><textarea class="input area" id="fNote" maxlength="2000" rows="3">' + esc(T.note) + '</textarea></label>' +
            dlZone() +
            '<div class="danger-zone"><div><b>Obriši turu</b><span>Briše turu, sve etaže, panorame i tlocrte sa servera.</span></div>' +
            '<button type="button" class="btn sm danger" id="delTour">Obriši turu</button></div>',
      submit: function () {
        var n = val('fName').trim(); if (!n) return 'Upišite naziv ture.';
        var c = val('fClient').trim(), note = val('fNote').trim(), body = { name: n, client: c, note: note };
        if ($('fOwner')) body.owner_id = parseInt(val('fOwner'), 10);
        return api('PUT', '/tours/' + TID, body).then(function (d) {
          if (!d.ok) return d.error;
          T.name = n; T.client = c; T.note = note; if (body.owner_id) T.owner_id = body.owner_id;
          renderAll(); toast('Sačuvano.'); return true;
        });
      },
      after: function () {
        $('delTour').onclick = deleteTour;
        if ($('dlOrig')) $('dlOrig').addEventListener('click', function () { toast('Preuzimanje originala je krenulo — prati ga u browseru (Preuzimanja).'); });
      }
    });
  }
  // preuzimanje originala svih panorama (ZIP) — 08.12.2026
  function dlZone() {
    var n = T.scenes.length, b = 0;
    T.scenes.forEach(function (s) { b += s.bytes || 0; });
    var mb = Math.round(b / 1048576), sz = mb >= 1024 ? (mb / 1024).toFixed(1) + ' GB' : mb + ' MB';
    if (!n) return '';
    return '<div class="dl-zone"><div><b>Originalne slike</b><span>' + n + (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? ' panorame' : ' panorama') + (mb ? ' · ~' + sz : '') + ' — jedan ZIP, samo originali</span></div>' +
      '<a class="btn sm" href="' + P + '/api/tours/' + TID + '/originals.zip" download id="dlOrig">⬇ Preuzmi originale</a></div>';
  }
  function deleteTour() {
    var total = T.scenes.length;
    modal({
      title: 'Obrisati turu „' + T.name + '“?',
      sub: 'Briše se ' + T.floors.length + (T.floors.length === 1 ? ' etaža' : ' etaže/a') + ' i ' + total + ' panorama sa servera. Ovo se ne može vratiti.',
      body: '<label class="check"><input type="checkbox" id="fSure"> Razumijem, obriši sve</label>',
      ok: 'Obriši turu', danger: true,
      submit: function () {
        if (!$('fSure').checked) return 'Označite kvačicu da potvrdite.';
        return api('DELETE', '/tours/' + TID).then(function (d) {
          if (!d.ok) return d.error;
          location.href = P + '/panel#ture'; return true;
        });
      }
    });
  }

  // ═════════════════════ GOOGLE MAPA ISPOD RASPOREDA ═════════════════════
  // Plan se ne okreće i ne skalira — ispod njega se pomjera i okreće satelitski snimak.
  // Razmjera snimka je ZAKLJUČANA na metre etaže (mpp), pa zum rasporeda zumira i mapu.
  // floor.geo = GPS sredine plana, floor.north = ugao sjevera od vrha plana (= rotacija mape).
  var MAPS_KEY = document.body.getAttribute('data-maps-key') || '';
  var MAP = { on: false, align: false, draft: null, map: null, loading: false, failed: false, L: 0,
              op: pref.mapOp != null ? pref.mapOp : 0.5 };
  var EARTH_R = 6378137, MAP_MAXZ = 19, DEF_GEO = { lat: 42.4411, lng: 19.2636 };   // Podgorica

  function geoNow() { return MAP.draft ? { lat: MAP.draft.lat, lng: MAP.draft.lng } : floor().geo; }
  function northNow() { return cmpLive != null ? cmpLive : (MAP.draft ? MAP.draft.north : (floor().north || 0)); }
  function geoOf(fx, fy, g, n) {                    // udio plana → GPS (ista formula kao na serveru)
    var m = mpp(); if (!g || !m) return null;
    var dx = (fx - 0.5) * view.w * m, dy = (fy - 0.5) * view.h * m, r = (n || 0) * Math.PI / 180;
    var east = dx * Math.cos(r) + dy * Math.sin(r), north = dx * Math.sin(r) - dy * Math.cos(r);
    return [g.lat + north / EARTH_R * 180 / Math.PI, g.lng + east / (EARTH_R * Math.cos(g.lat * Math.PI / 180)) * 180 / Math.PI];
  }
  function geoOfScene(s) {
    var f = floor(); if (!s || s.x == null || s.floor_id !== f.id || !f.geo || MAP.draft) return null;
    return geoOf(s.x, s.y, f.geo, f.north || 0);
  }

  function loadMaps() {
    if (window.google && google.maps && google.maps.importLibrary) return Promise.resolve();
    if (MAP.loadP) return MAP.loadP;
    MAP.loadP = new Promise(function (res, rej) {
      window.igniMapsReady = function () { res(); };
      window.gm_authFailure = function () {
        MAP.failed = true;
        mapErr('Google je odbio ključ za mapu. Provjeri u Google Cloud-u: da je uključen „Maps JavaScript API“, da je billing povezan ' +
               'i da ključ dozvoljava sajt https://3dtour.me/* (Panel → Google).');
      };
      var sc = document.createElement('script');
      sc.src = 'https://maps.googleapis.com/maps/api/js?key=' + encodeURIComponent(MAPS_KEY) +
        '&v=weekly&libraries=places&loading=async&language=sr&region=ME&callback=igniMapsReady';
      sc.async = true; sc.onerror = function () { MAP.loadP = null; rej(new Error('net')); };
      document.head.appendChild(sc);
    });
    return MAP.loadP;
  }
  function mapErr(t) { $('mbErr').textContent = t || ''; $('mbErr').hidden = !t; }

  $('tbMap').onclick = function () { MAP.on ? mapOff() : mapOn(); };
  $('mbClose').onclick = function () { mapOff(); };
  $('mbMin').onclick = function () {
    var m = $('mapBox').classList.toggle('min'); this.textContent = m ? '+' : '–';
    pref.mapMin = m; savePref();
  };
  if (pref.mapMin) { $('mapBox').classList.add('min'); $('mbMin').textContent = '+'; }

  function mapOn() {
    if (!MAPS_KEY) {
      modal({ title: 'Mapa još nije podešena', ok: 'Otvori podešavanja', sub: 'Treba upisati Google API ključ za mapu.',
        body: '<p class="hint-sm">U panelu otvori <b>Google</b> (lijevi meni) i upiši <b>API key</b> iz Google Cloud-a. Poslije toga osvježi ovu stranicu.</p>',
        submit: function () { window.open(P + '/panel#google', '_blank'); return true; } });
      return;
    }
    if (!mpp()) { toast('Prvo postavi razmjeru etaže (dugme „Razmjera“) — bez metara mapa ne može biti tačna.', 'err'); return; }
    MAP.on = true; mapErr('');
    $('tbMap').classList.add('on');
    $('gmapLayer').hidden = false; $('mapBox').hidden = false;
    stage.classList.add('onmap'); applyOp();
    sel = null; renderDots();
    loadMaps().then(function () { return mapCreate(); }).then(function () { mapFloorChanged(); }).catch(function () {
      mapErr('Ne mogu da učitam Google mapu — provjeri internet vezu i ključ (Panel → Google).');
    });
    mapFloorChanged();
  }
  function mapOff() {
    if (MAP.align && MAP.draft && !confirm('Poravnanje nije sačuvano. Zatvoriti mapu bez „Unesi koordinate“?')) return;
    MAP.on = false; MAP.align = false; MAP.draft = null;
    if (view.z < view.fitZ * 0.5 || view.z > view.fitZ * 8) fitView();
    $('tbMap').classList.remove('on');
    $('gmapLayer').hidden = true; $('mapBox').hidden = true;
    stage.classList.remove('onmap'); wrap.classList.remove('aligning');
    renderCompass(); renderSelBox();
  }
  function mapCreate() {
    if (MAP.map) return Promise.resolve();
    return google.maps.importLibrary('maps').then(function (lib) {
      MAP.map = new lib.Map($('gmap'), {
        center: DEF_GEO, zoom: 18, mapTypeId: 'satellite', tilt: 0, heading: 0,
        disableDefaultUI: true, gestureHandling: 'none', keyboardShortcuts: false, clickableIcons: false,
        isFractionalZoomEnabled: false, backgroundColor: '#0c0e11'
      });
      mapSize(); mapSync();
      return google.maps.importLibrary('places').then(function (pl) { mapSearchInit(pl); }, function () { /* pretraga nije obavezna */ });
    });
  }
  function mapFloorChanged() {
    var f = floor();
    $('mbFloor').textContent = f.name;
    if (!mpp()) { mapErr('Ova etaža nema razmjeru — postavi je („Razmjera“) pa upali mapu.'); }
    if (!f.geo && !MAP.draft) {
      var other = T.floors.filter(function (x) { return x.geo; })[0];
      startAlign(other ? { lat: other.geo.lat, lng: other.geo.lng, north: other.north || 0 } : null);
    }
    mapBoxRender(); mapSync();
  }
  function startAlign(from) {
    var f = floor();
    var g = from || (f.geo ? { lat: f.geo.lat, lng: f.geo.lng, north: f.north || 0 } : { lat: DEF_GEO.lat, lng: DEF_GEO.lng, north: f.north || 0 });
    MAP.draft = { lat: g.lat, lng: g.lng, north: g.north || 0 };
    MAP.align = true; sel = null;
    wrap.classList.add('aligning');
    renderDots(); renderCompass(); mapBoxRender(); mapSync();
  }
  function mapDraftChanged() { renderCompass(); mapBoxRender(); mapSync(); }
  function mapRotate(d) {
    if (!MAP.draft) return;
    MAP.draft.north = Math.round((((MAP.draft.north + d) % 360) + 360) % 360 * 10) / 10;
    mapDraftChanged();
  }

  function panTxt(n) { var d = n % 10, dd = n % 100; return (d === 1 && dd !== 11) ? 'panorama ima' : (d >= 2 && d <= 4 && (dd < 12 || dd > 14)) ? 'panorame imaju' : 'panorama ima'; }
  function mapBoxRender() {
    if (!MAP.on) return;
    var f = floor();
    $('mbAlign').hidden = !MAP.align; $('mbView').hidden = MAP.align;
    $('mbSeg').classList.toggle('right', !MAP.align);
    [].forEach.call(document.querySelectorAll('#mbSeg button'), function (b) {
      b.classList.toggle('on', (b.getAttribute('data-m') === 'map') === !!MAP.align);
    });
    if (MAP.align && MAP.draft && document.activeElement !== $('mbRot')) $('mbRot').value = String(MAP.draft.north).replace('.', ',') + '°';
    var others = T.floors.filter(function (x) { return x.id !== f.id && x.geo; });
    $('mbCopyRow').hidden = !(MAP.align && others.length);
    $('mbCopySel').innerHTML = others.map(function (x) { return '<option value="' + x.id + '">' + esc(x.name) + '</option>'; }).join('');
    if (!MAP.align) {
      var n = floorScenes().filter(function (s) { return s.x != null; }).length;
      $('mbOk').innerHTML = f.geo ? '✓ Etaža je na mapi — <b>' + n + '</b> ' + panTxt(n) + ' GPS koordinate.' +
        '<small>' + f.geo.lat.toFixed(6) + ', ' + f.geo.lng.toFixed(6) + ' · sjever ' + String(f.north || 0).replace('.', ',') + '°</small>' : '';
    }
    $('mbOp').value = MAP.op;
  }
  function applyOp() { stage.style.setProperty('--planop', String(1 - MAP.op * 0.85)); }
  $('mbOp').addEventListener('input', function () { MAP.op = parseFloat(this.value); applyOp(); });
  $('mbOp').addEventListener('change', function () { pref.mapOp = MAP.op; savePref(); });
  [].forEach.call(document.querySelectorAll('#mapBox [data-rot]'), function (b) {
    b.onclick = function () { mapRotate(parseFloat(b.getAttribute('data-rot'))); };
  });
  $('mbRot').addEventListener('change', function () {
    var v = parseM(this.value); if (v == null || !MAP.draft) { mapBoxRender(); return; }
    MAP.draft.north = Math.round((((v % 360) + 360) % 360) * 10) / 10; this.blur(); mapDraftChanged();
  });
  $('mbRot').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); this.blur(); } });

  // pretraga: adresa (Google Places) ili koordinate / link sa Google mapa
  function parseCoords(t) {
    t = String(t || '');
    var m = t.match(/@(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/) || t.match(/!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/) ||
            t.match(/[?&](?:q|ll|query|center)=(-?\d{1,2}\.\d+)(?:,|%2C)\s*(-?\d{1,3}\.\d+)/i) ||
            t.match(/^\s*(-?\d{1,2}[.,]\d+)\s*[,;\s]\s*(-?\d{1,3}[.,]\d+)\s*$/);
    if (!m) return null;
    var la = parseFloat(m[1].replace(',', '.')), ln = parseFloat(m[2].replace(',', '.'));
    return (la >= -85 && la <= 85 && ln >= -180 && ln <= 180) ? { lat: la, lng: ln } : null;
  }
  function jumpTo(loc) {
    if (!MAP.align) startAlign(null);
    MAP.draft.lat = loc.lat; MAP.draft.lng = loc.lng;
    fitView();
    mapDraftChanged();
    toast('Plan je doveden na tu lokaciju — sad ga prevuci da legne na zgradu.');
  }
  $('mbGo').onclick = function () {
    var c = parseCoords($('mbCoord').value);
    if (!c) { toast('Upiši koordinate (npr. 42.4411, 19.2636) ili zalijepi link sa Google mapa.', 'err'); return; }
    jumpTo(c);
  };
  $('mbCoord').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); $('mbGo').onclick(); } });
  function mapSearchInit(pl) {
    if (!pl || !pl.PlaceAutocompleteElement || $('mbSearch').firstChild) return;
    try {
      var pac = new pl.PlaceAutocompleteElement();
      pac.setAttribute('placeholder', 'Pretraži adresu ili mjesto…');
      $('mbSearch').appendChild(pac);
      var pick = function (place) {
        if (!place) return;
        place.fetchFields({ fields: ['location', 'displayName'] }).then(function () {
          if (!place.location) return;
          jumpTo({ lat: place.location.lat(), lng: place.location.lng() });
        }).catch(function () { toast('Ne mogu da dobijem lokaciju tog mjesta (provjeri da je uključen „Places API (New)“).', 'err'); });
      };
      pac.addEventListener('gmp-select', function (ev) { if (ev.placePrediction) pick(ev.placePrediction.toPlace()); });
      pac.addEventListener('gmp-placeselect', function (ev) { if (ev.place) pick(ev.place); });
    } catch (x) { /* pretraga nije dostupna — ostaje polje za koordinate */ }
  }

  // pomjeranje mape mišem (u poravnanju): tačka zemlje ispod kursora prati kursor
  function mapDragBy(dx, dy, noSync) {
    if (!MAP.draft) return;
    var m = mpp(); if (!m) return;
    var px = -dx / view.z * m, py = -dy / view.z * m, r = MAP.draft.north * Math.PI / 180;
    var east = px * Math.cos(r) + py * Math.sin(r), north = px * Math.sin(r) - py * Math.cos(r);
    MAP.draft.lat += north / EARTH_R * 180 / Math.PI;
    MAP.draft.lng += east / (EARTH_R * Math.cos(MAP.draft.lat * Math.PI / 180)) * 180 / Math.PI;
    if (!noSync) mapSync();
  }
  // „Dovedi plan ovdje“: plan dolazi na sredinu ekrana, mapa ostaje gdje jeste
  function planToCenter() {
    if (!MAP.draft) startAlign(null);
    var W = wrap.clientWidth, H = wrap.clientHeight;
    var c = geoOf((W / 2 - view.tx) / view.z / view.w, (H / 2 - view.ty) / view.z / view.h, geoNow(), northNow());
    if (!c) return;
    MAP.draft.lat = c[0]; MAP.draft.lng = c[1];
    view.tx = W / 2 - view.w * view.z / 2; view.ty = H / 2 - view.h * view.z / 2; view.userMoved = true;
    applyView(); mapBoxRender();
  }
  $('mbHere').onclick = planToCenter;

  // položaj snimka ispod plana: sredina ekrana, ugao = sjever, zum iz metara po pikselu
  function mapSize() {
    var W = wrap.clientWidth, H = wrap.clientHeight, L = Math.ceil(Math.hypot(W, H)) + 8, el = $('gmap');
    MAP.L = L;
    el.style.width = L + 'px'; el.style.height = L + 'px';
    el.style.left = ((W - L) / 2) + 'px'; el.style.top = ((H - L) / 2) + 'px';
  }
  var mapRaf = 0;
  function mapSync() {
    if (!MAP || !MAP.on || !MAP.map) return;
    if (!mapRaf) mapRaf = requestAnimationFrame(mapSyncNow);
  }
  function mapSyncNow() {
    mapRaf = 0;
    var g = geoNow(), m = mpp();
    if (!g || !m) return;
    var W = wrap.clientWidth, H = wrap.clientHeight;
    if (Math.ceil(Math.hypot(W, H)) + 8 !== MAP.L) mapSize();
    var n = northNow();
    var c = geoOf((W / 2 - view.tx) / view.z / view.w, (H / 2 - view.ty) / view.z / view.h, g, n);
    var mPerPx = m / view.z;
    var zf = Math.log(156543.03392 * Math.cos(c[0] * Math.PI / 180) / mPerPx) / Math.LN2;
    var zi = Math.max(1, Math.min(MAP_MAXZ, Math.floor(zf)));
    var sc = Math.pow(2, zf - zi);
    $('gmap').style.transform = 'rotate(' + n + 'deg) scale(' + sc + ')';
    MAP.map.moveCamera({ center: { lat: c[0], lng: c[1] }, zoom: zi });
  }
  if (window.ResizeObserver) new ResizeObserver(function () { if (MAP.on && MAP.map) { mapSize(); mapSync(); } }).observe(wrap);

  // čuvanje
  $('mbCancel').onclick = function () {
    var f = floor();
    MAP.draft = null; MAP.align = false; wrap.classList.remove('aligning');
    if (!f.geo) { mapOff(); return; }
    renderCompass(); mapBoxRender(); mapSync(); renderDots();
  };
  // prekidač Mapa ↔ Raspored: lijevo se poravnava mapa, desno je mapa zaključana iza i pomjeraju se panorame
  [].forEach.call(document.querySelectorAll('#mbSeg button'), function (b) {
    b.onclick = function () {
      var m = b.getAttribute('data-m');
      if (m === 'map' && !MAP.align) { startAlign(null); toast('Režim Mapa: pomjeraj i okreći plan preko mape.'); }
      if (m === 'plan' && MAP.align) saveMap();
    };
  });
  $('mbCopyGo').onclick = function () {
    var o = T.floors.filter(function (x) { return x.id === parseInt($('mbCopySel').value, 10); })[0];
    if (!o || !MAP.draft) return;
    MAP.draft.lat = o.geo.lat; MAP.draft.lng = o.geo.lng; MAP.draft.north = o.north || 0;
    mapDraftChanged(); toast('Preuzet položaj etaže „' + o.name + '“ — provjeri da se poklapa.');
  };
  function saveMap() {
    var f = floor(), d0 = MAP.draft; if (!d0) return;
    var b = $('mbSave'); b.disabled = true;
    api('PUT', '/floors/' + f.id, { geo: { lat: d0.lat, lng: d0.lng }, north: d0.north }).then(function (d) {
      b.disabled = false;
      if (!d.ok) { toast(d.error, 'err'); return; }
      f.geo = { lat: Math.round(d0.lat * 1e8) / 1e8, lng: Math.round(d0.lng * 1e8) / 1e8 }; f.north = Math.round(d0.north * 10) / 10;
      MAP.draft = null; MAP.align = false; wrap.classList.remove('aligning');
      renderCompass(); mapBoxRender(); mapSync(); renderDots(); renderSelBox();
      toast('Mapa je sačuvana. Sad pomjeraj panorame — GPS koordinate se same ispravljaju.');
    });
  }
  $('mbSave').onclick = saveMap;
  $('mbRemove').onclick = function () {
    var f = floor();
    if (!confirm('Skinuti etažu „' + f.name + '“ sa mape?\n\nPanorame gube GPS koordinate (raspored ostaje kakav jeste).')) return;
    api('PUT', '/floors/' + f.id, { geo: null }).then(function (d) {
      if (!d.ok) return toast(d.error, 'err');
      f.geo = null; toast('Etaža je skinuta sa mape.'); mapFloorChanged();
    });
  };
  $('mbList').onclick = function () { showCoords(false); };
  function showCoords(justSaved) {
    var f = floor(), rows = floorScenes().filter(function (s) { return s.x != null; });
    var data = rows.map(function (s) { var ll = geoOf(s.x, s.y, f.geo, f.north || 0); return { s: s, ll: ll }; });
    var tsv = 'Panorama\tLat\tLng\n' + data.map(function (r) { return r.s.name + '\t' + r.ll[0].toFixed(7) + '\t' + r.ll[1].toFixed(7); }).join('\n');
    modal({
      title: justSaved ? '✓ Koordinate su unesene' : 'GPS koordinate — ' + f.name,
      sub: rows.length + ' ' + panTxt(rows.length).split(' ')[0] + ' na etaži „' + f.name + '“. Ako kasnije pomjeriš panoramu na rasporedu, koordinata se sama ispravi.',
      body: '<div class="geo-tbl"><table><thead><tr><th>#</th><th>Panorama</th><th>Lat</th><th>Lng</th></tr></thead><tbody>' +
        data.map(function (r, i) { return '<tr><td>' + (i + 1) + '</td><td>' + esc(r.s.name) + '</td><td class="mono">' + r.ll[0].toFixed(7) + '</td><td class="mono">' + r.ll[1].toFixed(7) + '</td></tr>'; }).join('') +
        '</tbody></table></div><div class="copy-row end"><button type="button" class="btn sm" id="geoCopy">Kopiraj tabelu (za Excel)</button></div>' +
        '<p class="hint-sm">Sjever etaže: ' + String(f.north || 0).replace('.', ',') + '° · sredina plana: ' + f.geo.lat.toFixed(7) + ', ' + f.geo.lng.toFixed(7) + '</p>',
      ok: 'Zatvori', noCancel: true, submit: function () { return true; },
      after: function () { $('geoCopy').onclick = function () { copyText(tsv, this); }; }
    });
  }
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && MAP.on && MAP.align && $('modalBack').hidden && document.activeElement && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) $('mbCancel').onclick();
  });

  // ═════════════════════ OBJAVA NA GOOGLE MAPI (Street View) ═════════════════════
  var GS = null, gPoll = null;
  var GST = { PUBLISHED: ['ok', 'Objavljena'], PENDING: ['wait', 'Google pregleda'], REJECTED: ['bad', 'Odbijena'], MISSING: ['bad', 'Nema je na Google-u'] };
  // ───────── PLOČICE (brzo učitavanje panorama, 08.12.2026) ─────────
  var TL = null, tlPoll = null;
  $('tTiles').onclick = function () { openTiles(); };
  function openTiles() {
    api('GET', '/tours/' + TID + '/tiles').then(function (d) {
      if (!d.ok) return toast(d.error, 'err');
      TL = d;
      modal({ title: 'Pločice — brzo učitavanje', sub: 'Svaka panorama se iseče na pločice u više oštrina. Tura tada prvo pokaže malu sliku, pa samo dio koji se gleda — otvara se mnogo brže, a zum i hod naprijed su oštri.',
        body: '<div id="tlBody"></div>', ok: 'Zatvori', noCancel: true, submit: function () { tlStop(); return true; } });
      $('modal').classList.add('wide');
      tlRender();
      if (TL.busy) tlStart();
    });
  }
  function tlStop() { if (tlPoll) { clearInterval(tlPoll); tlPoll = null; } }
  function tlStart() {
    tlStop();
    tlPoll = setInterval(function () {
      if ($('modalBack').hidden || !$('tlBody')) { tlStop(); return; }
      api('GET', '/tours/' + TID + '/tiles').then(function (d) {
        if (!d.ok) return;
        TL = d; tlRender(); tlBtn();
        if (!TL.busy) { tlStop(); toast(TL.done === TL.total ? 'Pločice su gotove za sve panorame.' : 'Gotovo.'); }
      });
    }, 1500);
  }
  function tlState(r) {
    if (r.state === 'working') return '<span class="gst run"><span class="spin"></span>pravi se</span>';
    if (r.state === 'queued') return '<span class="gst wait">čeka' + (r.pos != null ? ' (' + (r.pos + 1) + '.)' : '') + '</span>';
    if (r.state === 'error') return '<span class="gst bad" title="' + esc(r.err || '') + '">greška</span>';
    if (r.has) return '<span class="gst ok">✓ gotovo</span>';
    return '<span class="gst no">nema</span>';
  }
  function tlRender() {
    var b = $('tlBody'); if (!b || !TL) return;
    var miss = TL.total - TL.done - TL.busy, h = '';
    h += '<div class="tl-sum"><b>' + TL.done + ' od ' + TL.total + '</b> panorama ima pločice' +
      (TL.busy ? ' · <span class="tl-run"><span class="spin"></span>pravi se ' + TL.busy + '…</span>' : '') + '</div>';
    if (TL.total) h += '<div class="tl-bar"><i style="width:' + Math.round(100 * TL.done / TL.total) + '%"></i></div>';
    h += '<div class="g-tbl"><table><thead><tr><th>Panorama</th><th>Etaža</th><th>Oštrina</th><th>Stanje</th><th></th></tr></thead><tbody>' +
      TL.scenes.map(function (r) {
        return '<tr><td>' + esc(r.name) + '</td><td>' + esc(r.floor || '') + '</td><td>' + (r.has ? r.top + ' px' : '—') + '</td><td>' + tlState(r) + '</td>' +
          '<td>' + (r.state === 'queued' || r.state === 'working' ? '' : '<button type="button" class="btn sm ghost" data-tl="' + r.id + '">' + (r.has ? 'Ponovo' : 'Napravi') + '</button>') + '</td></tr>';
      }).join('') + '</tbody></table></div>';
    h += '<div class="tl-acts">' +
      '<button type="button" class="btn primary" id="tlMake"' + (miss > 0 ? '' : ' disabled') + '>Napravi pločice' + (miss > 0 ? ' (' + miss + ')' : '') + '</button>' +
      '<button type="button" class="btn ghost" id="tlRedo"' + (TL.total && !TL.busy ? '' : ' disabled') + '>Napravi ponovo sve</button>' +
      '<span class="hint-sm">Jedna panorama traje oko pola minute. Prozor možeš zatvoriti — pravi se u pozadini. Nove panorame dobiju pločice same, odmah posle ubacivanja.</span></div>';
    b.innerHTML = h;
    var go = function (body, msg) {
      api('POST', '/tours/' + TID + '/tiles', body).then(function (d) {
        if (!d.ok) return toast(d.error, 'err');
        TL = d; tlRender(); tlBtn(); if (TL.busy) tlStart();
        toast(d.queued ? msg : 'Nema šta da se pravi.');
      });
    };
    $('tlMake').onclick = function () { go({}, 'Pločice se prave u pozadini.'); };
    $('tlRedo').onclick = function () {
      if (!confirmTwice(this, 'Sigurno? (klikni opet)')) return;
      go({ redo: true }, 'Pločice se prave ponovo za sve panorame.');
    };
    Array.prototype.forEach.call(b.querySelectorAll('[data-tl]'), function (x) {
      x.onclick = function () { go({ scene_id: +x.getAttribute('data-tl') }, 'Pločice se prave za tu panoramu.'); };
    });
  }
  // isto dugme dva puta (bez prozora „Jesi li siguran“)
  function confirmTwice(btn, txt) {
    if (btn._armed) return true;
    var old = btn.textContent; btn._armed = true; btn.textContent = txt;
    setTimeout(function () { btn._armed = false; btn.textContent = old; }, 3000);
    return false;
  }
  // dugme u traci pokazuje da li neke panorame još nemaju pločice
  function tlBtn() {
    if (!TL) return;
    var miss = TL.total - TL.done;
    $('tTilesTxt').textContent = TL.busy ? 'Pločice…' : 'Pločice';
    $('tTiles').classList.toggle('warn', miss > 0 && !TL.busy);
    $('tTiles').title = TL.busy ? 'Pločice se prave u pozadini (' + TL.busy + ')' : (miss > 0 ? miss + ' panorama još nema pločice — klikni da ih napraviš' : 'Sve panorame imaju pločice (brzo učitavanje)');
  }
  function tlRefresh() {
    api('GET', '/tours/' + TID + '/tiles').then(function (d) {
      if (!d.ok) return;
      TL = d; tlBtn();
      if ($('tlBody')) { tlRender(); if (TL.busy && !tlPoll) tlStart(); }
      else if (TL.busy && !tlRefresh.t) tlRefresh.t = setTimeout(function () { tlRefresh.t = null; tlRefresh(); }, 5000);   // traka se osvježi kad završi
    });
  }
  tlRefresh();

  $('tGoogle').onclick = function () { openGoogle(); };
  function openGoogle() {
    api('GET', '/tours/' + TID + '/google').then(function (d) {
      if (!d.ok) return toast(d.error, 'err');
      GS = d;
      modal({ title: 'Google mapa (Street View)', sub: 'Panorame idu na Google mapu sa GPS koordinatama iz rasporeda i povezane strelicama kao u turi.',
        body: '<div id="gBody"></div>', ok: 'Zatvori', noCancel: true,
        submit: function () { stopPoll(); return true; } });
      $('modal').classList.add('wide', 'gwide');
      gRender();
      if (GS.job && GS.job.state === 'run') startPoll();
    });
  }
  function stopPoll() { if (gPoll) { clearInterval(gPoll); gPoll = null; } }
  function startPoll() {
    stopPoll();
    gPoll = setInterval(function () {
      if ($('modalBack').hidden || !$('gBody')) { stopPoll(); return; }
      api('GET', '/tours/' + TID + '/google').then(function (d) {
        if (!d.ok) return;
        GS = d; gRender();
        if (!GS.job || GS.job.state !== 'run') { stopPoll(); toast(GS.job ? GS.job.msg : 'Gotovo.', GS.job && GS.job.state === 'error' ? 'err' : ''); }
      });
    }, 1500);
  }
  function gStatus(r) {
    if (r.gsv_id) {
      var st = GST[r.gsv_status] || GST.PENDING;
      return '<span class="gst ' + st[0] + '">' + st[1] + '</span>' + (r.gsv_share ? ' <a href="' + esc(r.gsv_share) + '" target="_blank" rel="noopener">↗</a>' : '') +
        (r.gsv_sync === 'need' ? '<div class="g-wait" title="Google još obrađuje sliku — strelice i položaj se postave sami čim bude spremna (server provjerava svakih 30 min)">strelice čekaju obradu</div>' : '');
    }
    if (GS.job && GS.job.state === 'run' && GS.job.cur === r.id) return '<span class="gst run"><span class="spin"></span>šalje se</span>';
    return r.lat == null ? '<span class="gst no">bez GPS</span>' : '<span class="gst no">nije poslata</span>';
  }
  // šta Google stvarno ima zapisano (pročitano sa Google-a pri „Osvježi status“)
  function gConn(r) {
    if (!r.gsv_id || r.gsv_conn == null) return '';
    var ok = r.gsv_conn >= r.links.length && r.links.length > 0;
    var tip = 'Google ima zapisano ' + r.gsv_conn + ' strelica za ovu sliku' + (r.gsv_pose && r.gsv_pose.heading != null ? ', smjer ' + Math.round(r.gsv_pose.heading) + '°' : '') +
      (r.gsv_pose && r.gsv_pose.lat != null ? ', GPS ' + (+r.gsv_pose.lat).toFixed(6) + ', ' + (+r.gsv_pose.lng).toFixed(6) : '');
    return '<div class="g-gc ' + (ok ? 'ok' : 'no') + '" title="' + esc(tip) + '">Google: ' + r.gsv_conn + (ok ? ' ✓' : '') + '</div>';
  }
  function gRender() {
    var b = $('gBody'); if (!b || !GS) return;
    var job = GS.job, run = job && job.state === 'run';
    var h = '';
    // nalog
    h += '<div class="g-sec"><div class="g-acc">';
    if (!GS.configured) h += '<span>Google ključevi nisu upisani.</span><a class="btn sm" href="' + P + '/panel#google" target="_blank">Panel → Google ↗</a>';
    else if (GS.connected) h += '<span class="g-ok">✓ Povezan nalog <b>' + esc(GS.email || '') + '</b><small>ispod panorama na mapi piše ime ovog naloga</small></span>' +
      '<button type="button" class="btn sm ghost" id="gDisc">Prekini vezu</button>';
    else h += '<span>Poveži Google nalog kojim objavljuješ (npr. 3D Tour). Veza u probnom režimu traje 7 dana.</span>' +
      '<a class="btn sm primary" href="' + P + '/google/connect?next=' + encodeURIComponent(location.pathname + '#google') + '">Poveži Google nalog</a>';
    h += '</div></div>';
    // provjera
    h += '<div class="g-sec"><h4>Provjera</h4><ul class="g-checks">' + GS.checks.map(function (c) {
      return '<li class="' + c[0] + '"><i>' + (c[0] === 'ok' ? '✓' : c[0] === 'warn' ? '!' : '✕') + '</i><span>' + esc(c[1]) + '</span></li>';
    }).join('') + '</ul>' +
      (GS.scenes.some(function (r) { return r.lat != null && r.head_src === 'manual'; })
        ? '<div class="g-auto"><button type="button" class="btn sm" id="gAuto">Preračunaj smjer svima automatski</button>' +
          '<span class="hint-sm">Smjer se inače računa sam iz strelica (gdje je strelica na slici i gdje je na rasporedu panorama u koju vodi). ' +
          'Ovo dugme i ručno postavljene smjerove (oznaka „ručno“ u tabeli) zamijeni automatskim.</span></div>' : '') +
      '</div>';
    // firma
    h += '<div class="g-sec"><h4>Firma na Google mapi <small>(opciono)</small></h4><div class="g-place">' +
      (GS.place ? '<span class="g-pl">📍 ' + esc(GS.place.name || GS.place.id) + '</span><button type="button" class="btn sm ghost" id="gPlDel">Ukloni</button>'
                : '<span class="hint-sm">Ture će se pojaviti i na kartici te firme (hotel, restoran…). Pretraži je:</span>') +
      '</div><div id="gPlSearch" class="g-pls"></div></div>';
    // etaže
    if (GS.multi) {
      h += '<div class="g-sec"><h4>Etaže na Google-u <small>oznaka do 3 znaka, npr. P, 1, -1</small></h4><div class="g-levels">' + GS.floors.map(function (f) {
        return '<label class="g-lv"><span>' + esc(f.name) + (f.on_map ? '' : ' <em>nije na mapi</em>') + '</span>' +
          '<input class="input" data-lvname="' + f.id + '" maxlength="3" value="' + esc(f.level.name) + '" title="Oznaka (do 3 znaka)">' +
          '<input class="input num" data-lvnum="' + f.id + '" value="' + esc(String(f.level.num)) + '" title="Redni broj (0 = prizemlje, -1 = podrum)"></label>';
      }).join('') + '</div></div>';
    }
    // panorame
    var sent = GS.scenes.filter(function (r) { return r.gsv_id; }).length;
    h += '<div class="g-sec"><h4>Panorame <small>' + sent + ' od ' + GS.scenes.length + ' na Google-u</small></h4><div class="g-tbl"><table><thead><tr>' +
      '<th></th><th>Panorama</th><th>GPS</th><th title="Smjer sredine slike (od sjevera)">Smjer</th><th title="Veze ka drugim panoramama">Veze</th><th>Google</th></tr></thead><tbody>' +
      GS.scenes.map(function (r) {
        return '<tr><td><img src="' + esc(r.thumb) + '" alt=""></td><td>' + esc(r.name) + (r.gsv_err ? '<div class="g-err" title="' + esc(r.gsv_err) + '">' + esc(r.gsv_err) + '</div>' : '') + '</td>' +
          '<td>' + (r.lat != null ? '<span class="g-y">✓</span>' : '<span class="g-n">—</span>') + '</td>' +
          '<td>' + (r.heading != null ? Math.round(r.heading) + '°' + (r.head_src === 'manual' ? '<div class="g-gc" title="Smjer je postavljen ručno u editoru panorame">ručno</div>' : '')
                                      : '<span class="g-w" title="Nema strelice ka drugoj panorami na istoj etaži — dodaj je ili podesi smjer ručno u editoru panorame">?</span>') + '</td>' +
          '<td>' + (r.links.length || '<span class="g-w">0</span>') + gConn(r) +
            (r.links_off ? '<div class="g-gc" title="Strelice kojima je isključena kvačica „Strelica na Google mapi“">bez Google-a: ' + r.links_off + '</div>' : '') +
            (r.crowd && r.crowd.length ? '<div class="g-gc no" title="' + esc(r.crowd.map(function (c) { return c[0] + ' i ' + c[1] + ' (razlika ' + c[2] + '°)'; }).join('; ')) +
              ' — Google ih crta jednu preko druge">⚠ preklapanje</div>' : '') +
          '</td><td>' + gStatus(r) + '</td></tr>';
      }).join('') + '</tbody></table></div></div>';
    // posao / dugmad
    if (job) {
      var pct = job.total ? Math.round(job.done / job.total * 100) : (run ? 5 : 100);
      h += '<div class="g-job ' + job.state + '"><div class="g-bar"><i style="width:' + pct + '%"></i></div><p>' + esc(job.msg || '') + '</p>' +
        (job.errors && job.errors.length ? '<ul>' + job.errors.map(function (e) { return '<li>' + esc(e) + '</li>'; }).join('') + '</ul>' : '') + '</div>';
    }
    h += '<div class="g-acts"><button type="button" class="btn primary" id="gPub"' + (GS.can_publish ? '' : ' disabled') + '>' +
      (run ? 'Šalje se…' : sent ? 'Objavi / ažuriraj na Google' : 'Objavi na Google') + '</button>' +
      (sent ? '<button type="button" class="btn" id="gRef"' + (run ? ' disabled' : '') + '>Osvježi status</button>' +
              '<button type="button" class="btn danger" id="gDel"' + (run ? ' disabled' : '') + '>Ukloni sa Google</button>' : '') + '</div>' +
      '<p class="hint-sm">Šalju se originali (bez smanjivanja), jedan po jedan — može potrajati par minuta po panorami. Možeš zatvoriti ovaj prozor, slanje ide dalje na serveru. ' +
      'Kad nešto promijeniš u turi (pomjeriš panoramu, dodaš strelicu, uključiš/isključiš „Strelica na Google mapi“), klikni ponovo „Objavi / ažuriraj“ — ponovo se šalju samo nove panorame, ostalima se samo ispravi položaj i veze. ' +
      'Google pregleda slike prije objave (od par sati do par dana).</p>';
    b.innerHTML = h;
    gWire();
  }
  function gSave(body) {
    return api('PUT', '/tours/' + TID + '/google', body).then(function (d) {
      if (!d.ok) { toast(d.error, 'err'); return; }
      GS = d; gRender();
    });
  }
  function gWire() {
    if ($('gDisc')) $('gDisc').onclick = function () {
      if (!confirm('Prekinuti vezu sa Google nalogom?\n\nVeć objavljene panorame ostaju na Google mapi.')) return;
      api('POST', '/google/disconnect').then(function () { openGoogleRefresh(); });
    };
    if ($('gPlDel')) $('gPlDel').onclick = function () { gSave({ place: null }); };
    if ($('gAuto')) $('gAuto').onclick = function () {
      if (!confirm('Zamijeniti ručno postavljene smjerove automatskim (iz strelica)?\n\nPanoramama koje nemaju strelicu ka drugoj panorami na istoj etaži ručni smjer ostaje.')) return;
      var b = this; b.disabled = true;
      api('POST', '/tours/' + TID + '/google/headings', { overwrite: true }).then(function (d) {
        if (!d.ok) { b.disabled = false; return toast(d.error, 'err'); }
        GS = d; gRender(); load();
        var msg = 'Smjer se sada računa sam za ' + d.done.length + '.';
        if (d.skipped.length) msg += ' Bez strelice ka panorami na istoj etaži: ' + d.skipped.join(', ') + ' — dodaj im strelicu ili podesi smjer ručno (editor panorame → Smjer na tlocrtu).';
        if (d.rough.length) msg += ' Provjeri: ' + d.rough.join(', ') + ' (strelice ne pokazuju baš isti pravac).';
        modal({ title: 'Smjer na tlocrtu', sub: msg, ok: 'U redu', noCancel: true, submit: function () { setTimeout(openGoogle, 50); return true; } });
      });
    };
    [].forEach.call(document.querySelectorAll('#gBody [data-lvname], #gBody [data-lvnum]'), function (inp) {
      inp.onchange = function () {
        var fid = inp.getAttribute('data-lvname') || inp.getAttribute('data-lvnum'), lv = {};
        lv[fid] = { name: document.querySelector('[data-lvname="' + fid + '"]').value, num: document.querySelector('[data-lvnum="' + fid + '"]').value };
        gSave({ levels: lv });
      };
      inp.onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); inp.blur(); } };
    });
    if ($('gPub')) $('gPub').onclick = function () {
      var b = this; b.disabled = true;
      api('POST', '/tours/' + TID + '/google/publish', { upload: true }).then(function (d) {
        if (!d.ok) { b.disabled = false; return toast(d.error, 'err'); }
        GS = d; gRender(); startPoll();
      });
    };
    if ($('gRef')) $('gRef').onclick = function () {
      var b = this; b.disabled = true;
      api('POST', '/tours/' + TID + '/google/refresh').then(function (d) {
        if (!d.ok) { b.disabled = false; return toast(d.error, 'err'); }
        GS = d; gRender(); toast('Status je osvježen.');
      });
    };
    if ($('gDel')) $('gDel').onclick = function () {
      if (!confirm('Ukloniti SVE panorame ove ture sa Google mape?\n\nBrišu se sa Google-a (kod nas ostaju). Ovo se ne može vratiti — ponovna objava ih šalje iznova i Google ih ponovo pregleda.')) return;
      api('POST', '/tours/' + TID + '/google/remove').then(function (d) {
        if (!d.ok) return toast(d.error, 'err');
        GS = d; gRender(); toast('Tura je uklonjena sa Google mape.');
      });
    };
    gPlaceSearch();
  }
  function openGoogleRefresh() { api('GET', '/tours/' + TID + '/google').then(function (d) { if (d.ok) { GS = d; gRender(); } }); }
  function gPlaceSearch() {
    var box = $('gPlSearch'); if (!box || GS.place) return;
    if (!MAPS_KEY) { box.innerHTML = '<span class="hint-sm">Za pretragu firmi treba API key (Panel → Google).</span>'; return; }
    loadMaps().then(function () { return google.maps.importLibrary('places'); }).then(function (pl) {
      if (!$('gPlSearch') || $('gPlSearch').firstChild || !pl.PlaceAutocompleteElement) return;
      var pac = new pl.PlaceAutocompleteElement();
      pac.setAttribute('placeholder', 'Naziv firme ili adresa…');
      $('gPlSearch').appendChild(pac);
      var pick = function (place) {
        if (!place) return;
        place.fetchFields({ fields: ['id', 'displayName', 'formattedAddress'] }).then(function () {
          gSave({ place: { id: place.id, name: (place.displayName || '') + (place.formattedAddress ? ' — ' + place.formattedAddress : '') } });
        }).catch(function () { toast('Ne mogu da pročitam to mjesto (Places API).', 'err'); });
      };
      pac.addEventListener('gmp-select', function (ev) { if (ev.placePrediction) pick(ev.placePrediction.toPlace()); });
      pac.addEventListener('gmp-placeselect', function (ev) { if (ev.place) pick(ev.place); });
    }).catch(function () { if ($('gPlSearch')) $('gPlSearch').innerHTML = '<span class="hint-sm">Pretraga firmi trenutno ne radi (Google mapa se nije učitala).</span>'; });
  }
  // povratak sa Google prijave: ?google=ok|err&gmsg=…#google
  (function () {
    var q = new URLSearchParams(location.search);
    if (q.get('google')) {
      toast(q.get('gmsg') || '', q.get('google') === 'ok' ? '' : 'err');
      history.replaceState(null, '', location.pathname + location.hash);
    }
    if (/#google\b/.test(location.hash)) { history.replaceState(null, '', location.pathname); setTimeout(openGoogle, 400); }
  })();

  // start
  load().then(function () { fitView(); });
})();
