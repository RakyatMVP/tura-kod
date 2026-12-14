/* Virtuelna tura IGNI — admin panel (faza 1–2, 23.10.2026; desni panel Aktivnost) */
(function () {
  'use strict';
  var P = document.body.getAttribute('data-prefix');
  var $ = function (id) { return document.getElementById(id); };

  // ───────── API ─────────
  function api(method, path, body) {
    var opt = { method: method, credentials: 'same-origin', headers: { 'X-Tura': '1' } };
    if (body !== undefined) {
      opt.headers['Content-Type'] = 'application/json';
      opt.body = JSON.stringify(body);
    }
    return fetch(P + '/api' + path, opt).then(function (r) {
      if (r.status === 401) { location.href = P + '/login'; return new Promise(function () {}); }
      if (method !== 'GET' && r.ok) setTimeout(loadActivity, 400);    // promjena → osvježi panel Aktivnost
      return r.json().catch(function () { return { ok: false, error: 'Greška servera (' + r.status + ').' }; });
    }, function () {
      return { ok: false, error: 'Nema veze sa serverom.' };
    });
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function initials(name) {
    var p = String(name || '?').trim().split(/\s+/);
    return ((p[0] || '?')[0] + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase();
  }
  function fmtDate(ts) {
    if (!ts) return 'nikad';
    var d = new Date(ts * 1000), z = function (n) { return (n < 10 ? '0' : '') + n; };
    return z(d.getDate()) + '.' + z(d.getMonth() + 1) + '.' + d.getFullYear() + ' ' + z(d.getHours()) + ':' + z(d.getMinutes());
  }

  var toastT;
  function toast(msg, kind) {
    var t = $('toast');
    t.textContent = msg;
    t.className = 'toast show ' + (kind || 'ok');
    clearTimeout(toastT);
    toastT = setTimeout(function () { t.className = 'toast ' + (kind || 'ok'); }, 2600);
  }

  // ───────── Navigacija ─────────
  var SECTIONS = ['ture', 'statistika', 'admini', 'google', 'sifra'];
  function show(sec) {
    if (SECTIONS.indexOf(sec) < 0) sec = 'ture';
    document.querySelectorAll('[data-page]').forEach(function (el) { el.hidden = el.getAttribute('data-page') !== sec; });
    document.querySelectorAll('.nav button').forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-sec') === sec); });
    if (location.hash !== '#' + sec) history.replaceState(null, '', '#' + sec);
    closeMenu();
    if (sec === 'ture') loadTours();
    if (sec === 'statistika') loadStats();
    if (sec === 'admini') loadAdmins();
    if (sec === 'sifra') setTimeout(function () { $('pwCur').focus(); }, 30);
    if (sec === 'google') loadGoogle();
  }

  // ───────── Google podešavanja ─────────
  function gFill(d) {
    $('gKey').value = d.maps_key || ''; $('gCid').value = d.client_id || ''; $('gSec').value = '';
    $('gSec').placeholder = d.has_secret ? '•••••• sačuvan — upiši samo ako ga mijenjaš' : 'još nije upisan';
    $('gRedir').value = d.redirect_uri || '';
    var parts = [];
    parts.push(d.maps_key ? '✓ Mapa: ključ je upisan' : '✗ Mapa: nema ključa');
    parts.push(d.client_id && d.has_secret ? '✓ Objava: Client ID i secret su upisani' : '✗ Objava: fali Client ID ili secret');
    $('gState').textContent = parts.join(' · ');
  }
  function loadGoogle() {
    $('gErr').hidden = true;
    api('GET', '/settings/google').then(function (d) { if (d.ok) gFill(d); else toast(d.error, 'err'); });
  }
  $('gForm').addEventListener('submit', function (e) {
    e.preventDefault();
    $('gErr').hidden = true; $('gSave').disabled = true;
    var body = { maps_key: $('gKey').value.trim(), client_id: $('gCid').value.trim() };
    if ($('gSec').value.trim()) body.client_secret = $('gSec').value.trim();
    api('PUT', '/settings/google', body).then(function (d) {
      $('gSave').disabled = false;
      if (!d.ok) { $('gErr').textContent = d.error; $('gErr').hidden = false; return; }
      gFill(d); toast('Google podešavanja su sačuvana.');
    });
  });
  $('gRedirCopy').onclick = function () {
    var b = this, v = $('gRedir').value;
    var ok = function () { b.textContent = 'Kopirano ✓'; setTimeout(function () { b.textContent = 'Kopiraj'; }, 1500); };
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(v).then(ok);
    else { $('gRedir').select(); try { document.execCommand('copy'); ok(); } catch (x) { /* */ } }
  };
  document.querySelectorAll('.nav button').forEach(function (b) {
    b.onclick = function () { show(b.getAttribute('data-sec')); };
  });

  function openMenu() { $('side').classList.add('open'); $('scrim').hidden = false; }
  function closeMenu() { $('side').classList.remove('open'); $('scrim').hidden = true; }
  $('menuBtn').onclick = openMenu;
  $('scrim').onclick = closeMenu;

  $('meAvatar').textContent = initials($('meName').textContent);

  $('logoutBtn').onclick = function () {
    api('POST', '/logout').then(function () { location.href = P + '/login'; });
  };

  // ───────── Modal ─────────
  var modalSubmit = null;
  function modal(o) {
    $('mTitle').textContent = o.title;
    $('mSub').textContent = o.sub || '';
    $('mSub').hidden = !o.sub;
    $('mBody').innerHTML = o.body || '';
    $('mErr').hidden = true;
    $('mOk').textContent = o.ok || 'Sačuvaj';
    $('mOk').className = 'btn ' + (o.danger ? 'danger' : 'primary');
    $('mOk').disabled = false;
    modalSubmit = o.submit;
    $('modalBack').hidden = false;
    var first = $('mBody').querySelector('input');
    setTimeout(function () { (first || $('mOk')).focus(); }, 30);
  }
  function closeModal() { $('modalBack').hidden = true; modalSubmit = null; }
  function modalErr(t) { $('mErr').textContent = t; $('mErr').hidden = !t; }
  $('mCancel').onclick = closeModal;
  $('modalBack').addEventListener('mousedown', function (e) { if (e.target === $('modalBack')) closeModal(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !$('modalBack').hidden) closeModal(); });
  $('modal').addEventListener('submit', function (e) {
    e.preventDefault();
    if (!modalSubmit) return;
    modalErr('');
    $('mOk').disabled = true;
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

  // ───────── Admini ─────────
  var admins = [];
  function loadAdmins() {
    api('GET', '/admins').then(function (d) {
      if (!d.ok) { $('adminRows').innerHTML = '<tr><td colspan="5" class="dim">' + esc(d.error) + '</td></tr>'; return; }
      admins = d.admins;
      $('adminRows').innerHTML = admins.map(function (a) {
        var acts = a.is_me
          ? '<button class="btn sm" data-act="rename" data-id="' + a.id + '">Ime</button>' +
            '<button class="btn sm" data-act="mypw">Šifra</button>'
          : '<button class="btn sm" data-act="rename" data-id="' + a.id + '">Ime</button>' +
            '<button class="btn sm" data-act="pw" data-id="' + a.id + '">Nova šifra</button>' +
            '<button class="btn sm danger" data-act="del" data-id="' + a.id + '">Obriši</button>';
        return '<tr>' +
          '<td><div class="who"><div class="avatar">' + esc(initials(a.name || a.username)) + '</div><div>' +
            esc(a.name || a.username) + (a.is_me ? '<span class="tag-me">ti</span>' : '') + '</div></div></td>' +
          '<td data-l="Korisničko ime"><span class="uname">' + esc(a.username) + '</span></td>' +
          '<td data-l="Zadnja prijava" class="dim">' + fmtDate(a.last_login) + '</td>' +
          '<td data-l="Dodao" class="dim">' + esc(a.created_by || '—') + '</td>' +
          '<td class="actions">' + acts + '</td>' +
        '</tr>';
      }).join('');
    });
  }
  function findAdmin(id) { for (var i = 0; i < admins.length; i++) if (admins[i].id === id) return admins[i]; return null; }

  $('adminRows').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-act]');
    if (!b) return;
    var act = b.getAttribute('data-act');
    var a = findAdmin(parseInt(b.getAttribute('data-id'), 10));
    if (act === 'mypw') { show('sifra'); return; }
    if (!a) return;

    if (act === 'rename') {
      modal({
        title: 'Promijeni ime', sub: a.username,
        body: field('fName', 'Ime i prezime', 'text', 'maxlength="80" value="' + esc(a.name) + '"'),
        submit: function () {
          var n = val('fName').trim();
          if (!n) return 'Upišite ime.';
          return api('PUT', '/admins/' + a.id, { name: n }).then(function (d) {
            if (!d.ok) return d.error;
            if (a.is_me) { $('meName').textContent = n; $('meAvatar').textContent = initials(n); }
            toast('Ime sačuvano.'); loadAdmins(); return true;
          });
        }
      });
    }

    if (act === 'pw') {
      modal({
        title: 'Nova šifra za ' + (a.name || a.username),
        sub: 'Biće odjavljen sa svih uređaja i prijaviće se novom šifrom.',
        body: field('fPw', 'Nova šifra (najmanje 8 znakova)', 'password', 'autocomplete="new-password"') +
              field('fPw2', 'Ponovi šifru', 'password', 'autocomplete="new-password"'),
        submit: function () {
          if (val('fPw').length < 8) return 'Šifra mora imati najmanje 8 znakova.';
          if (val('fPw') !== val('fPw2')) return 'Šifre se ne poklapaju.';
          return api('PUT', '/admins/' + a.id + '/password', { password: val('fPw') }).then(function (d) {
            if (!d.ok) return d.error;
            toast('Šifra promijenjena.'); return true;
          });
        }
      });
    }

    if (act === 'del') {
      modal({
        title: 'Obrisati admina?',
        sub: (a.name || a.username) + ' (' + a.username + ') više neće moći da se prijavi.',
        ok: 'Obriši', danger: true,
        submit: function () {
          return api('DELETE', '/admins/' + a.id).then(function (d) {
            if (!d.ok) return d.error;
            toast('Admin obrisan.'); loadAdmins(); return true;
          });
        }
      });
    }
  });

  $('addAdminBtn').onclick = function () {
    modal({
      title: 'Novi admin',
      sub: 'Ima ista prava kao i vi. Javite mu korisničko ime i šifru.',
      body: field('fName', 'Ime i prezime', 'text', 'maxlength="80"') +
            field('fUser', 'Korisničko ime (mala slova, brojevi, . _ -)', 'text', 'maxlength="32" autocapitalize="none" spellcheck="false" autocomplete="off"') +
            field('fPw', 'Šifra (najmanje 8 znakova)', 'password', 'autocomplete="new-password"') +
            field('fPw2', 'Ponovi šifru', 'password', 'autocomplete="new-password"'),
      ok: 'Dodaj',
      submit: function () {
        var n = val('fName').trim(), u = val('fUser').trim().toLowerCase();
        if (!n) return 'Upišite ime.';
        if (!/^[a-z0-9._-]{3,32}$/.test(u)) return 'Korisničko ime: 3–32 znaka, samo mala slova, brojevi i . _ -';
        if (val('fPw').length < 8) return 'Šifra mora imati najmanje 8 znakova.';
        if (val('fPw') !== val('fPw2')) return 'Šifre se ne poklapaju.';
        return api('POST', '/admins', { name: n, username: u, password: val('fPw') }).then(function (d) {
          if (!d.ok) return d.error;
          toast('Admin "' + u + '" dodat.'); loadAdmins(); return true;
        });
      }
    });
  };

  // ───────── Ture ─────────
  function plural(n, one, few, many) {
    var m10 = n % 10, m100 = n % 100;
    if (m10 === 1 && m100 !== 11) return n + ' ' + one;
    if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return n + ' ' + few;
    return n + ' ' + many;
  }
  // Ture su podijeljene po adminima (tabovi koji se otvaraju ka dolje). Svi admini vide sve ture.
  var TD = null;                                   // { tours, admins, me_id }
  var secOpen = {};
  try { secOpen = JSON.parse(localStorage.getItem('igni_tabs') || '{}') || {}; } catch (x) { secOpen = {}; }
  function saveSec() { try { localStorage.setItem('igni_tabs', JSON.stringify(secOpen)); } catch (x) { /* */ } }
  function tourCard(t) {
    var cover = t.cover
      ? '<img src="' + esc(t.cover) + '" alt="" loading="lazy" draggable="false">'
      : '<div class="tc-noimg"><svg viewBox="0 0 40 40"><use href="#logo"/></svg><span>Nema panorama</span></div>';
    return '<a class="tour-card" href="' + P + '/panel/tura/' + t.id + '" draggable="true" data-tid="' + t.id + '">' +
      '<div class="tc-cover">' + cover +
        '<span class="tc-badge ' + (t.published ? 'on' : '') + '">' + (t.published ? 'Objavljena' : 'Nije objavljena') + '</span>' +
        '<button class="tc-more" data-more="' + t.id + '" title="Preuzmi originale · predaj drugom adminu">⋯</button></div>' +
      '<div class="tc-body">' +
        '<div class="tc-name">' + esc(t.name) + '</div>' +
        (t.client ? '<div class="tc-client">' + esc(t.client) + '</div>' : '') +
        '<div class="tc-meta">' + plural(t.n_scenes, 'panorama', 'panorame', 'panorama') + ' · ' +
          plural(t.n_floors, 'etaža', 'etaže', 'etaža') + '<span>' + fmtDate(t.updated_at).split(' ')[0] + '</span></div>' +
      '</div></a>';
  }
  function loadTours() {
    api('GET', '/tours').then(function (d) {
      if (!d.ok) { $('tourGrid').innerHTML = '<div class="dim">' + esc(d.error) + '</div>'; return; }
      TD = d; renderTours();
    });
  }
  function renderTours() {
    var d = TD;
    $('tourEmpty').hidden = d.tours.length > 0;
    if (!d.tours.length) { $('tourGrid').innerHTML = ''; return; }
    var ids = {}; d.admins.forEach(function (a) { ids[a.id] = a; });
    var order = d.admins.slice().sort(function (a, b) { return (a.id === d.me_id ? -1 : 0) - (b.id === d.me_id ? -1 : 0); });
    var groups = order.map(function (a) { return { key: String(a.id), id: a.id, name: a.name, me: a.id === d.me_id, list: [] }; });
    var byId = {}; groups.forEach(function (g) { byId[g.id] = g; });
    var none = { key: 'none', id: null, name: 'Bez vlasnika', list: [] };
    d.tours.forEach(function (t) { (byId[t.owner_id] || none).list.push(t); });
    if (none.list.length) groups.push(none);
    $('tourGrid').innerHTML = groups.map(function (g) {
      var open = secOpen[g.key] !== undefined ? secOpen[g.key] : (g.me || g.list.length > 0);
      return '<section class="own-sec' + (open ? ' open' : '') + '" data-key="' + g.key + '" data-owner="' + (g.id || '') + '">' +
        '<button class="own-head" data-toggle="' + g.key + '">' +
          '<span class="own-av">' + esc(initials(g.name)) + '</span>' +
          '<span class="own-name">' + esc(g.name) + (g.me ? ' <i>(ti)</i>' : '') + '</span>' +
          '<span class="own-cnt">' + plural(g.list.length, 'tura', 'ture', 'tura') + '</span>' +
          '<span class="own-drop">Pusti ovdje — tura prelazi kod ' + esc(g.name) + '</span>' +
          '<svg class="own-chev" viewBox="0 0 24 24"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>' +
        '</button>' +
        '<div class="own-body">' + (g.list.length ? '<div class="tour-grid">' + g.list.map(tourCard).join('') + '</div>'
          : '<div class="own-empty">Nema tura. ' + (g.id ? 'Prevuci karticu ture ovdje ili je predaj preko ⋯ na kartici.' : '') + '</div>') + '</div>' +
      '</section>';
    }).join('');
  }
  // otvaranje / zatvaranje tabova
  $('tourGrid').addEventListener('click', function (e) {
    var m = e.target.closest('[data-more]');
    if (m) { e.preventDefault(); e.stopPropagation(); ownerMenu(parseInt(m.getAttribute('data-more'), 10), m); return; }
    var h = e.target.closest('[data-toggle]'); if (!h) return;
    var sec = h.parentNode, key = h.getAttribute('data-toggle'), open = !sec.classList.contains('open');
    sec.classList.toggle('open', open); secOpen[key] = open; saveSec();
  });
  // predaja ture drugom adminu
  function tourById(id) { for (var i = 0; i < TD.tours.length; i++) if (TD.tours[i].id === id) return TD.tours[i]; return null; }
  function adminName(id) { for (var i = 0; i < TD.admins.length; i++) if (TD.admins[i].id === id) return TD.admins[i].name; return '?'; }
  function setOwner(tid, oid) {
    var t = tourById(tid); if (!t || t.owner_id === oid) return;
    api('PUT', '/tours/' + tid, { owner_id: oid }).then(function (d) {
      if (!d.ok) return toast(d.error, 'err');
      t.owner_id = oid; secOpen[String(oid)] = true; saveSec(); renderTours();
      toast('„' + t.name + '“ je sada kod: ' + adminName(oid));
    });
  }
  var ownPop = null;
  function closeOwnPop() { if (ownPop) { ownPop.remove(); ownPop = null; } }
  function ownerMenu(tid, btn) {
    closeOwnPop();
    var t = tourById(tid); if (!t) return;
    ownPop = document.createElement('div'); ownPop.className = 'own-pop';
    var mb = Math.round((t.orig_bytes || 0) / 1048576);
    ownPop.innerHTML = (t.n_scenes ? '<a class="own-dl" href="' + P + '/api/tours/' + tid + '/originals.zip" download>' +
        '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11M7 10.5l5 5 5-5M5 20h14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>' +
        '<span><b>Preuzmi originale</b><i>' + plural(t.n_scenes, 'panorama', 'panorame', 'panorama') + (mb ? ' · ~' + (mb >= 1024 ? (mb / 1024).toFixed(1) + ' GB' : mb + ' MB') : '') + ' · ZIP</i></span></a>' : '') +
      '<div class="own-pop-t">Predaj turu adminu</div>' + TD.admins.map(function (a) {
      return '<button data-oid="' + a.id + '"' + (a.id === t.owner_id ? ' class="cur" disabled' : '') + '><span class="own-av sm">' + esc(initials(a.name)) + '</span>' +
        esc(a.name) + (a.id === TD.me_id ? ' (ti)' : '') + (a.id === t.owner_id ? ' <i>— sada</i>' : '') + '</button>';
    }).join('');
    document.body.appendChild(ownPop);
    var r = btn.getBoundingClientRect(), pw = ownPop.offsetWidth, ph = ownPop.offsetHeight;
    ownPop.style.left = Math.max(8, Math.min(window.innerWidth - pw - 8, r.right - pw)) + 'px';
    ownPop.style.top = (r.bottom + ph + 8 > window.innerHeight ? Math.max(8, r.top - ph - 4) : r.bottom + 4) + 'px';
    ownPop.addEventListener('click', function (e) {
      if (e.target.closest('.own-dl')) { setTimeout(closeOwnPop, 50); toast('Preuzimanje originala je krenulo — prati ga u browseru (Preuzimanja).'); return; }
      var b = e.target.closest('[data-oid]'); if (!b || b.disabled) return;
      closeOwnPop(); setOwner(tid, parseInt(b.getAttribute('data-oid'), 10));
    });
  }
  document.addEventListener('mousedown', function (e) { if (ownPop && !e.target.closest('.own-pop')) closeOwnPop(); });
  window.addEventListener('scroll', closeOwnPop, true);
  // prevlačenje kartice na tab drugog admina
  $('tourGrid').addEventListener('dragstart', function (e) {
    var c = e.target.closest('.tour-card'); if (!c) return;
    e.dataTransfer.setData('text/tour', c.getAttribute('data-tid')); e.dataTransfer.effectAllowed = 'move';
    document.body.classList.add('tour-dragging');
  });
  $('tourGrid').addEventListener('dragend', function () {
    document.body.classList.remove('tour-dragging');
    Array.prototype.forEach.call(document.querySelectorAll('.own-sec.over'), function (x) { x.classList.remove('over'); });
  });
  $('tourGrid').addEventListener('dragover', function (e) {
    var sec = e.target.closest('.own-sec[data-owner]'); if (!sec || !sec.getAttribute('data-owner')) return;
    if (Array.prototype.indexOf.call(e.dataTransfer.types || [], 'text/tour') < 0) return;
    e.preventDefault();
    Array.prototype.forEach.call(document.querySelectorAll('.own-sec.over'), function (x) { if (x !== sec) x.classList.remove('over'); });
    sec.classList.add('over');
  });
  $('tourGrid').addEventListener('drop', function (e) {
    var sec = e.target.closest('.own-sec[data-owner]'); if (!sec || !sec.getAttribute('data-owner')) return;
    e.preventDefault(); sec.classList.remove('over'); document.body.classList.remove('tour-dragging');
    var tid = parseInt(e.dataTransfer.getData('text/tour'), 10);
    if (tid) setOwner(tid, parseInt(sec.getAttribute('data-owner'), 10));
  });
  function newTour() {
    modal({
      title: 'Nova tura',
      sub: 'Tura dobija „Etaža 1“; ostale etaže i panorame dodajete u njoj.',
      body: field('fName', 'Naziv ture (npr. Stan Zabjelo 74 m²)', 'text', 'maxlength="120"') +
            field('fClient', 'Klijent (opciono)', 'text', 'maxlength="120"') +
            '<label class="field"><span>Napomena (opciono, vide samo admini)</span><textarea class="input area" id="fNote" maxlength="2000" rows="3"></textarea></label>',
      ok: 'Napravi turu',
      submit: function () {
        var n = val('fName').trim();
        if (!n) return 'Upišite naziv ture.';
        return api('POST', '/tours', { name: n, client: val('fClient').trim(), note: val('fNote').trim() }).then(function (d) {
          if (!d.ok) return d.error;
          location.href = P + '/panel/tura/' + d.id;
          return true;
        });
      }
    });
  }
  $('newTourBtn').onclick = newTour;
  $('newTourBtn2').onclick = newTour;

  // ───────── Statistika ─────────
  var ACTIONS = {
    tour_create: 'Nova tura', tour_update: 'Izmjena ture', tour_ui: 'Izgled ture', tour_delete: 'Brisanje ture', tour_owner: 'Predaja ture', tour_download: 'Preuzimanje originala', tiles: 'Pločice',
    floor_create: 'Nova etaža', floor_rename: 'Etaža', floor_scale: 'Razmjera', floor_north: 'Sjever', floor_delete: 'Brisanje etaže',
    plan_upload: 'Tlocrt', plan_delete: 'Tlocrt',
    scene_upload: 'Panorama', scene_import: 'Uvoz panorame', scene_download: 'Preuzimanje originala', tour_share: 'Slika za link', scene_delete: 'Brisanje panorame', scene_move: 'Panorama',
    admin_create: 'Novi admin', admin_rename: 'Admin', admin_password: 'Šifra', admin_delete: 'Brisanje admina',
    my_password: 'Šifra', door_create: 'Strelica / oznaka', door_copy: 'Kopiranje oznaka', door_delete: 'Brisanje strelice / oznake',
    tour_publish: 'Objava', tour_unpublish: 'Povučen link', tour_newcode: 'Novi link'
  };
  var DANGER = { tour_delete: 1, floor_delete: 1, scene_delete: 1, admin_delete: 1, door_delete: 1, tour_unpublish: 1 };
  var COUNTRIES = { ME: 'Crna Gora', RS: 'Srbija', BA: 'BiH', HR: 'Hrvatska', DE: 'Njemačka', AT: 'Austrija', US: 'SAD', GB: 'UK', IT: 'Italija', SI: 'Slovenija', MK: 'S. Makedonija', AL: 'Albanija', XK: 'Kosovo', CH: 'Švajcarska', FR: 'Francuska', NL: 'Holandija', TR: 'Turska', RU: 'Rusija' };
  var statTab = 'posjete';

  function loadStats() {
    api('GET', '/stats/summary').then(function (d) {
      if (!d.ok) return;
      var s = d.summary;
      var tile = function (num, lbl, warn) { return '<div class="stat-tile' + (warn ? ' warn' : '') + '"><b>' + num + '</b><span>' + lbl + '</span></div>'; };
      $('statTiles').innerHTML =
        tile(s.tours, 'tura') + tile(s.scenes, 'panorama') +
        tile(s.logins_30, 'prijava (30 dana)') +
        tile(s.fails_30, 'pogrešnih pokušaja (30 dana)', s.fails_30 > 0) +
        tile(s.disk_mb >= 1024 ? (s.disk_mb / 1024).toFixed(1) + ' GB' : Math.round(s.disk_mb) + ' MB', 'slike na disku');
    });
    showTab(statTab);
  }
  function showTab(tab) {
    statTab = tab;
    document.querySelectorAll('#statTabs button').forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-tab') === tab); });
    document.querySelectorAll('[data-tabpage]').forEach(function (el) { el.hidden = el.getAttribute('data-tabpage') !== tab; });
    if (tab === 'prijave') loadLogins();
    if (tab === 'aktivnost') loadAudit();
    if (tab === 'posjete') loadVisits();
  }

  // ───────── Posjete tura (faza 4) ─────────
  var VS = { days: 30, tour: 'all' };
  function dur(sec) { sec = Math.round(sec || 0); var m = Math.floor(sec / 60), s2 = sec % 60; return m ? m + ' min ' + (s2 < 10 ? '0' : '') + s2 + ' s' : s2 + ' s'; }
  function bars(list, fmt) {
    if (!list || !list.length) return '<div class="act-empty">Još nema podataka.</div>';
    var max = list[0].views || 1;
    return list.map(function (x) {
      return '<div class="vs-bar"><div class="vs-bar-t"><span>' + esc(x.name) + '</span><b>' + (fmt ? fmt(x) : x.views) + '</b></div>' +
        '<div class="vs-bar-b"><i style="width:' + Math.max(3, Math.round(x.views / max * 100)) + '%"></i></div></div>';
    }).join('');
  }
  function loadVisits() {
    var tz = -new Date().getTimezoneOffset();
    api('GET', '/stats/visits?days=' + VS.days + '&tour=' + VS.tour + '&tz=' + tz).then(function (d) {
      if (!d.ok) return;
      var sel = $('vsTour'), keep = VS.tour;
      sel.innerHTML = '<option value="all">Sve ture</option>' + d.tour_list.map(function (t) {
        return '<option value="' + t.id + '">' + esc(t.name) + (t.published ? '' : ' (nije objavljena)') + '</option>';
      }).join('');
      sel.value = keep;
      var s = d.summary;
      var tile = function (num, lbl) { return '<div class="stat-tile"><b>' + num + '</b><span>' + lbl + '</span></div>'; };
      $('vsTiles').innerHTML = tile(s.views, 'pregleda ture') + tile(s.visitors, 'različitih posjetilaca') +
        tile(s.views ? dur(s.avg_duration) : '—', 'prosječno gledanje') + tile(s.views ? s.avg_scenes : '—', 'soba po posjeti') +
        tile(s.views ? Math.round(s.embedded / s.views * 100) + '%' : '—', 'sa sajta klijenta (ugrađena)');
      // grafik
      var days = d.daily, max = Math.max.apply(null, days.map(function (x) { return x.views; }).concat([1]));
      var showEvery = days.length > 60 ? 30 : days.length > 14 ? 7 : 1;
      $('vsChart').innerHTML = '<div class="vs-cols">' + days.map(function (x, i) {
        var dt = x.date.slice(8, 10) + '.' + x.date.slice(5, 7) + '.';
        return '<div class="vs-col" title="' + dt + x.date.slice(0, 4) + ' — ' + x.views + ' pregleda, ' + x.visitors + ' posjetilaca">' +
          '<i class="v" style="height:' + (x.views / max * 100) + '%"></i><i class="u" style="height:' + (x.visitors / max * 100) + '%"></i>' +
          '<span>' + ((days.length - 1 - i) % showEvery === 0 ? dt : '') + '</span></div>';
      }).join('') + '</div><div class="vs-ymax">' + max + '</div>';
      $('vsScenes').innerHTML = bars(d.scenes.map(function (x) {
        return { name: x.name + (VS.tour === 'all' && x.tour ? ' · ' + x.tour : ''), views: x.views, avg: x.avg };
      }), function (x) { return x.views + ' <small>· ' + dur(x.avg) + '</small>'; });
      $('vsRefs').innerHTML = bars(d.refs);
      $('vsDev').innerHTML = bars(d.devices);
      $('vsCountry').innerHTML = bars(d.countries.map(function (x) { return { name: x.name === '??' ? 'nepoznato' : (COUNTRIES[x.name] || x.name), views: x.views }; }));
      $('vsExits').innerHTML = bars(d.exits);
      $('vsToursCard').hidden = VS.tour !== 'all';
      $('vsTours').innerHTML = bars(d.tours);
    });
  }
  $('vsTour').onchange = function () { VS.tour = this.value; loadVisits(); };
  $('vsDays').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-d]'); if (!b) return;
    VS.days = +b.getAttribute('data-d');
    Array.prototype.forEach.call(this.children, function (x) { x.classList.toggle('on', x === b); });
    loadVisits();
  });
  document.querySelectorAll('#statTabs button').forEach(function (b) { b.onclick = function () { showTab(b.getAttribute('data-tab')); }; });
  $('onlyFail').onchange = loadLogins;

  function loadLogins() {
    api('GET', '/stats/logins' + ($('onlyFail').checked ? '?fail=1' : '')).then(function (d) {
      if (!d.ok) return;
      if (!d.logins.length) { $('loginRows').innerHTML = '<tr><td colspan="5" class="dim">Nema zapisa.</td></tr>'; return; }
      $('loginRows').innerHTML = d.logins.map(function (l) {
        var who = l.name ? esc(l.name) + ' <span class="uname">' + esc(l.username) + '</span>' : '<span class="uname">' + esc(l.username || '—') + '</span>';
        var where = (l.country ? esc(COUNTRIES[l.country] || l.country) + ' · ' : '') + '<span class="uname">' + esc(l.ip || '') + '</span>';
        return '<tr>' +
          '<td class="dim nowrap">' + fmtDate(l.ts) + '</td>' +
          '<td data-l="Ko" class="nowrap">' + who + '</td>' +
          '<td data-l="Rezultat">' + (l.ok ? '<span class="pill ok">Uspješno</span>' : '<span class="pill bad">Pogrešna šifra</span>') + '</td>' +
          '<td data-l="Uređaj" class="dim">' + esc(l.device || '—') + '</td>' +
          '<td data-l="Odakle" class="dim">' + where + '</td>' +
        '</tr>';
      }).join('');
    });
  }
  function loadAudit() {
    api('GET', '/stats/audit').then(function (d) {
      if (!d.ok) return;
      if (!d.audit.length) { $('auditRows').innerHTML = '<tr><td colspan="3" class="dim">Još nema zapisa.</td></tr>'; return; }
      $('auditRows').innerHTML = d.audit.map(function (a) {
        return '<tr>' +
          '<td class="dim nowrap">' + fmtDate(a.ts) + '</td>' +
          '<td data-l="Ko" class="nowrap">' + esc(a.admin || '—') + '</td>' +
          '<td data-l="Šta"><span class="pill' + (DANGER[a.action] ? ' bad' : '') + '">' + esc(ACTIONS[a.action] || a.action) + '</span> ' + esc(a.detail || '') + '</td>' +
        '</tr>';
      }).join('');
    });
  }

  // ───────── Moja šifra ─────────
  $('myPwForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var box = $('myPwErr');
    function fail(t) { box.textContent = t; box.hidden = false; }
    box.hidden = true;
    if (!$('pwCur').value) return fail('Upišite trenutnu šifru.');
    if ($('pwNew').value.length < 8) return fail('Nova šifra mora imati najmanje 8 znakova.');
    if ($('pwNew').value !== $('pwNew2').value) return fail('Nove šifre se ne poklapaju.');
    $('myPwBtn').disabled = true;
    api('PUT', '/me/password', { current: $('pwCur').value, 'new': $('pwNew').value }).then(function (d) {
      $('myPwBtn').disabled = false;
      if (!d.ok) return fail(d.error);
      $('myPwForm').reset();
      toast('Šifra promijenjena.');
    });
  });

  // ───────── Panel AKTIVNOST (desno) — kao u Krinikon adminu ─────────
  var ACT = { data: null, chart: 'logins', recent: 'all', timer: null };
  function ago(ts) {
    if (!ts) return '—';
    var s = Math.max(0, Date.now() / 1000 - ts);
    if (s < 60) return 'upravo';
    if (s < 3600) return 'prije ' + Math.floor(s / 60) + ' min';
    if (s < 86400) return 'prije ' + Math.floor(s / 3600) + ' h';
    if (s < 7 * 86400) return 'prije ' + Math.floor(s / 86400) + ' d';
    return fmtDate(ts).split(' ')[0];
  }
  function dev(d) {
    if (!d) return '';
    if (/skripta/.test(d)) return '🤖 ' + d.replace(/^Računar · /, '');
    return (/^(Telefon|Tablet)/.test(d) ? '📱 ' : '💻 ') + d.replace(/^(Telefon|Tablet|Računar) · /, '');
  }
  function cc(c) { return c ? '<span class="act-tag" title="' + esc(COUNTRIES[c] || c) + '">' + esc(c) + '</span>' : ''; }

  function loadActivity() {
    var tz = -new Date().getTimezoneOffset();
    api('GET', '/activity?tz=' + tz).then(function (d) {
      if (!d.ok) { if (!ACT.data) $('actBody').innerHTML = '<div class="act-empty">Aktivnost trenutno nije dostupna.</div>'; return; }
      ACT.data = d; renderActivity();
    });
  }
  function renderActivity() {
    var d = ACT.data; if (!d) return;
    var s = d.stats, h = '';
    $('actUpd').textContent = 'osvježeno ' + fmtDate(d.now).slice(-5);

    // Brojke
    h += '<div class="act-kpis">' +
      '<div class="act-kpi"><b>' + s.logins_today + '</b><span>prijava danas</span></div>' +
      '<div class="act-kpi"><b>' + s.admins_7d + '<small>/' + s.admins_total + '</small></b><span>admina · 7 dana</span></div>' +
      '<div class="act-kpi' + (d.views_enabled ? '' : ' soon') + '"><b>' + (d.views_enabled ? s.views_today : '—') + '</b><span>' +
        (d.views_enabled ? 'posjeta tura danas · ' + s.views_7d + ' za 7 d' : 'posjete tura · od faze 4') + '</span></div>' +
      '<div class="act-kpi' + (s.failed_24h ? ' warn' : '') + '"><b>' + (s.failed_24h ? '⚠ ' : '') + s.failed_24h + '</b><span>neuspješnih · 24 h</span></div>' +
    '</div>';

    // Aktivni sada
    var act = d.active || [], on = act.filter(function (a) { return a.online; }).length;
    h += '<div class="act-sec"><div class="act-sec-t"><span>Aktivni sada</span><span>' + on + ' online · ' + act.length + ' prijavljen' + (act.length === 1 ? '' : 'o') + '</span></div>';
    if (!act.length) h += '<div class="act-empty">Niko nije prijavljen.</div>';
    act.forEach(function (a) {
      var sub = [dev(a.device), a.tour ? '📁 ' + a.tour : ''].filter(Boolean).join(' · ') || 'prijavljen ' + ago(a.login_at);
      h += '<div class="act-row" title="Prijava: ' + esc(fmtDate(a.login_at)) + ' · važi do ' + esc(fmtDate(a.expires_at)) + '">' +
        '<span class="act-dot' + (a.online ? ' on' : '') + '" title="' + (a.online ? 'aktivan u zadnjih 15 min' : 'prijavljen, trenutno neaktivan') + '"></span>' +
        '<div class="act-main"><div class="act-name">' + esc(a.name) + (a.is_me ? ' <span class="act-co">· ti</span>' : '') +
          (a.sessions > 1 ? ' <span class="act-tag">' + a.sessions + ' uređaja</span>' : '') + '</div>' +
        '<div class="act-sub">' + esc(sub) + '</div></div>' +
        '<div class="act-when">' + (a.online ? 'online' : ago(a.last_seen)) + '</div></div>';
    });
    h += '</div>';

    // Grafik 14 dana
    var days = d.daily || [], mode = ACT.chart;
    var tot = function (x) { return mode === 'logins' ? x.ok + x.fail : x.views; };
    var max = Math.max.apply(null, days.map(tot).concat([0]));
    h += '<div class="act-sec"><div class="act-sec-t"><span>' + (mode === 'logins' ? 'Prijave' : 'Posjete tura') + ' · 14 dana</span>' +
      '<span class="act-tabs"><button data-chart="logins" class="' + (mode === 'logins' ? 'on' : '') + '">Prijave</button>' +
      '<button data-chart="views" class="' + (mode === 'views' ? 'on' : '') + '">Posjete</button></span></div>';
    if (!max) {
      h += '<div class="act-empty">' + (mode === 'logins' ? 'Još nema zabilježenih prijava.' :
        (d.views_enabled ? 'Nema posjeta u zadnjih 14 dana.' : 'Posjete tura se broje od faze 4 (javni link).')) + '</div>';
    } else {
      h += '<div class="act-chart" id="actChart"><div class="act-ymax">' + max + '</div><div class="act-cols">';
      days.forEach(function (x, i) {
        var H = 84, seg = '';
        if (mode === 'logins') {
          var hf = x.fail ? Math.max(3, Math.round(x.fail / max * H)) : 0;
          var ho = x.ok ? Math.max(3, Math.round(x.ok / max * H)) : 0;
          if (hf) seg += '<i class="top bad" style="height:' + hf + 'px"></i>';
          if (ho) seg += '<i class="' + (hf ? '' : 'top') + '" style="height:' + ho + 'px"></i>';
        } else if (x.views) {
          seg += '<i class="top" style="height:' + Math.max(3, Math.round(x.views / max * H)) + 'px"></i>';
        }
        h += '<div class="act-col' + (i === days.length - 1 ? ' today' : '') + '" data-i="' + i + '">' + seg + '</div>';
      });
      var dm = function (ds) { return ds.slice(8, 10) + '.' + ds.slice(5, 7) + '.'; };
      h += '</div><div class="act-xl"><span>' + dm(days[0].date) + '</span><span>' + dm(days[7].date) + '</span><span>danas</span></div>' +
        '<div class="act-tip" id="actTip"></div></div>';
      if (mode === 'logins') h += '<div class="act-legend"><span><i></i>Uspješne</span><span><i class="bad"></i>Neuspješne</span></div>';
    }
    h += '</div>';

    // Zadnje prijave
    var rec = d.recent || [], fails = rec.filter(function (r) { return !r.ok; });
    var list = ACT.recent === 'fail' ? fails : rec;
    h += '<div class="act-sec"><div class="act-sec-t"><span>Zadnje prijave</span>' +
      '<span class="act-tabs"><button data-recent="all" class="' + (ACT.recent === 'all' ? 'on' : '') + '">Sve</button>' +
      '<button data-recent="fail" class="' + (ACT.recent === 'fail' ? 'on' : '') + '">Neuspješne' + (fails.length ? ' (' + fails.length + ')' : '') + '</button></span></div>';
    if (!list.length) h += '<div class="act-empty">' + (ACT.recent === 'fail' ? 'Nema neuspješnih prijava.' : 'Još nema zabilježenih prijava.') + '</div>';
    list.slice(0, 15).forEach(function (r) {
      var tag = r.ok ? '' : (r.known_user ? ' <span class="act-tag red">pogrešna šifra</span>' : ' <span class="act-tag red">nepostojeći korisnik</span>');
      h += '<div class="act-row" title="' + esc(fmtDate(r.ts) + (r.ip ? ' · IP ' + r.ip : '')) + '">' +
        '<span class="act-ico ' + (r.ok ? 'ok' : 'fail') + '">' + (r.ok ? '✓' : '✕') + '</span>' +
        '<div class="act-main"><div class="act-name">' + esc(r.name || r.username || '—') + tag + '</div>' +
        '<div class="act-sub">' + esc([dev(r.device), r.ip].filter(Boolean).join(' · ')) + '</div></div>' +
        '<div class="act-when">' + ago(r.ts) + '<br>' + cc(r.country) + '</div></div>';
    });
    h += '</div>';

    // Zadnje promjene
    var au = d.audit || [];
    h += '<div class="act-sec"><div class="act-sec-t"><span>Zadnje promjene</span></div>';
    if (!au.length) h += '<div class="act-empty">Još nema promjena.</div>';
    au.slice(0, 10).forEach(function (a) {
      h += '<div class="act-row" title="' + esc(fmtDate(a.ts)) + '"><div class="act-main">' +
        '<div class="act-name"><span class="act-kind' + (DANGER[a.action] ? ' bad' : '') + '">' + esc(ACTIONS[a.action] || a.action) + '</span></div>' +
        '<div class="act-sub wrap">' + esc(a.detail || '') + '</div><div class="act-sub">' + esc(a.admin || '') + '</div></div>' +
        '<div class="act-when">' + ago(a.ts) + '</div></div>';
    });
    h += '</div>';

    // Najposjećenije ture
    h += '<div class="act-sec"><div class="act-sec-t"><span>Najposjećenije ture · 7 dana</span></div>';
    var top = d.top_tours || [], tmax = top.length ? top[0].views : 0;
    if (!top.length) h += '<div class="act-empty">' + (d.views_enabled ? 'Nema posjeta u zadnjih 7 dana.' : 'Broji se od faze 4, kad ture dobiju javni link.') + '</div>';
    top.forEach(function (t) {
      h += '<div class="act-row"><div class="act-main"><div class="act-name">' + esc(t.name) + '</div>' +
        '<div class="act-bar" style="width:' + Math.max(4, Math.round(t.views / tmax * 100)) + '%"></div></div>' +
        '<div class="act-when">' + t.views + ' pregl.<br>' + t.visitors + ' posj.</div></div>';
    });
    h += '</div>';

    // Po adminu
    var pa = d.per_admin || [];
    h += '<div class="act-sec"><div class="act-sec-t"><span>Zadnja prijava po adminu</span><span>30 d</span></div><table class="act-table">';
    pa.forEach(function (u) {
      h += '<tr><td><div class="act-name">' + esc(u.name) + '</div><div class="act-sub">' + esc(u.username) + '</div></td>' +
        '<td class="num" title="' + esc(u.last_login ? fmtDate(u.last_login) : 'nikad') + '">' + (u.last_login ? ago(u.last_login) : '—') + '</td>' +
        '<td class="num">' + u.logins_30d + '×</td></tr>';
    });
    h += '</table>';
    if (d.tracking_since) h += '<div class="act-note">Prijave se bilježe od ' + fmtDate(d.tracking_since).split(' ')[0] + '.</div>';
    h += '</div>';

    $('actBody').innerHTML = h;

    // Tooltip za grafik (cijela kolona je meta za miš)
    var ch = $('actChart'), tip = $('actTip');
    if (ch && tip) {
      ch.querySelectorAll('.act-col').forEach(function (col) {
        col.addEventListener('mouseenter', function () {
          var x = days[+col.getAttribute('data-i')];
          tip.innerHTML = '<b>' + x.date.slice(8, 10) + '.' + x.date.slice(5, 7) + '.' + x.date.slice(0, 4) + '</b><br>' +
            (mode === 'logins' ? 'Uspješne: ' + x.ok + '<br>Neuspješne: ' + x.fail : 'Posjete: ' + x.views);
          tip.style.display = 'block';
          var left = col.offsetLeft + col.offsetWidth / 2 - tip.offsetWidth / 2;
          tip.style.left = Math.max(0, Math.min(ch.offsetWidth - tip.offsetWidth, left)) + 'px';
          tip.style.top = -(tip.offsetHeight + 4) + 'px';
        });
        col.addEventListener('mouseleave', function () { tip.style.display = 'none'; });
      });
    }
  }
  $('actBody').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    if (b.getAttribute('data-chart')) { ACT.chart = b.getAttribute('data-chart'); renderActivity(); }
    if (b.getAttribute('data-recent')) { ACT.recent = b.getAttribute('data-recent'); renderActivity(); }
  });
  $('actRefresh').onclick = loadActivity;
  function startActivity() {
    loadActivity();
    ACT.timer = setInterval(function () { if (document.visibilityState === 'visible') loadActivity(); }, 60000);
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') loadActivity(); });
  }

  // start
  window.addEventListener('hashchange', function () { show((location.hash || '#ture').slice(1)); });
  show((location.hash || '#ture').slice(1));
  startActivity();
})();
