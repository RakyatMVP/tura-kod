/* Virtuelna tura IGNI — javna stranica „Primjeri ugradnje“ (/t/<kod>/ugradnja)
   Svaki primjer je NAPRAVLJEN OD ISTOG KODA koji klijent kopira, pa izgleda tačno kao na njegovom sajtu.
   Dok se ne klikne ▶ Pokreni, okvir prikazuje samo sliku (srcdoc) — pokrenuta je najviše JEDNA tura odjednom. */
(function () {
  'use strict';
  var B = document.body.dataset;
  var URL_ = B.url, NAME = B.name || 'Virtuelna tura', PANO = B.pano, CARD = B.card;
  var YAW = parseFloat(B.yaw) || 0, PITCH = parseFloat(B.pitch) || 0;
  var ACC = (getComputedStyle(document.body).getPropertyValue('--acc') || '#ff7a2e').trim();
  var $ = function (id) { return document.getElementById(id); };

  function attr(s) { return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  function esc(s) { return attr(s); }

  var TITLE = attr(NAME + ' — 360° tura');
  var COMMON = 'allow="fullscreen; gyroscope; accelerometer" allowfullscreen loading="lazy" title="' + TITLE + '"';
  function ifr(extraAttrs, style) {
    return '<iframe src="' + attr(URL_) + '"' + (extraAttrs ? ' ' + extraAttrs : '') + ' style="' + style + '" ' + COMMON + '></iframe>';
  }
  var R = 'border:0;border-radius:12px';

  // ───────── formati ─────────
  var GROUPS = [
    { id: 'sajt', name: 'Sajt — cijela širina', sub: 'Širina se prilagođava stranici, visina ide po omjeru. Najbolje za većinu sajtova.' },
    { id: 'visina', name: 'Sajt — fiksna visina', sub: 'Cijela širina, a visina je uvijek ista (u pikselima).' },
    { id: 'uspravno', name: 'Uspravno — telefon', sub: 'Za stranice koje se gledaju uglavnom na telefonu.' },
    { id: 'fiksno', name: 'Fiksna veličina', sub: 'Tačno određena širina i visina — bočna kolona, reklamni prostor. Na manjem ekranu se suzi.' },
    { id: 'ekran', name: 'Preko cijelog ekrana', sub: 'Tura zauzima ekran posjetioca — za posebnu stranicu ili sekciju.' },
    { id: 'dugme', name: 'Dugme ili slika', sub: 'Bez okvira na stranici — klik otvara turu u novom prozoru.' }
  ];
  function ratio(id, label, r, note, min) {
    return { g: 'sajt', id: id, name: label, note: note,
      code: ifr('', 'display:block;width:100%;aspect-ratio:' + r + ';min-height:' + (min || 300) + 'px;' + R) };
  }
  function height(h, note) {
    return { g: 'visina', id: 'h' + h, name: 'Visina ' + h + ' px', note: note,
      code: ifr('width="100%" height="' + h + '"', 'display:block;' + R) };
  }
  function portrait(id, label, r, maxw, note) {
    return { g: 'uspravno', id: id, name: label, note: note,
      code: ifr('', 'display:block;width:100%;max-width:' + maxw + 'px;margin:0 auto;aspect-ratio:' + r + ';' + R) };
  }
  function fixed(w, h, label, note) {
    return { g: 'fiksno', id: 'f' + w + 'x' + h, name: w + ' × ' + h + ' px' + (label ? ' — ' + label : ''), note: note, side: w <= 340,
      code: ifr('width="' + w + '" height="' + h + '"', 'display:block;max-width:100%;' + R) };
  }
  var BTN_TXT = '&#9654; Pogledaj 360° turu';
  var F = [
    ratio('r16x9', 'Široko 16:9', '16/9', 'Najčešći izbor — omjer kao YouTube video.'),
    ratio('r21x9', 'Kino 21:9', '21/9', 'Niska i široka traka, efektno ispod naslova stranice. Na telefonu ne ide niže od 300 px.'),
    ratio('r2x1', 'Panorama 2:1', '2/1', 'Između 16:9 i kino formata.'),
    ratio('r3x2', 'Foto 3:2', '3/2', 'Omjer klasične fotografije — malo viša od 16:9.'),
    ratio('r4x3', 'Klasično 4:3', '4/3', 'Viši okvir, više se vidi plafon i pod.'),
    ratio('r1x1', 'Kvadrat 1:1', '1/1', 'Za uže kolone i stranice sa karticama.', 260),

    height(400, 'Niža sekcija — tura kao „baner“ na stranici.'),
    height(500, 'Dobar kompromis za računar i telefon.'),
    height(600, 'Standardni kod (isti kao u prozoru „Objavi“).'),
    height(700, 'Visoka sekcija — tura je glavni sadržaj stranice.'),
    height(800, 'Vrlo visoka — za velike ekrane.'),

    portrait('p9x16', 'Stories 9:16', '9/16', 420, 'Kao Instagram/TikTok — preko cijelog telefona.'),
    portrait('p4x5', 'Uspravno 4:5', '4/5', 520, 'Kao Instagram objava.'),
    portrait('p3x4', 'Uspravno 3:4', '3/4', 560, 'Blaže uspravno.'),
    portrait('p2x3', 'Uspravno 2:3', '2/3', 480, 'Kao uspravna fotografija.'),

    fixed(300, 250, 'pravougaonik', 'Najčešći reklamni format (bočna kolona).'),
    fixed(336, 280, 'veliki pravougaonik', 'Malo veći od 300 × 250.'),
    fixed(300, 600, 'pola stranice', 'Visoka bočna kolona.'),
    fixed(160, 600, 'neboder', 'Uska visoka kolona sa strane.'),
    fixed(640, 480, '', 'Klasična veličina za tekst sa slikom.'),
    fixed(800, 450, '', '16:9, srednja veličina.'),
    fixed(970, 250, 'bilbord', 'Široka traka na vrhu stranice.'),
    fixed(1280, 720, 'HD', 'Velika 16:9 — na užim stranicama se sama suzi.'),

    { g: 'ekran', id: 'full', name: 'Cijeli ekran (100%)', note: 'Tura zauzima cijeli ekran posjetioca.', screen: 1,
      code: ifr('', 'display:block;width:100%;height:100vh;height:100dvh;border:0') },
    { g: 'ekran', id: 'full70', name: 'Sekcija 70% ekrana', note: 'Ispod ture se još vidi početak sljedećeg dijela stranice.', screen: 0.7,
      code: ifr('', 'display:block;width:100%;height:70vh;height:70dvh;min-height:420px;' + R) },

    { g: 'dugme', id: 'btn', name: 'Dugme', note: 'Jedno dugme — klik otvara turu.', link: 1,
      code: '<a href="' + attr(URL_) + '" target="_blank" rel="noopener" style="display:inline-block;padding:14px 26px;border-radius:999px;background:' + ACC +
        ';color:#fff;font:600 16px/1.2 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;text-decoration:none;box-shadow:0 6px 18px rgba(0,0,0,.18)">' + BTN_TXT + '</a>' }
  ];
  if (CARD) F.push({ g: 'dugme', id: 'img', name: 'Slika sa dugmetom', note: 'Slika prostora (640 × 400) — klik otvara turu.', link: 1,
    code: '<a href="' + attr(URL_) + '" target="_blank" rel="noopener" style="position:relative;display:block;max-width:640px;border-radius:14px;overflow:hidden;text-decoration:none">' +
      '<img src="' + attr(CARD) + '" alt="' + TITLE + '" style="display:block;width:100%;height:auto">' +
      '<span style="position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);padding:12px 22px;border-radius:999px;background:rgba(0,0,0,.6);color:#fff;font:600 16px/1.2 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;white-space:nowrap">' + BTN_TXT + '</span></a>' });
  F.push({ g: 'dugme', id: 'txt', name: 'Tekstualni link', note: 'Običan link u tekstu — preuzima izgled vašeg sajta.', link: 1,
    code: '<a href="' + attr(URL_) + '" target="_blank" rel="noopener">Pogledajte 360° virtuelnu turu &rarr;</a>' });

  // ───────── slika u okviru dok tura nije pokrenuta (srcdoc) ─────────
  function poster(i) {
    return '<!doctype html><html><head><meta charset="utf-8"><style>' +
      'html,body{margin:0;height:100%;overflow:hidden;background:#1b1d21;cursor:pointer;font:600 15px/1.2 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#fff}' +
      '#bg{position:absolute;inset:0;background:#1b1d21 url("' + PANO + '") repeat-x;transition:transform .5s}' +
      'body:hover #bg{transform:scale(1.03)}' +
      '#sh{position:absolute;inset:0;background:linear-gradient(180deg,rgba(0,0,0,.05),rgba(0,0,0,.35))}' +
      '#p{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);display:flex;align-items:center;gap:9px;padding:11px 20px 11px 14px;border-radius:999px;' +
        'background:rgba(15,17,20,.62);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);box-shadow:0 6px 20px rgba(0,0,0,.3);white-space:nowrap}' +
      '#p i{display:grid;place-items:center;width:30px;height:30px;border-radius:50%;background:' + ACC + ';font-style:normal;font-size:12px;padding-left:2px;box-sizing:border-box}' +
      '#d{position:absolute;right:8px;bottom:8px;padding:3px 8px;border-radius:6px;background:rgba(0,0,0,.55);font:500 11.5px/1.3 ui-monospace,Menlo,Consolas,monospace;letter-spacing:.2px}' +
      '@media (max-width:220px){#p{padding:9px}#p span{display:none}}' +
      '</style></head><body><div id="bg"></div><div id="sh"></div><div id="p"><i>&#9654;</i><span>Pokreni turu</span></div><div id="d"></div><script>' +
      'var Y=' + YAW + ',P=' + PITCH + ';function f(){var w=innerWidth,h=innerHeight,bw=Math.max(4*w,2.1*h),bh=bw/2,u=.5+Y/360,v=.5-P/180,' +
      'b=document.getElementById("bg");b.style.backgroundSize=bw+"px "+bh+"px";b.style.backgroundPosition=(w/2-u*bw)+"px "+(h/2-v*bh)+"px";' +
      'document.getElementById("d").textContent=w+" × "+h+" px"}' +
      'addEventListener("resize",f);f();document.body.onclick=function(){parent.IgniEx&&parent.IgniEx.play(' + i + ')}' +
      '<\/script></body></html>';
  }

  // ───────── iscrtavanje ─────────
  var list = $('list'), playing = -1, frames = [];
  var DEV = 'desk';
  function screenH() { return DEV === 'phone' ? 700 : Math.round(Math.min(list.clientWidth * 0.5625, 620)); }
  function previewCode(f) {
    if (!f.screen) return f.code;
    // u pregledu „ekran“ je umanjen (inače bi zauzeo cijeli prozor ove stranice)
    var h = Math.round(screenH() * f.screen);
    return f.code.replace(/height:\d+vh;height:\d+dvh/, 'height:' + h + 'px').replace(/min-height:\d+px;/, '');
  }
  function skel(n, cls) { var s = ''; for (var i = 0; i < n; i++) s += '<span class="sk' + (cls ? ' ' + cls : '') + '" style="width:' + [92, 100, 76, 88, 64][i % 5] + '%"></span>'; return s; }

  function render() {
    var html = '', n = 0;
    GROUPS.forEach(function (g) {
      var items = F.filter(function (f) { return f.g === g.id; });
      if (!items.length) return;
      html += '<section class="grp" id="g-' + g.id + '"><h2>' + esc(g.name) + '</h2><p class="gsub">' + esc(g.sub) + '</p>';
      items.forEach(function (f) {
        var i = F.indexOf(f); n++;
        html += '<article class="ex" id="ex-' + f.id + '">' +
          '<div class="ex-hd"><span class="no">' + n + '</span><div><h3>' + esc(f.name) + '</h3><p>' + esc(f.note) + '</p></div>' +
            (f.screen ? '<span class="tag">pregled umanjen</span>' : '') + '</div>' +
          '<div class="stage-wrap"><div class="stage' + (f.side ? ' side' : '') + (f.link ? ' lnk' : '') + '">' +
            (f.side ? '<div class="col">' + skel(9) + '</div>' : '<div class="skt">' + skel(2) + '</div>') +
            '<div class="slot" id="slot-' + i + '"></div>' +
            (f.side ? '' : '<div class="skt">' + skel(3) + '</div>') +
          '</div></div>' +
          '<div class="ex-ft"><textarea class="code mono" readonly rows="3" id="code-' + i + '">' + esc(f.code) + '</textarea>' +
            '<div class="acts"><button type="button" class="btn" data-copy="' + i + '">Kopiraj kod</button>' +
            '<button type="button" class="btn ghost" data-link="1">Kopiraj link</button></div></div>' +
          '</article>';
      });
      html += '</section>';
    });
    list.innerHTML = html;
    $('chips').innerHTML = GROUPS.map(function (g) {
      var c = F.filter(function (f) { return f.g === g.id; }).length;
      return c ? '<a href="#g-' + g.id + '">' + esc(g.name.replace('Sajt — ', '')) + ' <small>' + c + '</small></a>' : '';
    }).join('');
    fill();
  }
  function fill() {
    playing = -1; frames = [];
    F.forEach(function (f, i) {
      var slot = $('slot-' + i);
      slot.innerHTML = previewCode(f);
      var el = slot.firstChild;
      if (el && el.tagName === 'IFRAME') {
        el.dataset.src = el.getAttribute('src') + '?demo=1';
        el.removeAttribute('src');
        el.srcdoc = poster(i);
        frames[i] = el;
      }
    });
  }
  window.IgniEx = {
    play: function (i) {
      if (playing >= 0 && playing !== i && frames[playing]) stop(playing);
      var el = frames[i]; if (!el) return;
      el.removeAttribute('srcdoc'); el.src = el.dataset.src; playing = i;
      el.closest('.ex').classList.add('live');
    }
  };
  function stop(i) {
    var el = frames[i]; if (!el) return;
    el.removeAttribute('src'); el.srcdoc = poster(i);
    el.closest('.ex').classList.remove('live');
  }

  // ───────── kopiranje ─────────
  function toast(t) {
    var el = $('toast'); el.textContent = t; el.hidden = false;
    clearTimeout(toast.t); toast.t = setTimeout(function () { el.hidden = true; }, 1800);
  }
  function copy(txt, btn, msg) {
    var done = function () {
      if (btn) { var o = btn.dataset.o || btn.textContent; btn.dataset.o = o; btn.textContent = 'Kopirano ✓'; btn.classList.add('ok');
        setTimeout(function () { btn.textContent = o; btn.classList.remove('ok'); }, 1600); }
      toast(msg);
    };
    function fallback() {
      var ta = document.createElement('textarea'); ta.value = txt; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); done(); } catch (e) { toast('Označite tekst i kopirajte ručno (Ctrl+C).'); }
      ta.remove();
    }
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(txt).then(done, fallback); else fallback();
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.copy != null) copy(F[+b.dataset.copy].code, b, 'Kod je kopiran — zalijepite ga na svoj sajt.');
    else if (b.dataset.link) copy(URL_, b, 'Link je kopiran.');
    else if (b.dataset.dev) {
      DEV = b.dataset.dev;
      [].forEach.call(document.querySelectorAll('#dev button'), function (x) { x.classList.toggle('on', x === b); });
      document.body.classList.toggle('phone', DEV === 'phone');
      fill();
    }
  });
  $('copyUrl').onclick = function () { copy(URL_, this, 'Link je kopiran.'); };
  document.addEventListener('focusin', function (e) { if (e.target.matches && e.target.matches('textarea.code, #tourUrl')) e.target.select(); });

  render();
  var rT; addEventListener('resize', function () {
    if (!F.some(function (f) { return f.screen; })) return;
    clearTimeout(rT); rT = setTimeout(function () {
      F.forEach(function (f, i) { if (f.screen && i !== playing) { var s = $('slot-' + i); s.innerHTML = previewCode(f); var el = s.firstChild;
        el.dataset.src = el.getAttribute('src') + '?demo=1'; el.removeAttribute('src'); el.srcdoc = poster(i); frames[i] = el; } });
    }, 250);
  });
})();
