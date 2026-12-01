/* Virtuelna tura IGNI — dugmad za klijenta (kontakt, mreže, dijeljenje) — 24.10.2026
   Zajedničko za javnu turu (javna.js) i pregled u panelu (tura-edit.js).
   Setovi: white, brand, glass, frost, accent, square, pill, dock, bare · veličine s/m/l · providnost · animacije. */
(function (g) {
  'use strict';
  var BTN = {
    email: { t: 'E-mail', c: '#2563eb', d: '<path d="M3.5 6.5h17v11h-17z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/><path d="M4 7.2l8 6 8-6" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>' },
    whatsapp: { t: 'WhatsApp', c: '#16a34a', d: '<path d="M12 3.3a8.7 8.7 0 0 0-7.5 13.1l-1.2 4.3 4.4-1.1A8.7 8.7 0 1 0 12 3.3z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M9.2 8.4c.3-.6.8-.6 1.1 0l.6 1.3c.1.3 0 .6-.2.8l-.5.5c.6 1.2 1.6 2.2 2.8 2.8l.5-.5c.2-.2.5-.3.8-.2l1.3.6c.6.3.6.8 0 1.1-.6.4-1.3.6-2 .4-2.4-.7-4.3-2.6-5-5-.2-.7 0-1.4.6-1.8z" fill="currentColor"/>' },
    phone: { t: 'Pozovi', c: '#0f766e', d: '<path d="M6.6 3.5h2.8l1.4 4.2-2 1.4a11 11 0 0 0 6.1 6.1l1.4-2 4.2 1.4v2.8a2 2 0 0 1-2.1 2.1A15 15 0 0 1 4.5 5.6a2 2 0 0 1 2.1-2.1z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>' },
    facebook: { t: 'Facebook', c: '#1d4ed8', d: '<path d="M14.4 21v-7.6h2.6l.4-3h-3V8.6c0-.9.3-1.5 1.6-1.5h1.6V4.4a21 21 0 0 0-2.3-.1c-2.3 0-3.9 1.4-3.9 4v2.2H8.8v3h2.6V21z" fill="currentColor"/>' },
    instagram: { t: 'Instagram', c: '#db2777', d: '<rect x="3.6" y="3.6" width="16.8" height="16.8" rx="4.6" fill="none" stroke="currentColor" stroke-width="1.9"/><circle cx="12" cy="12" r="3.8" fill="none" stroke="currentColor" stroke-width="1.9"/><circle cx="17.2" cy="6.8" r="1.1" fill="currentColor"/>' },
    youtube: { t: 'YouTube', c: '#dc2626', d: '<path d="M3 8.2c.1-1.8 1.4-3 3.2-3.1 3.9-.3 7.7-.3 11.6 0 1.8.1 3.1 1.3 3.2 3.1.2 2.5.2 5.1 0 7.6-.1 1.8-1.4 3-3.2 3.1-3.9.3-7.7.3-11.6 0-1.8-.1-3.1-1.3-3.2-3.1-.2-2.5-.2-5.1 0-7.6z" fill="currentColor"/><path d="M10 9v6l5.2-3z" fill="#fff"/>' },
    web: { t: 'Web sajt', c: '#334155', d: '<circle cx="12" cy="12" r="8.6" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M3.6 12h16.8M12 3.4c2.4 2.4 3.6 5.3 3.6 8.6s-1.2 6.2-3.6 8.6c-2.4-2.4-3.6-5.3-3.6-8.6S9.6 5.8 12 3.4" fill="none" stroke="currentColor" stroke-width="1.8"/>' },
    booking: { t: 'Rezervacija', c: '#7c3aed', d: '<path d="M3 19V6.5M3 15h18M21 19v-6a2 2 0 0 0-2-2h-8.4v4" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/><circle cx="7" cy="11.3" r="1.7" fill="currentColor"/>' },
    location: { t: 'Lokacija', c: '#ea580c', d: '<path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/><circle cx="12" cy="10" r="2.4" fill="currentColor"/>' },
    share: { t: 'Podijeli', c: '#0284c7', d: '<circle cx="17.5" cy="6" r="2.4" fill="currentColor"/><circle cx="6.5" cy="12" r="2.4" fill="currentColor"/><circle cx="17.5" cy="18" r="2.4" fill="currentColor"/><path d="M8.6 10.9l6.8-3.7M8.6 13.1l6.8 3.7" stroke="currentColor" stroke-width="1.8"/>' },
    fullscreen: { t: 'Cijeli ekran', c: '#334155', d: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>' }
  };
  var STYLES = [
    ['white', 'Bijeli krug'], ['brand', 'Boje mreža'], ['glass', 'Tamno staklo'], ['frost', 'Mliječno staklo'],
    ['accent', 'Prsten u boji naglaska'], ['square', 'App ikone'], ['pill', 'Pilule sa natpisom'], ['dock', 'Dok (uvećanje)'], ['bare', 'Samo ikone']
  ];
  var CSS = [
    '.jbar{pointer-events:none}',
    '.jbar-in{display:flex;align-items:flex-end;gap:10px;pointer-events:auto}',
    '.jbar.sz-s{--s:38px}.jbar.sz-m{--s:46px}.jbar.sz-l{--s:56px}',
    '.jb{position:relative;flex:none;width:var(--s);height:var(--s);border:0;padding:0;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:8px;',
    '  font:600 13px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;transition:transform .18s,box-shadow .18s,background .18s,color .18s,filter .18s}',
    '.jb-ic{display:grid;place-items:center;flex:none}',
    '.jb svg{width:calc(var(--s) * .47);height:calc(var(--s) * .47);display:block}',
    '.jb-t{display:none;white-space:nowrap}',
    '.jb-l{position:absolute;bottom:calc(100% + 10px);left:50%;transform:translate(-50%,4px);background:rgba(14,16,20,.92);color:#fff;font:600 12px system-ui,sans-serif;',
    '  padding:5px 10px;border-radius:7px;white-space:nowrap;opacity:0;pointer-events:none;transition:opacity .15s,transform .15s;box-shadow:0 4px 14px rgba(0,0,0,.3)}',
    '@media (hover:hover){.jb:hover .jb-l{opacity:1;transform:translate(-50%,0)}}',
    /* 1 bijeli krug */
    '.st-white .jb{border-radius:50%;background:rgba(255,255,255,var(--op));color:var(--bc);box-shadow:0 6px 16px rgba(0,0,0,.28)}',
    '.st-white .jb:hover{background:var(--bc);color:#fff;transform:translateY(-4px)}',
    /* 2 boje mreža */
    '.st-brand .jb{border-radius:50%;background:color-mix(in srgb,var(--bc) calc(var(--op) * 100%),transparent);color:#fff;box-shadow:0 6px 18px color-mix(in srgb,var(--bc) 45%,transparent)}',
    '.st-brand .jb:hover{filter:brightness(1.12);transform:translateY(-4px) scale(1.06)}',
    /* 3 tamno staklo */
    '.st-glass .jb{border-radius:50%;background:rgba(12,14,18,calc(var(--op) * .72));color:#fff;border:1px solid rgba(255,255,255,.18);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);box-shadow:0 6px 18px rgba(0,0,0,.3)}',
    '.st-glass .jb:hover{background:var(--bc);border-color:transparent;transform:translateY(-4px)}',
    /* 4 mliječno staklo */
    '.st-frost .jb{border-radius:50%;background:rgba(255,255,255,calc(var(--op) * .38));color:#fff;border:1px solid rgba(255,255,255,.55);backdrop-filter:blur(14px) saturate(1.5);-webkit-backdrop-filter:blur(14px) saturate(1.5);',
    '  box-shadow:0 6px 18px rgba(0,0,0,.18);filter:drop-shadow(0 1px 1px rgba(0,0,0,.25))}',
    '.st-frost .jb:hover{background:rgba(255,255,255,.95);color:var(--bc);transform:translateY(-4px)}',
    /* 5 prsten u boji naglaska (npr. zlatna kao grb) */
    '.st-accent .jb{border-radius:50%;background:rgba(255,255,255,calc(var(--op) * .94));color:var(--acc);border:2px solid var(--acc);box-shadow:0 6px 16px rgba(0,0,0,.22)}',
    '.st-accent .jb:hover{background:var(--acc);color:#fff;transform:translateY(-4px)}',
    /* 6 app ikone */
    '.st-square .jb{border-radius:27%;color:#fff;background:linear-gradient(150deg,color-mix(in srgb,color-mix(in srgb,var(--bc) 62%,#fff) calc(var(--op) * 100%),transparent),color-mix(in srgb,var(--bc) calc(var(--op) * 100%),transparent));',
    '  box-shadow:inset 0 1px 0 rgba(255,255,255,.4),0 7px 16px rgba(0,0,0,.3)}',
    '.st-square .jb:hover{transform:translateY(-5px) scale(1.06)}',
    /* 7 pilule sa natpisom */
    '.st-pill .jb{width:auto;padding:0 16px 0 calc(var(--s) * .14);border-radius:999px;background:rgba(12,14,18,calc(var(--op) * .78));color:#fff;border:1px solid rgba(255,255,255,.14);',
    '  backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);box-shadow:0 6px 18px rgba(0,0,0,.3);font-size:calc(var(--s) * .29)}',
    '.st-pill .jb-ic{width:calc(var(--s) * .72);height:calc(var(--s) * .72);border-radius:50%;background:var(--bc)}',
    '.st-pill .jb svg{width:calc(var(--s) * .4);height:calc(var(--s) * .4)}',
    '.st-pill .jb-t{display:inline}.st-pill .jb-l{display:none}',
    '.st-pill .jb:hover{background:rgba(12,14,18,.95);transform:translateY(-3px)}',
    /* 8 dok (kao na Mac-u): zajednička traka, ikone se uvećaju kad se priđe mišem */
    '.st-dock .jbar-in{padding:9px 11px;border-radius:22px;background:rgba(255,255,255,calc(var(--op) * .3));border:1px solid rgba(255,255,255,.4);',
    '  backdrop-filter:blur(18px) saturate(1.6);-webkit-backdrop-filter:blur(18px) saturate(1.6);box-shadow:0 10px 30px rgba(0,0,0,.28)}',
    '.st-dock .jb{border-radius:26%;color:#fff;background:linear-gradient(150deg,color-mix(in srgb,var(--bc) 60%,#fff),var(--bc));box-shadow:inset 0 1px 0 rgba(255,255,255,.4),0 4px 10px rgba(0,0,0,.25);',
    '  transform:scale(var(--mag,1));transform-origin:50% 100%;margin:0 calc((var(--mag,1) - 1) * var(--s) * .5);transition:transform .12s,margin .12s}',
    /* 9 samo ikone */
    '.st-bare .jb{background:transparent;color:rgba(255,255,255,var(--op));filter:drop-shadow(0 2px 4px rgba(0,0,0,.65))}',
    '.st-bare .jb svg{width:calc(var(--s) * .6);height:calc(var(--s) * .6)}',
    '.st-bare .jb:hover{color:#fff;transform:translateY(-4px) scale(1.15);filter:drop-shadow(0 0 8px var(--bc)) drop-shadow(0 2px 4px rgba(0,0,0,.6))}',
    /* animacije */
    '.an-hop .jb{animation:jbHop 4.2s ease-in-out infinite;animation-delay:calc(var(--i) * .14s)}',
    '@keyframes jbHop{0%,14%,100%{translate:0 0;scale:1 1}3%{scale:1.08 .92}7%{translate:0 -11px;scale:.96 1.05}11%{translate:0 0;scale:1.06 .94}}',
    '.an-float .jb{animation:jbFloat 3.2s ease-in-out infinite;animation-delay:calc(var(--i) * -.4s)}',
    '@keyframes jbFloat{0%,100%{translate:0 0}50%{translate:0 -6px}}',
    '.an-pulse .jb{animation:jbPulse 3s ease-in-out infinite;animation-delay:calc(var(--i) * .2s)}',
    '@keyframes jbPulse{0%,70%,100%{box-shadow:0 6px 16px rgba(0,0,0,.28),0 0 0 0 color-mix(in srgb,var(--bc) 55%,transparent)}35%{box-shadow:0 6px 16px rgba(0,0,0,.28),0 0 0 9px color-mix(in srgb,var(--bc) 0%,transparent)}}',
    '.an-wiggle .jb{animation:jbWig 5s ease-in-out infinite;animation-delay:calc(var(--i) * .25s)}',
    '@keyframes jbWig{0%,12%,100%{rotate:0deg}3%{rotate:-12deg}6%{rotate:10deg}9%{rotate:-5deg}}',
    '.jb:hover{animation-play-state:paused}'
  ].join('\n');
  function inject() {
    if (document.getElementById('jbar-css')) return;
    var s = document.createElement('style'); s.id = 'jbar-css'; s.textContent = CSS; document.head.appendChild(s);
  }
  function esc(t) { return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  /* render(el, [{type,...}], {style, size, opacity, anim, accent}) */
  function render(el, btns, o) {
    inject(); o = o || {};
    var st = o.style || 'white';
    var keep = (el.className || '').split(/\s+/).filter(function (c) { return c && !/^(st-|sz-|an-)/.test(c) && c !== 'jbar'; });
    el.className = keep.concat(['jbar', 'st-' + st, 'sz-' + (o.size || 'm'), 'an-' + (o.anim || 'hop')]).join(' ');
    el.style.setProperty('--op', o.opacity != null ? o.opacity : 1);
    el.style.setProperty('--acc', o.accent || '#a57c2c');
    el.innerHTML = '<div class="jbar-in">' + btns.map(function (b, i) {
      var B = BTN[b.type]; if (!B) return '';
      return '<button type="button" class="jb" data-b="' + b.type + '" aria-label="' + B.t + '" style="--i:' + i + ';--bc:' + B.c + '">' +
        '<span class="jb-ic"><svg viewBox="0 0 24 24">' + B.d + '</svg></span><span class="jb-t">' + esc(B.t) + '</span><span class="jb-l">' + esc(B.t) + '</span></button>';
    }).join('') + '</div>';
    if (st === 'dock') dock(el.firstChild);
  }
  function dock(inner) {
    var items = inner.querySelectorAll('.jb');
    inner.addEventListener('mousemove', function (e) {
      Array.prototype.forEach.call(items, function (b) {
        var r = b.getBoundingClientRect(), d = Math.abs(e.clientX - (r.left + r.width / 2));
        b.style.setProperty('--mag', (1 + 0.55 * Math.max(0, 1 - d / 110)).toFixed(3));
      });
    });
    inner.addEventListener('mouseleave', function () { Array.prototype.forEach.call(items, function (b) { b.style.setProperty('--mag', 1); }); });
  }
  g.IgniBar = { BTN: BTN, STYLES: STYLES, render: render, inject: inject };
})(window);
