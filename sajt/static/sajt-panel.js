/* ═══════════════════════════════════════════════════════════════════════════
   Panel → Sajt (3dtour.me) — 28.10.2026
   Posebna skripta da se panel.js ne dira: sama pali svoju sekciju (#sajt),
   a ostale sekcije i dalje vodi panel.js.
   ═══════════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  var P = document.body.getAttribute('data-prefix');
  var $ = function (id) { return document.getElementById(id); };
  var page = document.querySelector('[data-page="sajt"]'), body = $('sjBody');
  if (!page || !body) return;

  var CSS = [
    '.sj-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,420px),1fr));gap:16px;align-items:start}',
    '.sj-card{padding:20px;display:flex;flex-direction:column;gap:12px;min-width:0}',
    '.sj-card h3{margin:0;font-size:15px}',
    '.sj-row{display:flex;flex-wrap:wrap;gap:8px;align-items:center}',
    '.sj-sw{display:flex;align-items:center;gap:12px;cursor:pointer;font-weight:600}',
    '.sj-sw input{width:20px;height:20px;accent-color:#4fd29a}',
    '.sj-state{font-size:12px;padding:3px 10px;border-radius:999px;background:rgba(255,255,255,.08)}',
    '.sj-state.on{background:rgba(79,210,154,.18);color:#4fd29a}',
    '.sj-logos{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}',
    '.sj-logo{display:flex;flex-direction:column;align-items:center;gap:8px;padding:14px 8px 10px;border-radius:10px;cursor:pointer;',
    '  background:#e9ecea;border:2px solid transparent;color:#1a1e1c;font-size:12px;position:relative}',
    '.sj-logo img{height:30px;max-width:100%}',
    '.sj-logo.on{border-color:#4fd29a}',
    '.sj-logo input{position:absolute;opacity:0;pointer-events:none}',
    '.sj-hero{position:relative;border-radius:10px;overflow:hidden;background:#111916;aspect-ratio:16/8}',
    '.sj-hero img{width:100%;height:100%;object-fit:cover;display:block}',
    '.sj-hero span{position:absolute;left:10px;bottom:10px;font-size:11px;padding:3px 9px;border-radius:999px;background:rgba(0,0,0,.6);color:#fff}',
    '.sj-prog{height:4px;border-radius:2px;background:rgba(255,255,255,.1);overflow:hidden}',
    '.sj-prog i{display:block;height:100%;width:0;background:#4fd29a;transition:width .2s}',
    '.sj-tours{display:flex;flex-direction:column;gap:2px;max-height:320px;overflow:auto}',
    '.sj-tours label{display:flex;align-items:center;gap:10px;padding:7px 4px;border-radius:8px;cursor:pointer}',
    '.sj-tours label:hover{background:rgba(255,255,255,.05)}',
    '.sj-tours small{opacity:.6;margin-left:auto;white-space:nowrap}',
    '.sj-cl{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:8px}',
    '.sj-cli{position:relative;background:#f2f4f3;border-radius:10px;height:84px;display:grid;place-items:center;padding:10px}',
    '.sj-cli img{max-width:100%;max-height:52px;object-fit:contain}',
    '.sj-cli b{position:absolute;left:8px;bottom:4px;font-size:10px;color:#333;font-weight:600;max-width:70%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.sj-cli .sj-x{position:absolute;right:4px;top:4px;width:24px;height:24px;border-radius:6px;border:0;background:rgba(0,0,0,.55);color:#fff;cursor:pointer}',
    '.sj-cli .sj-mv{position:absolute;right:4px;bottom:4px;display:flex;gap:2px}',
    '.sj-cli .sj-mv button{width:20px;height:20px;border-radius:5px;border:0;background:rgba(0,0,0,.35);color:#fff;cursor:pointer;font-size:11px;line-height:1}',
    '.sj-msg{font-size:13px}.sj-msg.err{color:#ff8a8a}.sj-msg.ok{color:#4fd29a}',
    '.sj-trow{display:grid;grid-template-columns:112px minmax(0,1fr) auto;gap:14px;align-items:center;padding:10px 0;border-top:1px solid rgba(255,255,255,.07)}',
    '.sj-trow:first-of-type{border-top:0}',
    '.sj-trow img{width:112px;aspect-ratio:16/10;object-fit:cover;border-radius:6px;background:#111916;display:block}',
    '.sj-trow.off img{opacity:.35;filter:grayscale(1)}.sj-trow.off .sj-tn{opacity:.55}',
    '.sj-tn{min-width:0}.sj-tn b{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.sj-tn small{opacity:.6}',
    '.sj-tact{display:flex;flex-wrap:wrap;gap:6px;align-items:center;justify-content:flex-end}',
    '.sj-tag{font-size:11px;padding:2px 8px;border-radius:999px;background:rgba(255,255,255,.08);white-space:nowrap}',
    '.sj-tag.on{background:rgba(79,210,154,.18);color:#4fd29a}',
    '.sj-imgs{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:14px}',
    '.sj-img{display:flex;flex-direction:column;gap:7px;min-width:0}',
    '.sj-img .ph{position:relative;aspect-ratio:4/3.3;border-radius:8px;overflow:hidden;background:#111916}',
    '.sj-img .ph.wide{aspect-ratio:1200/630}',
    '.sj-img .ph img{width:100%;height:100%;object-fit:cover;display:block}',
    '.sj-img .ph span{position:absolute;left:8px;top:8px;font-size:10px;padding:2px 8px;border-radius:999px;background:rgba(0,0,0,.6);color:#fff}',
    '.sj-img b{font-size:13px}.sj-img .sj-row{gap:6px}',
    '@media (max-width:560px){.sj-trow{grid-template-columns:84px minmax(0,1fr)}.sj-trow img{width:84px}.sj-tact{grid-column:1/-1;justify-content:flex-start}}'
  ].join('\n');
  var st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function api(method, path, data) {
    var opt = { method: method, credentials: 'same-origin', headers: { 'X-Tura': '1' } };
    if (data !== undefined) { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(data); }
    return fetch(P + '/api' + path, opt).then(function (r) {
      if (r.status === 401) { location.href = P + '/login'; return new Promise(function () {}); }
      return r.json().catch(function () { return { ok: false, error: 'Greška servera (' + r.status + ').' }; });
    }, function () { return { ok: false, error: 'Nema veze sa serverom.' }; });
  }
  function upload(path, form, onProg) {
    return new Promise(function (resolve) {
      var x = new XMLHttpRequest();
      x.open('POST', P + '/api' + path); x.withCredentials = true; x.setRequestHeader('X-Tura', '1');
      x.upload.onprogress = function (e) { if (e.lengthComputable && onProg) onProg(e.loaded / e.total); };
      x.onload = function () {
        var d; try { d = JSON.parse(x.responseText); } catch (e) { d = { ok: false, error: x.status === 413 ? 'Fajl je veći od 100 MB.' : 'Greška servera (' + x.status + ').' }; }
        resolve(d);
      };
      x.onerror = function () { resolve({ ok: false, error: 'Nema veze sa serverom.' }); };
      x.send(form);
    });
  }
  function toast(msg, kind) {
    var t = $('toast'); if (!t) return;
    t.textContent = msg; t.className = 'toast show ' + (kind || 'ok');
    clearTimeout(toast._t); toast._t = setTimeout(function () { t.className = 'toast ' + (kind || 'ok'); }, 2600);
  }

  var S = null, busy = false;
  function render() {
    var d = S;
    var imgBtns = function (kind, key, custom, label) {
      return '<div class="sj-row"><label class="btn sm' + (kind === 'cover' ? '' : ' primary') + '">' + (label || 'Promijeni') +
        '<input type="file" class="sjImg" data-kind="' + kind + '" data-key="' + key + '" accept=".jpg,.jpeg,.png,.webp" hidden></label>' +
        (custom ? '<button type="button" class="btn sm ghost sjImgReset" data-kind="' + kind + '" data-key="' + key + '">Vrati početnu</button>' : '') + '</div>';
    };
    body.innerHTML =
      '<div class="sj-grid">' +
      // 1) uključen / isključen
      '<div class="card sj-card"><h3>Sajt na 3dtour.me</h3>' +
        '<label class="sj-sw"><input type="checkbox" id="sjOn"' + (d.on ? ' checked' : '') + '> Sajt je uključen ' +
        '<span class="sj-state' + (d.on ? ' on' : '') + '">' + (d.on ? 'vidi se na 3dtour.me' : 'ugašen — 3dtour.me vraća „nema stranice“') + '</span></label>' +
        '<p class="hint-sm">Ture (3dtour.me/virtuelna_tura/…) rade uvijek, bez obzira na ovaj prekidač. „Pregled“ uvijek prikazuje sajt, i kad je ugašen.</p>' +
        '<div class="sj-row"><a class="btn sm" href="' + esc(d.site_url) + '" target="_blank" rel="noopener">Otvori 3dtour.me ↗</a>' +
        '<a class="btn sm ghost" href="' + esc(d.preview_url) + '" target="_blank" rel="noopener">Pregled ↗</a></div></div>' +
      // 2) logo
      '<div class="card sj-card"><h3>Logo</h3><div class="sj-logos">' +
        ['a', 'b', 'c'].map(function (k) {
          return '<label class="sj-logo' + (d.logo === k ? ' on' : '') + '"><input type="radio" name="sjLogo" value="' + k + '"' + (d.logo === k ? ' checked' : '') + '>' +
            '<img src="' + esc(d.logos[k]) + '" alt="Logo ' + k.toUpperCase() + '">Logo ' + k.toUpperCase() + '</label>';
        }).join('') + '</div></div>' +
      // 3) pozadina
      '<div class="card sj-card"><h3>Pozadina na vrhu</h3>' +
        '<div class="sj-hero"><img src="' + esc(d.hero.poster) + '" alt=""><span>' +
          (d.hero.custom ? (d.hero.kind === 'pano' ? '360° panorama (okreće se)' : 'obična slika (mirna)') : 'početna: Podgorica 360° (dron)') + '</span></div>' +
        '<p class="hint-sm">360° panorama (odnos 2:1, npr. sa Insta360 ili DJI drona) se na sajtu sama polako okreće. Obična slika stoji i lagano se približava. JPG/PNG do 100 MB.</p>' +
        '<div class="sj-prog" id="sjHeroProg" hidden><i></i></div><div class="sj-msg" id="sjHeroMsg"></div>' +
        '<div class="sj-row"><label class="btn sm primary">Ubaci novu pozadinu<input type="file" id="sjHeroFile" accept=".jpg,.jpeg,.png,.webp,.tif,.tiff" hidden></label>' +
        (d.hero.custom ? '<button class="btn sm ghost" id="sjHeroReset" type="button">Vrati početnu (Podgorica)</button>' : '') + '</div></div>' +
      // 4) slike sajta
      '<div class="card sj-card" style="grid-column:1/-1"><h3>Slike sajta</h3>' +
        '<p class="hint-sm">Slike na karticama usluga 01–05 i slika koja se pojavi kad neko pošalje link 3dtour.me (WhatsApp, Viber, Facebook). JPG/PNG/WEBP; kartice usluga najbolje položene (pejzaž), oko 1600 px.</p>' +
        '<div class="sj-imgs">' +
        d.svc.map(function (x) {
          return '<div class="sj-img"><div class="ph"><img src="' + esc(x.url) + '" alt="" loading="lazy"><span>' + (x.custom ? 'vaša slika' : 'početna') + '</span></div>' +
            '<b>' + ('0' + x.n) + ' · ' + esc(x.title) + '</b>' + imgBtns('svc', x.n, x.custom) + '</div>';
        }).join('') +
        '<div class="sj-img"><div class="ph wide"><img src="' + esc(d.share.url) + '" alt="" loading="lazy"><span>' + (d.share.custom ? 'vaša slika' : 'početna = pozadina') + '</span></div>' +
          '<b>Slika za dijeljenje linka</b>' + imgBtns('share', 0, d.share.custom) + '</div>' +
        '</div><div class="sj-msg" id="sjImgMsg"></div></div>' +
      // 5) ture na sajtu
      '<div class="card sj-card" style="grid-column:1/-1"><h3>Ture na sajtu („Naše ture“)</h3>' +
        (d.tours.length ?
          '<p class="hint-sm">Svaka <b>objavljena</b> tura se sama pojavi na sajtu, najnovija prva. Isključi „Na sajtu“ za turu koju ne želiš da pokažeš. ' +
          'Slika na kartici je početna panorama ture, a možeš ubaciti svoju (16:10).</p><div>' +
          d.tours.map(function (t) {
            return '<div class="sj-trow' + (t.hidden ? ' off' : '') + '">' +
              (t.cover ? '<img src="' + esc(t.cover) + '" alt="" loading="lazy">' : '<span></span>') +
              '<div class="sj-tn"><b>' + esc(t.name) + '</b><small>' + (t.client ? esc(t.client) + ' · ' : '') + t.n + ' pan.</small></div>' +
              '<div class="sj-tact">' +
                '<label class="sj-sw" style="font-weight:500"><input type="checkbox" class="sjShow" value="' + t.id + '"' + (t.hidden ? '' : ' checked') + '> Na sajtu</label>' +
                (t.custom ? '<span class="sj-tag on">vaša slika</span>' : '') +
                imgBtns('cover', t.id, t.custom, 'Promijeni sliku') +
              '</div></div>';
          }).join('') + '</div>'
          : '<p class="hint-sm">Nema objavljenih tura — galerija se na sajtu ne prikazuje dok ne objavite bar jednu. Kad turi upališ „Objavljena“, sama se pojavi ovdje i na sajtu.</p>') +
      '</div>' +
      // 6) klijenti
      '<div class="card sj-card" style="grid-column:1/-1"><h3>Naši klijenti</h3>' +
        '<label class="sj-sw"><input type="checkbox" id="sjClOn"' + (d.clients_on ? ' checked' : '') + '> Prikaži blok „Naši klijenti“ na sajtu ' +
        '<span class="sj-state' + (d.clients_on && d.clients.length ? ' on' : '') + '">' +
          (d.clients_on ? (d.clients.length ? 'vidi se' : 'uključen, ali nema logoa') : 'sakriven') + '</span></label>' +
        (d.clients.length ? '<div class="sj-cl">' + d.clients.map(function (c, i) {
          return '<div class="sj-cli"><img src="' + esc(c.url) + '" alt="">' + (c.name ? '<b>' + esc(c.name) + '</b>' : '') +
            '<button class="sj-x" data-del="' + c.i + '" title="Obriši">×</button>' +
            '<div class="sj-mv">' + (i ? '<button data-mv="' + c.i + '" data-d="-1" title="Lijevo">◀</button>' : '') +
            (i < d.clients.length - 1 ? '<button data-mv="' + c.i + '" data-d="1" title="Desno">▶</button>' : '') + '</div></div>';
        }).join('') + '</div>' : '<p class="hint-sm">Još nema logoa. Najbolje PNG sa providnom pozadinom; na sajtu su sivi, a u boji kad se pređe mišem.</p>') +
        '<div class="sj-row"><input class="input" id="sjClName" placeholder="Naziv klijenta (nije obavezno)" style="max-width:260px">' +
        '<label class="btn sm primary">+ Dodaj logo<input type="file" id="sjClFile" accept=".png,.jpg,.jpeg,.webp,.svg" hidden></label></div>' +
        '<div class="sj-msg" id="sjClMsg"></div></div>' +
      '</div>';
    bind();
  }

  function put(data, okMsg) {
    if (busy) return; busy = true;
    api('PUT', '/sajt', data).then(function (d) {
      busy = false;
      if (!d.ok) { toast(d.error || 'Greška.', 'err'); render(); return; }
      S = d; render(); if (okMsg) toast(okMsg);
    });
  }

  function bind() {
    $('sjOn').onchange = function () {
      put({ on: this.checked }, this.checked ? 'Sajt je uključen.' : 'Sajt je isključen.');
    };
    document.querySelectorAll('input[name="sjLogo"]').forEach(function (r) {
      r.onchange = function () { put({ logo: r.value }, 'Logo ' + r.value.toUpperCase() + ' je postavljen.'); };
    });
    body.querySelectorAll('.sjShow').forEach(function (c) {
      c.onchange = function () {
        var ids = []; body.querySelectorAll('.sjShow').forEach(function (x) { if (!x.checked) ids.push(+x.value); });
        put({ hidden: ids }, c.checked ? 'Tura je na sajtu.' : 'Tura je sakrivena sa sajta.');
      };
    });
    body.querySelectorAll('.sjImg').forEach(function (inp) {
      inp.onchange = function () {
        var f = inp.files[0]; if (!f) return;
        var kind = inp.getAttribute('data-kind'), key = inp.getAttribute('data-key');
        var fd = new FormData(); fd.append('file', f);
        var msg = $('sjImgMsg'); msg.className = 'sj-msg'; msg.textContent = 'Šaljem „' + f.name + '“…';
        if (kind === 'cover') toast('Šaljem sliku ture…');
        upload('/sajt/img/' + kind + '/' + key, fd).then(function (d) {
          if (!d.ok) { msg.className = 'sj-msg err'; msg.textContent = d.error || 'Greška.'; toast(d.error || 'Greška.', 'err'); return; }
          S = d; render(); toast('Slika je promijenjena.');
        });
      };
    });
    body.querySelectorAll('.sjImgReset').forEach(function (b) {
      b.onclick = function () {
        api('DELETE', '/sajt/img/' + b.getAttribute('data-kind') + '/' + b.getAttribute('data-key')).then(function (d) {
          if (d.ok) { S = d; render(); toast('Vraćena je početna slika.'); } else toast(d.error || 'Greška.', 'err');
        });
      };
    });
    $('sjClOn').onchange = function () { put({ clients_on: this.checked }, this.checked ? 'Blok „Klijenti“ je uključen.' : 'Blok „Klijenti“ je sakriven.'); };
    $('sjHeroFile').onchange = function () {
      var f = this.files[0]; if (!f) return;
      var fd = new FormData(); fd.append('file', f);
      var pg = $('sjHeroProg'), msg = $('sjHeroMsg');
      pg.hidden = false; msg.className = 'sj-msg'; msg.textContent = 'Šaljem „' + f.name + '“…';
      upload('/sajt/hero', fd, function (k) {
        pg.firstChild.style.width = Math.round(k * 100) + '%';
        if (k >= 1) msg.textContent = 'Obrađujem sliku (pravim verzije za računar i telefon)…';
      }).then(function (d) {
        if (!d.ok) { pg.hidden = true; msg.className = 'sj-msg err'; msg.textContent = d.error || 'Greška.'; return; }
        S = d; render(); toast('Nova pozadina je postavljena.');
      });
    };
    if ($('sjHeroReset')) $('sjHeroReset').onclick = function () {
      api('DELETE', '/sajt/hero').then(function (d) { if (d.ok) { S = d; render(); toast('Vraćena je početna pozadina.'); } else toast(d.error, 'err'); });
    };
    $('sjClFile').onchange = function () {
      var f = this.files[0]; if (!f) return;
      var fd = new FormData(); fd.append('file', f); fd.append('name', $('sjClName').value || '');
      var msg = $('sjClMsg'); msg.className = 'sj-msg'; msg.textContent = 'Šaljem…';
      upload('/sajt/clients', fd).then(function (d) {
        if (!d.ok) { msg.className = 'sj-msg err'; msg.textContent = d.error || 'Greška.'; return; }
        S = d; render(); toast('Logo je dodat.');
      });
    };
    body.querySelectorAll('[data-del]').forEach(function (b) {
      b.onclick = function () {
        if (b.getAttribute('data-sure') !== '1') { b.setAttribute('data-sure', '1'); b.textContent = '✓?'; b.title = 'Klikni ponovo za brisanje';
          setTimeout(function () { b.removeAttribute('data-sure'); b.textContent = '×'; }, 2500); return; }
        api('DELETE', '/sajt/clients/' + b.getAttribute('data-del')).then(function (d) { if (d.ok) { S = d; render(); toast('Logo je obrisan.'); } else toast(d.error, 'err'); });
      };
    });
    body.querySelectorAll('[data-mv]').forEach(function (b) {
      b.onclick = function () {
        api('PUT', '/sajt/clients/' + b.getAttribute('data-mv'), { move: +b.getAttribute('data-d') }).then(function (d) { if (d.ok) { S = d; render(); } });
      };
    });
  }

  function load() {
    body.innerHTML = '<div class="dim">Učitavam…</div>';
    api('GET', '/sajt').then(function (d) {
      if (!d.ok) { body.innerHTML = '<div class="msg err">' + esc(d.error || 'Greška.') + '</div>'; return; }
      S = d; render();
    });
  }

  // ───────── prikaz sekcije (panel.js ne zna za „sajt“, pa to radimo ovdje) ─────────
  function showSajt() {
    document.querySelectorAll('[data-page]').forEach(function (el) { el.hidden = el !== page; });
    document.querySelectorAll('.nav button').forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-sec') === 'sajt'); });
    if (location.hash !== '#sajt') history.replaceState(null, '', '#sajt');
    var scrim = $('scrim'); if (scrim && !scrim.hidden) scrim.click();     // zatvori meni na telefonu
    load();
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('.nav button[data-sec="sajt"]');
    if (!b) return;
    e.preventDefault(); e.stopPropagation();
    showSajt();
  }, true);
  window.addEventListener('hashchange', function (e) { if (String(e.newURL || '').split('#')[1] === 'sajt') setTimeout(showSajt, 0); });
  if (window.__panelHash === '#sajt' || location.hash === '#sajt') setTimeout(showSajt, 0);
})();
