/* ═══════════════════════════════════════════════════════════════════════════
   3D TOUR — prezentacijski sajt: animacije, jezik (ME/EN), panorama u heru.
   Bez biblioteka. 360° pozadina ima svoj mali WebGL prikazivač (miniPano).
   ═══════════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var RM = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var clamp = function (x, a, b) { return Math.max(a, Math.min(b, x)); };
  var store = {
    get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) { /* */ } }
  };

  /* ───────── PREVODI ───────── */
  var T = {
    en: {
      skip: 'Skip to content', nav1: 'HOME', nav2: 'SERVICES', nav3: 'TOURS', nav4: 'CONTACT',
      h1a: 'STEP', h1b: 'INSIDE', h1aria: 'Step inside',
      heroP: '3D TOUR creates 360° virtual tours for hotels, restaurants, real estate and business spaces. The tour runs on your website from our server, and on Google Maps.',
      heroBtn: 'VIEW TOURS', live: '360° · PODGORICA · SHOT BY DRONE',
      m1: '360° VIRTUAL TOUR', m2: 'EMBED ON YOUR WEBSITE', m3: 'GOOGLE STREET VIEW', m4: '360° DRONE CAPTURE', m5: 'FLOOR PLAN & MINI-MAP', m6: 'HOTELS · RESTAURANTS · REAL ESTATE',
      intro: 'WE TURN A <span class="tag">SPACE</span> INTO AN <span class="tag">EXPERIENCE</span> YOU CAN WALK THROUGH FROM A <span class="tag">PHONE</span> OR A <span class="tag">COMPUTER</span>. WE CAPTURE <span class="tag">360° PANORAMAS</span>, LINK THEM INTO A <span class="tag">WALKTHROUGH</span> AND PUT THEM ON <span class="tag">YOUR WEBSITE</span> AND ON <span class="tag">GOOGLE MAPS</span>.',
      s1: 'RESOLUTION OF ONE PANORAMA', s2: 'VIEW IN EVERY DIRECTION', s3: 'EMBED FORMATS FOR YOUR SITE', s4: 'APPS TO INSTALL',
      eyebrow: 'FULL SERVICE', h2: 'FIVE SERVICES.<br>ONE TOUR.', svcLead: 'Five services that work together:',
      svcP1: 'We capture your space as a |360° virtual tour| and link the panoramas into a walkthrough with a floor plan. We |embed the tour on your website| so it runs from our server.',
      svcP2: 'We publish the same tour on |Google Maps| and in |Street View|, and with a |drone| we show the location and surroundings from the air.',
      svcFormula: 'SPACE + 360° PANORAMAS + WALKTHROUGH + YOUR WEBSITE + GOOGLE', meet: 'Get in touch',
      c1h: '360° VIRTUAL TOUR', c1t1: 'INSTA360 X5 · 72 MP', c1t2: 'WALK THROUGH THE SPACE', c1t3: 'FLOOR PLAN & MINI-MAP', c1t4: 'ANIMATED MARKERS',
      c1p: 'We capture every room in full 360°. The panoramas are linked with doors and arrows, so visitors walk through the space as if they were there. Each tour comes with a floor plan by level, a mini-map and a compass.',
      c1b: 'SEE AN EXAMPLE',
      c2h: 'EMBED ON YOUR WEBSITE', c2t1: 'EMBED CODE', c2t2: 'RUNS FROM OUR SERVER', c2t3: '28 FORMATS', c2t4: 'PHONE & DESKTOP',
      c2p: 'You get one line of code to paste into your website. The tour runs from our server, so your site stays fast while we take care of hosting and changes. Choose one of 28 display formats.',
      c2b: 'EMBED FORMATS',
      c3h: 'GOOGLE MAPS & STREET VIEW', c3t1: 'GOOGLE MAPS', c3t2: 'STREET VIEW', c3t3: 'BUSINESS PROFILE', c3t4: 'GPS & HEADING',
      c3p: 'We publish the tour on Google Maps, on your business profile. Every panorama gets an exact position and heading, so customers step into your space straight from Google search.',
      c3b: 'HOW IT LOOKS',
      c4h: '360° DRONE CAPTURE', c4t1: 'AERIAL VIEW', c4t2: 'LOCATION & SURROUNDINGS', c4t3: 'PROPERTIES & PLOTS', c4t4: 'LITTLE PLANET',
      c4p: 'A drone lifts the view above the building and shows the location, surroundings and access. The panorama of Podgorica at the top of this page was shot exactly this way.',
      c4b: 'VIEW THE PANORAMA',
      c5h: 'WHO WE WORK FOR', c5t1: 'HOTELS & APARTMENTS', c5t2: 'RESTAURANTS & CAFÉS', c5t3: 'REAL ESTATE', c5t4: 'SHOPS & SALONS', c5t5: 'OFFICES',
      c5p: 'A tour helps most where customers want to see a space before they arrive: the room before booking, the flat before a viewing, the restaurant before dinner.',
      c5b: 'BOOK A SHOOT',
      clientsH: 'OUR CLIENTS', clPh: 'CLIENT LOGO',
      galH: 'OUR TOURS', galHint: '← DRAG →', g10: '10 PANORAMAS', gEx: 'EXAMPLE',
      gt1: 'Podgorica from above', gt2: 'Little planet', gt3: 'Residential block', gt4: 'Top-down view', gt5: 'City rooftops',
      ctH: 'BOOK A SHOOT', ctSub: 'HOTELS · RESTAURANTS · REAL ESTATE · OFFICES',
      ctP: 'Call or write to us. We agree on a date, capture the space, and within a few days you get a finished tour with a link and an embed code.',
      mailLbl: 'E-MAIL', copy: 'COPY', copied: 'COPIED', call: 'CALL',
      fNav: 'MENU', fCt: 'CONTACT', fWhere: 'WHERE', fCity: 'Podgorica, Montenegro', top: 'BACK TO TOP ↑'
    }
  };
  T.me = {};   // srpski/crnogorski = ono što piše u HTML-u (pokupi se pri pokretanju)
  T.me.h1aria = 'Uđite u prostor'; T.me.copied = 'KOPIRANO';

  function pipes(html) { return html.replace(/\|([^|]+)\|/g, '<span class="pipe">|</span>$1<span class="pipe">|</span>'); }
  var lang = 'me';
  function grabDefaults() {
    $$('[data-t]').forEach(function (el) { var k = el.getAttribute('data-t'); if (!(k in T.me)) T.me[k] = el.getAttribute('data-t') === 'h2' ? el.innerHTML : el.textContent; });
    $$('[data-th]').forEach(function (el) { var k = el.getAttribute('data-th'); if (!(k in T.me)) T.me[k] = el.innerHTML; });
  }
  function setLang(l) {
    lang = T[l] ? l : 'me';
    var D = T[lang];
    $$('[data-t]').forEach(function (el) {
      var k = el.getAttribute('data-t'); if (D[k] == null) return;
      if (k === 'h2') el.innerHTML = D[k]; else el.textContent = D[k];
    });
    $$('[data-th]').forEach(function (el) { var k = el.getAttribute('data-th'); if (D[k] != null) el.innerHTML = pipes(D[k]); });
    $$('[data-me][data-en]').forEach(function (el) { el.textContent = el.getAttribute('data-' + lang); });
    document.documentElement.lang = lang === 'en' ? 'en' : 'sr-Latn-ME';
    var h1 = $('.hero-h'); if (h1) h1.setAttribute('aria-label', D.h1aria || T.me.h1aria);
    $$('.lang button').forEach(function (b) { var on = b.getAttribute('data-lang') === lang; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); });
    store.set('sajt-lang', lang);
    splitScrub(); onScroll();
  }

  /* ───────── LOGO ───────── */
  function setLogo(k) {
    var tpl = document.getElementById('logo-' + k) || document.getElementById('logo-a');
    if (!tpl) return;
    $$('.logo-slot').forEach(function (s) { s.innerHTML = tpl.innerHTML; });
    $$('.pv [data-logo]').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-logo') === k); });
  }

  /* ───────── ZAGLAVLJE + aktivna stavka menija ───────── */
  var hdr = $('#hdr'), hero = $('.hero');
  var secs = ['pocetna', 'usluge', 'ture', 'kontakt'].map(function (id) { return document.getElementById(id); });
  function headerState() {
    var hb = hero ? hero.getBoundingClientRect().bottom : 0;
    hdr.classList.toggle('light', hb <= (hdr.offsetHeight || 64) + 1);
    var mid = window.innerHeight * 0.35, cur = 'pocetna';
    secs.forEach(function (s) { if (s && s.getBoundingClientRect().top <= mid) cur = s.id; });
    $$('.hdr-nav .pill').forEach(function (p) { p.classList.toggle('on', p.getAttribute('data-sec') === cur); });
  }

  /* ───────── MOBILNI MENI ───────── */
  var mbtn = $('#menu-btn'), mnav = $('#mnav');
  function menu(open) {
    mnav.hidden = !open; mbtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    document.body.style.overflow = open ? 'hidden' : '';
    if (open) hdr.classList.remove('light'); else headerState();
  }
  if (mbtn) {
    mbtn.addEventListener('click', function () { menu(mnav.hidden); });
    $$('a', mnav).forEach(function (a) { a.addEventListener('click', function () { menu(false); }); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !mnav.hidden) { menu(false); mbtn.focus(); } });
  }

  /* ───────── mali 360° prikazivač samo za hero (WebGL, bez biblioteka) ───────── */
  function miniPano(el) {
    var cv = document.createElement('canvas'); cv.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block';
    el.appendChild(cv);
    var gl = cv.getContext('webgl', { antialias: false, alpha: false, premultipliedAlpha: false });
    if (!gl) return null;
    var VS = 'attribute vec2 p;varying vec2 v;void main(){v=p;gl_Position=vec4(p,0.,1.);}';
    var FS = 'precision highp float;uniform sampler2D t;uniform vec3 F,R,U;uniform vec2 k;varying vec2 v;' +
      'void main(){vec3 d=normalize(F+v.x*k.x*R+v.y*k.y*U);float lon=atan(d.x,-d.z);float lat=asin(clamp(d.y,-1.,1.));' +
      'gl_FragColor=texture2D(t,vec2(lon*.15915494+.5,.5-lat*.31830989));}';
    function sh(type, src) { var s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; }
    var pr = gl.createProgram(); gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(pr); if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return null;
    gl.useProgram(pr);
    var b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    var ap = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(ap); gl.vertexAttribPointer(ap, 2, gl.FLOAT, false, 0, 0);
    var L = {}; ['t', 'F', 'R', 'U', 'k'].forEach(function (n) { L[n] = gl.getUniformLocation(pr, n); });
    var maxT = gl.getParameter(gl.MAX_TEXTURE_SIZE), tex = null, S = { yaw: 0, pitch: 0, fov: 66 }, W = 1, H = 1;
    function size() {
      var r = el.getBoundingClientRect(), dpr = Math.min(1.5, window.devicePixelRatio || 1);
      W = Math.max(1, r.width); H = Math.max(1, r.height); cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    }
    function draw() {
      if (!tex) return;
      var D = Math.PI / 180, y = S.yaw * D, p = S.pitch * D, c = Math.cos(p);
      var f = [Math.sin(y) * c, Math.sin(p), -Math.cos(y) * c], r = [Math.cos(y), 0, Math.sin(y)];
      var u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
      var t = Math.tan(S.fov * D / 2), kx = W >= H ? t * W / H : t, ky = W >= H ? t : t * H / W;
      gl.viewport(0, 0, cv.width, cv.height);
      gl.uniform3fv(L.F, f); gl.uniform3fv(L.R, r); gl.uniform3fv(L.U, u); gl.uniform2f(L.k, kx, ky);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    function upload(img) {
      var src = img;
      if (img.width > maxT) { var c = document.createElement('canvas'); c.width = maxT; c.height = maxT / 2; c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); src = c; }
      var nt = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, nt);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, src);
      var pot = (src.width & (src.width - 1)) === 0 && (src.height & (src.height - 1)) === 0;
      if (pot) gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, pot ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      if (tex) gl.deleteTexture(tex); tex = nt; draw();
    }
    function load(url) {
      return new Promise(function (ok, bad) { var im = new Image(); im.onload = function () { upload(im); ok(); }; im.onerror = bad; im.src = url; });
    }
    size(); window.addEventListener('resize', function () { size(); draw(); });
    return { load: load, view: function (o) { for (var k in o) S[k] = o[k]; draw(); } };
  }

  /* ───────── HERO: 360° panorama koja se sama okreće ───────── */
  function heroPano() {
    var el = $('#hero-pano'); if (!el) return;
    var v = null; try { v = miniPano(el); } catch (e) { v = null; }
    if (!v) return;                                          // bez WebGL-a ostaje slika (poster)
    var wide = Math.max(screen.width, screen.height) * (window.devicePixelRatio || 1) > 2200 && window.innerWidth > 900;
    var yaw0 = +el.getAttribute('data-yaw') || 0, pitch0 = +el.getAttribute('data-pitch') || 0;
    var fovFor = function () { return window.innerWidth >= window.innerHeight ? 66 : 84; };
    v.view({ yaw: yaw0, pitch: pitch0, fov: fovFor() });
    v.load(el.getAttribute('data-low')).then(function () {
      el.classList.add('on');
      if (wide && el.getAttribute('data-high')) return v.load(el.getAttribute('data-high'));
    }).catch(function () { /* ostaje slika */ });
    var yaw = yaw0, mx = 0, my = 0, ox = 0, oy = 0, last = performance.now(), running = false, raf = 0, visible = true;
    window.addEventListener('pointermove', function (e) {
      if (e.pointerType !== 'mouse') return;
      mx = (e.clientX / window.innerWidth - 0.5) * 2; my = (e.clientY / window.innerHeight - 0.5) * 2;
    }, { passive: true });
    window.addEventListener('resize', function () { v.view({ fov: fovFor() }); });
    function tick(now) {
      raf = 0;
      var dt = Math.min(64, now - last); last = now;
      if (!RM) yaw += dt * 0.0032;                       // ~3,2° u sekundi
      ox += (mx * 5 - ox) * 0.04; oy += (my * 3 - oy) * 0.04;
      v.view({ yaw: yaw + ox, pitch: pitch0 - oy });
      if (running) raf = requestAnimationFrame(tick);
    }
    function setRun(on) {
      on = on && visible && !document.hidden;
      if (on === running) return;
      running = on;
      if (on) { last = performance.now(); raf = requestAnimationFrame(tick); } else if (raf) { cancelAnimationFrame(raf); raf = 0; }
    }
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (es) { visible = es[0].isIntersecting; setRun(true); }).observe(hero);
    }
    document.addEventListener('visibilitychange', function () { setRun(true); });
    setRun(true);
  }

  /* ───────── otkrivanje pri skrolu ───────── */
  function reveal() {
    var els = $$('.rv, .intro-p');
    if (!('IntersectionObserver' in window) || RM) return;
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.remove('rv-wait'); io.unobserve(e.target); } });
    }, { rootMargin: '0px 0px -12% 0px' });
    els.forEach(function (el) {
      if (el.getBoundingClientRect().top > window.innerHeight * 0.9) { el.classList.add('rv-wait'); io.observe(el); }
    });
  }

  /* ───────── brojke koje odbrojavaju ───────── */
  function counters() {
    var box = $('.stats'); if (!box || RM || !('IntersectionObserver' in window)) return;
    if (box.getBoundingClientRect().top < window.innerHeight * 0.8) return;   // već vidljivo — ne diraj
    var cs = $$('.cnt', box);
    var io = new IntersectionObserver(function (es) {
      if (!es[0].isIntersecting) return; io.disconnect();
      var t0 = performance.now();
      (function step(now) {
        var k = clamp((now - t0) / 1700, 0, 1), e = 1 - Math.pow(1 - k, 3);
        cs.forEach(function (c) {
          var to = +c.getAttribute('data-to');
          c.textContent = to === 0 ? Math.round(12 * (1 - e)) : Math.round(to * e);
        });
        if (k < 1) requestAnimationFrame(step);
      })(t0);
    }, { rootMargin: '0px 0px -15% 0px' });
    cs.forEach(function (c) { c.textContent = c.getAttribute('data-to') === '0' ? '12' : '0'; });
    io.observe(box);
  }

  /* ───────── naslov koji se boji slovo po slovo ───────── */
  var scrub = $('#scrub'), chars = [];
  function splitScrub() {
    if (!scrub) return;
    var html = scrub.innerHTML.split(/<br\s*\/?>/i);
    scrub.innerHTML = html.map(function (line) {
      var tmp = document.createElement('div'); tmp.innerHTML = line;
      return tmp.textContent.split('').map(function (c) { return c === ' ' ? ' ' : '<span class="ch">' + c.replace(/[&<>]/g, '') + '</span>'; }).join('');
    }).join('<br>');
    chars = $$('.ch', scrub);
  }
  function scrubUpdate(vh) {
    if (!chars.length) return;
    if (RM) { chars.forEach(function (c) { c.classList.add('on'); }); return; }
    var r = scrub.getBoundingClientRect();
    var p = clamp((vh * 0.88 - r.top) / (vh * 0.45), 0, 1), n = Math.round(p * chars.length);
    chars.forEach(function (c, i) { c.classList.toggle('on', i < n); });
  }

  /* ───────── prstenovi sa tačkama (canvas) ───────── */
  var ring = { cv: $('#rings'), p: 0, visible: true };
  function rings() {
    var cv = ring.cv; if (!cv) return;
    var ctx = cv.getContext('2d'), W = 0, H = 0, dpr = 1, raf = 0, t0 = performance.now();
    var N = 5, seeds = [0.3, 2.4, 4.1, 1.2, 5.3], speeds = [0.00021, -0.00016, 0.00026, -0.00019, 0.00014];
    var ink = getComputedStyle(document.documentElement).getPropertyValue('--ink').trim() || '#1a1e1c';
    var acc = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#4fd29a';
    function size() {
      var r = cv.getBoundingClientRect(); dpr = Math.min(2, window.devicePixelRatio || 1);
      W = r.width; H = r.height; cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    }
    function draw(now) {
      raf = 0;
      var t = RM ? 0 : now - t0, a = ring.p;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
      var cx = W / 2, rx = W * 0.4, gap = H * (0.085 - a * 0.03), ry = W * (0.055 + a * 0.05);
      var cy0 = H / 2 - gap * (N - 1) / 2;
      var dots = [];
      for (var i = 0; i < N; i++) {
        var cy = cy0 + gap * i;
        // zadnja polovina (svjetlija), prednja (tamnija)
        ctx.lineWidth = 1;
        ctx.strokeStyle = ink; ctx.globalAlpha = 0.18;
        ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, Math.PI, Math.PI * 2); ctx.stroke();
        ctx.globalAlpha = 0.5;
        ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI); ctx.stroke();
        // tačke: kruže, pa se pri skrolu poravnaju u vertikalu (napred, sredina)
        for (var j = 0; j < 2; j++) {
          var free = seeds[i] + j * 2.6 + t * speeds[i] * (j ? 1.35 : 1);
          var target = Math.PI / 2;
          var d = ((target - free) % (Math.PI * 2) + Math.PI * 3) % (Math.PI * 2) - Math.PI;
          var ang = free + d * (j ? a * 0.6 : a);
          dots.push({ x: cx + Math.cos(ang) * rx, y: cy + Math.sin(ang) * ry, front: Math.sin(ang) });
        }
      }
      // tanka linija koja spaja poravnate tačke
      if (a > 0.05) {
        ctx.globalAlpha = 0.35 * a; ctx.strokeStyle = ink; ctx.beginPath();
        ctx.moveTo(cx, cy0 + ry); ctx.lineTo(cx, cy0 + gap * (N - 1) + ry); ctx.stroke();
      }
      dots.forEach(function (d) {
        ctx.globalAlpha = d.front > 0 ? 1 : 0.45;
        ctx.fillStyle = acc; ctx.beginPath(); ctx.arc(d.x, d.y, d.front > 0 ? 4.2 : 3, 0, Math.PI * 2); ctx.fill();
      });
      ctx.globalAlpha = 1;
      if (!RM && ring.visible) raf = requestAnimationFrame(draw);
    }
    ring.kick = function () { if (!raf) raf = requestAnimationFrame(draw); };
    size(); ring.kick();
    window.addEventListener('resize', function () { size(); ring.kick(); });
    if ('IntersectionObserver' in window) new IntersectionObserver(function (es) { ring.visible = es[0].isIntersecting; if (ring.visible) ring.kick(); }).observe(cv);
  }
  function ringsUpdate(vh) {
    if (!ring.cv) return;
    var sec = $('.svc-intro').getBoundingClientRect();
    ring.p = clamp((vh * 0.6 - sec.top) / (sec.height * 0.7), 0, 1);
    if (RM && ring.kick) ring.kick();
  }

  /* ───────── kartice: slika iz mutne postaje oštra ───────── */
  var cardImgs = $$('.card');
  function cardsUpdate(vh) {
    cardImgs.forEach(function (c) {
      var img = c.querySelector('.card-img img'); if (!img) return;
      var cs = getComputedStyle(c), k;
      if (cs.position === 'sticky') {
        var top = parseFloat(cs.top) || 0;
        k = clamp(1 - (c.getBoundingClientRect().top - top) / (vh * 0.55), 0, 1);
      } else {                                              // telefon: kartice ne lijepe, gleda se sama slika
        k = clamp((vh * 0.92 - img.getBoundingClientRect().top) / (vh * 0.4), 0, 1);
      }
      if (RM) k = 1;
      img.style.setProperty('--k', k.toFixed(3));
    });
  }

  /* ───────── galerija: sama klizi, vuče se mišem/prstom ───────── */
  function gallery() {
    var vp = $('#gal-vp'), tr = $('#gal-tr'); if (!vp || !tr) return;
    var orig = $$('.gc', tr);
    if (!orig.length || vp.closest('.few')) return;           // malo tura: stoje mirno, bez klizanja
    function addSet(hidden) {
      orig.forEach(function (c) {
        var cl = c.cloneNode(true);
        if (hidden) { cl.setAttribute('aria-hidden', 'true'); cl.tabIndex = -1; }
        tr.appendChild(cl);
      });
    }
    // dovoljno kartica da popune ekran, pa još jednom isto (za beskrajno klizanje)
    var setW = Math.max(1, orig[orig.length - 1].offsetLeft + orig[orig.length - 1].offsetWidth - orig[0].offsetLeft);
    var reps = Math.max(1, Math.ceil((vp.clientWidth * 1.2) / setW));
    for (var r = 1; r < reps; r++) addSet(true);
    var nBlock = orig.length * reps;
    addSet(true); for (var r2 = 1; r2 < reps; r2++) addSet(true);
    var x = 0, half = 0, hover = false, drag = null, moved = false, last = performance.now(), vis = true;
    function measure() { var all = $$('.gc', tr); half = all[nBlock] ? all[nBlock].offsetLeft - all[0].offsetLeft : tr.scrollWidth / 2; }
    function wrapX() { if (half > 0) { while (x <= -half) x += half; while (x > 0) x -= half; } }
    function apply() { tr.style.transform = 'translate3d(' + x.toFixed(1) + 'px,0,0)'; }
    function tick(now) {
      var dt = Math.min(64, now - last); last = now;
      if (!RM && !hover && !drag && vis) { x -= dt * 0.035; wrapX(); apply(); }
      requestAnimationFrame(tick);
    }
    vp.addEventListener('pointerenter', function (e) { if (e.pointerType === 'mouse') hover = true; });
    vp.addEventListener('pointerleave', function () { hover = false; });
    vp.addEventListener('pointerdown', function (e) {
      if (e.button !== 0) return;
      drag = { sx: e.clientX, x0: x, id: e.pointerId }; moved = false;
    });
    window.addEventListener('pointermove', function (e) {
      if (!drag || e.pointerId !== drag.id) return;
      var dx = e.clientX - drag.sx;
      if (!moved && Math.abs(dx) > 6) { moved = true; vp.classList.add('drag'); try { vp.setPointerCapture(e.pointerId); } catch (er) { /* */ } }
      if (moved) { x = drag.x0 + dx; wrapX(); apply(); }
    });
    function end() { if (drag) { drag = null; vp.classList.remove('drag'); } }
    window.addEventListener('pointerup', end); window.addEventListener('pointercancel', end);
    vp.addEventListener('click', function (e) { if (moved) { e.preventDefault(); e.stopPropagation(); moved = false; } }, true);
    vp.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); x += e.key === 'ArrowLeft' ? 320 : -320; wrapX(); tr.style.transition = 'transform .5s cubic-bezier(.2,.7,.1,1)'; apply(); setTimeout(function () { tr.style.transition = ''; }, 520); }
    });
    vp.addEventListener('focusin', function () { hover = true; }); vp.addEventListener('focusout', function () { hover = false; });
    if ('IntersectionObserver' in window) new IntersectionObserver(function (es) { vis = es[0].isIntersecting; }).observe(vp);
    $$('img', tr).forEach(function (im) { im.addEventListener('load', measure); });
    window.addEventListener('resize', measure);
    measure(); apply(); requestAnimationFrame(tick);
  }

  /* ───────── kopiraj ───────── */
  function copyBtns() {
    $$('.copy').forEach(function (b) {
      b.addEventListener('click', function () {
        var txt = b.getAttribute('data-copy'), done = function () {
          b.classList.add('ok'); b.textContent = T[lang].copied || T.me.copied;
          setTimeout(function () { b.classList.remove('ok'); b.textContent = T[lang].copy || T.me.copy; }, 1600);
        };
        var fallback = function () {
          var holder = b.parentNode.querySelector('.ct-val, .p-tel') || b.closest('.person') && b.closest('.person').querySelector('.p-tel');
          if (holder) { var rg = document.createRange(); rg.selectNodeContents(holder); var s = window.getSelection(); s.removeAllRanges(); s.addRange(rg); }
        };
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(done, fallback);
          else fallback();
        } catch (e) { fallback(); }
      });
    });
  }

  /* ───────── skrol petlja ───────── */
  var ticking = false;
  function onScroll() {
    if (ticking) return; ticking = true;
    requestAnimationFrame(function () {
      ticking = false;
      var vh = window.innerHeight;
      headerState(); scrubUpdate(vh); ringsUpdate(vh); cardsUpdate(vh);
    });
  }

  /* ───────── traka za pregled (samo u pregledu) ───────── */
  function previewBar() {
    var pv = $('#pv'); if (!pv) return;
    $$('[data-logo]', pv).forEach(function (b) { b.addEventListener('click', function () { setLogo(b.getAttribute('data-logo')); store.set('sajt-logo', b.getAttribute('data-logo')); }); });
    var kl = $('#pv-kl'), sec = $('#klijenti');
    kl.addEventListener('click', function () {
      var on = sec.hidden; sec.hidden = !on; kl.setAttribute('aria-pressed', on ? 'true' : 'false');
      if (on) sec.scrollIntoView({ behavior: RM ? 'auto' : 'smooth', block: 'start' });
    });
  }

  /* ───────── start ───────── */
  grabDefaults();
  setLogo(window.SAJT_LOGO || store.get('sajt-logo') || 'a');
  $$('.lang button').forEach(function (b) { b.addEventListener('click', function () { setLang(b.getAttribute('data-lang')); }); });
  var want = (location.hash === '#en' ? 'en' : location.hash === '#me' ? 'me' : null) || store.get('sajt-lang') || 'me';
  splitScrub();
  if (want !== 'me') setLang(want);
  else $$('[data-th]').forEach(function (el) { el.innerHTML = pipes(el.innerHTML); });
  heroPano(); reveal(); counters(); rings(); gallery(); copyBtns(); previewBar();
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll);
  onScroll();
})();
