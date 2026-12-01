# -*- coding: utf-8 -*-
"""
3D TOUR — prezentacijski sajt na https://3dtour.me/  (28.10.2026)

Sajt ima SVOJ folder:  /mnt/storage/tura-data/sajt/
    sajt.py              ← ovaj fajl
    templates/sajt.html  ← stranica
    static/              ← css, js, logoi, slike (i sajt-panel.js za Panel → Sajt)
    media/               ← slike ubačene kroz panel (pozadine, logoi klijenata) — deploy ih NIKAD ne dira
Radi u istom servisu „tura“ (port 8091): tura.py ga učita iz ovog foldera; ako ovdje nešto ne valja,
ture rade normalno, samo 3dtour.me/ ne radi.

Stranice:
    /                                   sajt (ako je uključen u Panel → Sajt)
    /assets/<fajl>, /assets/m/<fajl>    fajlovi sajta i slike iz panela
    /virtuelna_tura/sajt-pregled        isti sajt i kad je isključen (samo za prijavljene admine)
    /virtuelna_tura/sajt-assets/…       isti fajlovi za panel i pregled (rade i bez Cloudflare rute za 3dtour.me/)
API (samo admini):
    GET/PUT  /virtuelna_tura/api/sajt                 podešavanja
    POST/DELETE /virtuelna_tura/api/sajt/hero         pozadina na vrhu (360° panorama ili obična slika)
    POST /virtuelna_tura/api/sajt/clients             novi logo klijenta;  DELETE …/clients/<i>
    POST/DELETE /virtuelna_tura/api/sajt/img/<svc|cover|share>/<broj>   slike kartica usluga (1–5),
                                                      slika ture u galeriji (id ture), slika za dijeljenje (0)
Podešavanja se čuvaju u tabeli kv pod ključem 'sajt' (JSON) — nema novih tabela ni kolona.
"""
import os
import re
import json
import time

from flask import request, jsonify, abort, send_from_directory, make_response
from jinja2 import Environment, FileSystemLoader, select_autoescape
from PIL import Image, ImageOps

SAJT_DEFAULT = {
    'on': True,            # sajt na 3dtour.me/ uključen
    'logo': 'a',           # a | b | c
    'clients_on': False,   # blok „Naši klijenti“
    'clients': [],         # [{name, file}]
    'hero': None,          # None = početna panorama Podgorice; {kind: pano|img, low, high, poster}
    'hidden': [],          # ture koje se NE prikazuju (sve ostale objavljene idu same, najnovija prva)
    'covers': {},          # {tura_id: fajl} — vlastita slika ture u galeriji (inače slika početne panorame)
    'svc': {},             # {'1'..'5': fajl} — slike kartica usluga (inače početne iz static/)
    'share': None,         # slika za dijeljenje linka (WhatsApp/Facebook); None = pozadina
}
SVC_TITLES = ('Virtuelna tura 360°', 'Ugradnja na vaš sajt', 'Google mapa i Street View', 'Snimanje dronom 360°', 'Za koga radimo')
IMG_EXT = {'jpg', 'jpeg', 'png', 'webp'}
LOGOS = ('a', 'b', 'c')
HERO_EXT = {'jpg', 'jpeg', 'png', 'webp', 'tif', 'tiff'}
CLIENT_EXT = {'png', 'jpg', 'jpeg', 'webp', 'svg'}
NAME_RE = re.compile(r'^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$')
HERE = os.path.dirname(os.path.abspath(__file__))
TPL_DIR = os.path.join(HERE, 'templates')
STATIC = os.path.join(HERE, 'static')
MEDIA = os.path.join(HERE, 'media')
FILE_RE = re.compile(r'^(hero_\d+_(4k|8k|poster|img)\.jpg|klijent_\d+\.(png|svg)|svc_[1-5]_\d+\.jpg|cover_\d+_\d+\.jpg|share_\d+\.jpg)$')
CLIENTS_MAX = 40


def _plural_me(n):
    d, dd = n % 10, n % 100
    if d == 1 and dd != 11:
        return 'PANORAMA'
    return 'PANORAME' if 2 <= d <= 4 and not 12 <= dd <= 14 else 'PANORAMA'


def register(app, T):
    PREFIX = T['PREFIX']
    SITE_ASSETS = '/assets'                       # na 3dtour.me
    PANEL_ASSETS = PREFIX + '/sajt-assets'        # za panel i pregled (pod /virtuelna_tura)
    os.makedirs(MEDIA, exist_ok=True)
    # stari raspored (paket 28-10a): slike iz panela su stajale direktno u sajt/ → prebaci u sajt/media/
    for f in os.listdir(HERE):
        if FILE_RE.match(f) and os.path.isfile(os.path.join(HERE, f)):
            try:
                os.replace(os.path.join(HERE, f), os.path.join(MEDIA, f))
            except OSError:
                pass
    jenv = Environment(loader=FileSystemLoader(TPL_DIR), autoescape=select_autoescape(['html']))
    db, kv_get, kv_set = T['db'], T['kv_get'], T['kv_set']
    err, json_body, audit = T['err'], T['json_body'], T['audit']
    login_api, login_page = T['api_login_required'], T['page_login_required']
    UserError, save_upload, now = T['UserError'], T['save_upload'], T['now']

    # ───────── podešavanja ─────────
    def cfg():
        c = json.loads(json.dumps(SAJT_DEFAULT))
        try:
            v = json.loads(kv_get('sajt', '') or '{}')
        except ValueError:
            v = {}
        if isinstance(v, dict):
            for k in c:
                if k in v:
                    c[k] = v[k]
        if c['logo'] not in LOGOS:
            c['logo'] = 'a'
        if not isinstance(c['clients'], list):
            c['clients'] = []
        if not isinstance(c['hidden'], list):
            c['hidden'] = []
        for k in ('covers', 'svc'):
            if not isinstance(c[k], dict):
                c[k] = {}
        # stari raspored (28-10a/b): 'tours' = štiklirane ture → sve ostale objavljene postaju sakrivene
        if isinstance(v, dict) and 'hidden' not in v and isinstance(v.get('tours'), list) and v['tours']:
            keep = set(v['tours'])
            c['hidden'] = [r['id'] for r in published_tours() if r['id'] not in keep]
        return c

    def save(c):
        kv_set('sajt', json.dumps(c))
        db().commit()

    def murl(name, base=PANEL_ASSETS):
        return '%s/m/%s' % (base, name)

    def static_url(name, base=PANEL_ASSETS):
        return '%s/%s?v=%s' % (base, name, T['ASSET_VER'])

    def hero_urls(c, base=PANEL_ASSETS):
        h = c.get('hero')
        if isinstance(h, dict) and h.get('kind') in ('pano', 'img'):
            out = {'kind': h['kind'], 'custom': True}
            for k in ('low', 'high', 'poster'):
                out[k] = murl(h[k], base) if h.get(k) else None
            return out
        return {'kind': 'pano', 'custom': False, 'low': static_url('sajt-hero-4k.jpg', base),
                'high': static_url('sajt-hero-8k.jpg', base), 'poster': static_url('sajt-poster.jpg', base)}

    def svc_urls(c, base=PANEL_ASSETS):
        out = {}
        for i in range(1, 6):
            f = c['svc'].get(str(i))
            out[i] = murl(f, base) if f and FILE_RE.match(f) else static_url('sajt-u%d.jpg' % i, base)
        return out

    def share_url(c, base=PANEL_ASSETS):
        f = c.get('share')
        return murl(f, base) if f and FILE_RE.match(f) else hero_urls(c, base)['poster']

    def logo_svg(k):
        try:
            with open(os.path.join(STATIC, 'sajt-logo-%s.svg' % k), encoding='utf-8') as f:
                s = f.read()
            return s.replace(' width="', ' data-w="').replace(' height="', ' data-h="')
        except OSError:
            return '<span style="font:600 20px sans-serif">3D TOUR</span>'

    def published_tours():
        con = db()
        rows = con.execute(
            'SELECT t.*, (SELECT COUNT(*) FROM scenes s WHERE s.tour_id = t.id) AS n_scenes '
            'FROM tours t WHERE t.published = 1 ORDER BY t.created_at DESC, t.id DESC').fetchall()
        return [r for r in rows if r['n_scenes'] > 0]

    def card_of(r):
        con = db()
        sc = None
        if r['start_scene_id']:
            sc = con.execute('SELECT dir FROM scenes WHERE id = ? AND tour_id = ?', (r['start_scene_id'], r['id'])).fetchone()
        if not sc:
            sc = con.execute('SELECT dir FROM scenes WHERE tour_id = ? ORDER BY sort, id LIMIT 1', (r['id'],)).fetchone()
        return ('%s/t/%s/m/%s/card.jpg' % (PREFIX, r['code'], sc['dir'])) if sc else None

    def cover_of(c, r, base=PANEL_ASSETS):
        f = c['covers'].get(str(r['id']))
        return murl(f, base) if f and FILE_RE.match(f) else card_of(r)

    def gallery(c, base=SITE_ASSETS):
        hidden = set(c['hidden'])
        rows = [r for r in published_tours() if r['id'] not in hidden]
        out = []
        for r in rows:
            n = r['n_scenes']
            out.append({'name': r['name'], 'client': r['client'] or '', 'n': n,
                        'n_me': '%d %s' % (n, _plural_me(n)), 'n_en': '%d PANORAMA%s' % (n, '' if n == 1 else 'S'),
                        'url': '%s/t/%s' % (PREFIX, r['code']),
                        'card': cover_of(c, r, base)})
        return out

    def render(c, preview=False):
        base = PANEL_ASSETS if preview else SITE_ASSETS
        clients = [{'name': x.get('name') or '', 'url': murl(x['file'], base)} for x in c['clients']
                   if isinstance(x, dict) and FILE_RE.match(x.get('file') or '')]
        html = jenv.get_template('sajt.html').render(
            prefix=PREFIX, assets=base, ver=T['ASSET_VER'], hero=hero_urls(c, base), logo=logo_svg(c['logo']),
            clients=clients, clients_on=bool(c['clients_on']) and bool(clients), tours=gallery(c, base),
            svc=svc_urls(c, base), share=share_url(c, base),
            preview=preview, site='https://' + T['PUBLIC_HOST'])
        resp = make_response(html)
        resp.headers['Content-Type'] = 'text/html; charset=utf-8'
        return resp

    # ───────── stranice ─────────
    @app.route('/')
    def sajt_home():
        c = cfg()
        if not c['on']:
            abort(404)
        return render(c)

    @app.route('/robots.txt')
    def sajt_robots():
        r = make_response('User-agent: *\nAllow: /\nDisallow: %s/panel\nDisallow: %s/api/\n' % (PREFIX, PREFIX))
        r.headers['Content-Type'] = 'text/plain; charset=utf-8'
        return r

    @app.route(PREFIX + '/sajt-pregled')
    @login_page
    def sajt_preview():
        return render(cfg(), preview=True)

    def _asset(name):
        if not NAME_RE.match(name or ''):
            abort(404)
        r = send_from_directory(STATIC, name)
        r.headers['Cache-Control'] = 'public, max-age=86400' if request.args.get('v') else 'no-cache'
        return r

    def _media(name):
        if not FILE_RE.match(name or ''):
            abort(404)
        r = send_from_directory(MEDIA, name)
        r.headers['Cache-Control'] = 'public, max-age=31536000, immutable'
        if name.endswith('.svg'):
            r.headers['Content-Security-Policy'] = "default-src 'none'; style-src 'unsafe-inline'"
        return r

    app.add_url_rule('/assets/<name>', 'sajt_asset', _asset)
    app.add_url_rule('/assets/m/<name>', 'sajt_media', _media)
    app.add_url_rule(PANEL_ASSETS + '/<name>', 'sajt_asset_p', _asset)
    app.add_url_rule(PANEL_ASSETS + '/m/<name>', 'sajt_media_p', _media)

    # ───────── API ─────────
    def state():
        c = cfg()
        # slike tura koje više ne postoje → obriši
        ids = {r[0] for r in db().execute('SELECT id FROM tours').fetchall()}
        gone = [k for k in c['covers'] if not k.isdigit() or int(k) not in ids]
        if gone:
            for k in gone:
                _rm(c['covers'].pop(k))
            c['hidden'] = [i for i in c['hidden'] if i in ids]
            save(c)
        h = hero_urls(c)
        hidden = set(c['hidden'])
        return {'ok': True, 'on': bool(c['on']), 'logo': c['logo'], 'clients_on': bool(c['clients_on']),
                'clients': [{'i': i, 'name': x.get('name') or '', 'url': murl(x['file'])} for i, x in enumerate(c['clients'])
                            if isinstance(x, dict) and FILE_RE.match(x.get('file') or '')],
                'hero': h,
                'tours': [{'id': r['id'], 'name': r['name'], 'client': r['client'] or '', 'n': r['n_scenes'],
                           'hidden': r['id'] in hidden, 'cover': cover_of(c, r),
                           'custom': bool(c['covers'].get(str(r['id'])))} for r in published_tours()],
                'svc': [{'n': i, 'title': SVC_TITLES[i - 1], 'url': svc_urls(c)[i], 'custom': bool(c['svc'].get(str(i)))}
                        for i in range(1, 6)],
                'share': {'url': share_url(c), 'custom': bool(c.get('share'))},
                'logos': {k: static_url('sajt-logo-%s.svg' % k) for k in LOGOS},
                'site_url': 'https://' + T['PUBLIC_HOST'] + '/', 'preview_url': PREFIX + '/sajt-pregled'}

    @app.route(PREFIX + '/api/sajt')
    @login_api
    def api_sajt_get():
        return jsonify(state())

    @app.route(PREFIX + '/api/sajt', methods=['PUT'])
    @login_api
    def api_sajt_put():
        d = json_body()
        c = cfg()
        what = []
        if 'on' in d and bool(d['on']) != bool(c['on']):
            c['on'] = bool(d['on']); what.append('sajt ' + ('UKLJUČEN' if c['on'] else 'ISKLJUČEN'))
        if d.get('logo') in LOGOS and d['logo'] != c['logo']:
            c['logo'] = d['logo']; what.append('logo %s' % d['logo'].upper())
        if 'clients_on' in d and bool(d['clients_on']) != bool(c['clients_on']):
            c['clients_on'] = bool(d['clients_on']); what.append('blok Klijenti ' + ('uključen' if c['clients_on'] else 'isključen'))
        if 'hidden' in d and isinstance(d['hidden'], list):
            ok = {r[0] for r in db().execute('SELECT id FROM tours').fetchall()}
            ids = []
            for x in d['hidden'][:200]:
                try:
                    x = int(x)
                except (TypeError, ValueError):
                    continue
                if x in ok and x not in ids:
                    ids.append(x)
            if sorted(ids) != sorted(c['hidden']):
                names = {r[0]: r[1] for r in db().execute('SELECT id, name FROM tours').fetchall()}
                new_h = [names[i] for i in ids if i not in c['hidden']]
                new_s = [names[i] for i in c['hidden'] if i not in ids and i in names]
                if new_h:
                    what.append('sakrivena tura „%s“' % '“, „'.join(new_h))
                if new_s:
                    what.append('ponovo prikazana tura „%s“' % '“, „'.join(new_s))
                c['hidden'] = ids
        save(c)
        if what:
            audit('sajt', 'Sajt 3dtour.me: ' + ', '.join(what))
            db().commit()
        return jsonify(state())

    def _rm(name):
        if name and FILE_RE.match(name):
            try:
                os.remove(os.path.join(MEDIA, name))
            except OSError:
                pass

    @app.route(PREFIX + '/api/sajt/hero', methods=['POST'])
    @login_api
    def api_sajt_hero():
        os.makedirs(MEDIA, exist_ok=True)
        tmp = None
        stamp = now()
        try:
            tmp, size, ext = save_upload(request.files.get('file'), MEDIA)
            if ext not in HERO_EXT:
                raise UserError('Pozadina mora biti JPG, PNG, WEBP ili TIFF.')
            try:
                im = Image.open(tmp)
                w, h = im.size
            except Image.DecompressionBombError:
                raise UserError('Slika je prevelika (više od 300 megapiksela).')
            except Exception:
                raise UserError('Fajl nije slika koju server može da pročita.')
            with im:
                pano = 1.97 <= w / float(h) <= 2.03 and w >= 3000
                if pano:
                    if im.format == 'JPEG':
                        im.draft('RGB', (min(w, 8192), min(w, 8192) // 2))
                    im = im.convert('RGB')
                    new = {'kind': 'pano'}
                    if w >= 6000:
                        im.resize((8192, 4096), Image.LANCZOS).save(os.path.join(MEDIA, 'hero_%d_8k.jpg' % stamp), 'JPEG', quality=80, optimize=True, progressive=True)
                        new['high'] = 'hero_%d_8k.jpg' % stamp
                    low = im.resize((4096, 2048), Image.LANCZOS)
                    low.save(os.path.join(MEDIA, 'hero_%d_4k.jpg' % stamp), 'JPEG', quality=80, optimize=True, progressive=True)
                    new['low'] = 'hero_%d_4k.jpg' % stamp
                    # slika dok se panorama ne učita: sredina panorame (≈144° × 54°)
                    low.crop((int(4096 * 0.3), int(2048 * 0.35), int(4096 * 0.7), int(2048 * 0.65))) \
                        .resize((1600, 900), Image.LANCZOS) \
                        .save(os.path.join(MEDIA, 'hero_%d_poster.jpg' % stamp), 'JPEG', quality=80, optimize=True, progressive=True)
                    new['poster'] = 'hero_%d_poster.jpg' % stamp
                else:
                    im = ImageOps.exif_transpose(im).convert('RGB')
                    if w < 1200:
                        raise UserError('Slika je premala (%d×%d) — za pozadinu treba bar 1600 px širine.' % (w, h))
                    im.thumbnail((2560, 2560), Image.LANCZOS)
                    im.save(os.path.join(MEDIA, 'hero_%d_img.jpg' % stamp), 'JPEG', quality=82, optimize=True, progressive=True)
                    new = {'kind': 'img', 'poster': 'hero_%d_img.jpg' % stamp}
        except UserError as e:
            return err(str(e))
        finally:
            if tmp and os.path.exists(tmp):
                os.remove(tmp)
        c = cfg()
        old = c.get('hero') if isinstance(c.get('hero'), dict) else {}
        c['hero'] = new
        save(c)
        for k in ('low', 'high', 'poster'):
            _rm(old.get(k))
        audit('sajt', 'Sajt 3dtour.me: nova pozadina (%s, %d×%d)' % ('360° panorama' if new['kind'] == 'pano' else 'obična slika', w, h))
        db().commit()
        return jsonify(state())

    @app.route(PREFIX + '/api/sajt/hero', methods=['DELETE'])
    @login_api
    def api_sajt_hero_delete():
        c = cfg()
        old = c.get('hero') if isinstance(c.get('hero'), dict) else {}
        c['hero'] = None
        save(c)
        for k in ('low', 'high', 'poster'):
            _rm(old.get(k))
        audit('sajt', 'Sajt 3dtour.me: vraćena početna pozadina (Podgorica)')
        db().commit()
        return jsonify(state())

    # ───────── slike: kartice usluga (svc 1–5), slika ture u galeriji (cover <tura_id>), dijeljenje linka (share 0) ─────────
    IMG_KINDS = {'svc': 'slika kartice usluga', 'cover': 'slika ture u galeriji', 'share': 'slika za dijeljenje linka'}

    def _img_target(kind, key):
        """Provjeri šta se mijenja → (opis, ime za audit) ili baci UserError."""
        if kind == 'svc':
            if not 1 <= key <= 5:
                raise UserError('Nepoznata kartica usluga.')
            return '%02d %s' % (key, SVC_TITLES[key - 1])
        if kind == 'cover':
            r = db().execute('SELECT name FROM tours WHERE id = ?', (key,)).fetchone()
            if not r:
                raise UserError('Tura ne postoji.')
            return '„%s“' % r['name']
        if kind == 'share':
            return 'sajt'
        raise UserError('Nepoznata slika.')

    def _img_set(c, kind, key, fname):
        if kind == 'svc':
            old = c['svc'].pop(str(key), None)
            if fname:
                c['svc'][str(key)] = fname
        elif kind == 'cover':
            old = c['covers'].pop(str(key), None)
            if fname:
                c['covers'][str(key)] = fname
        else:
            old, c['share'] = c.get('share'), fname
        return old

    @app.route(PREFIX + '/api/sajt/img/<kind>/<int:key>', methods=['POST'])
    @login_api
    def api_sajt_img(kind, key):
        os.makedirs(MEDIA, exist_ok=True)
        tmp = None
        stamp = now()
        try:
            label = _img_target(kind, key)
            tmp, size, ext = save_upload(request.files.get('file'), MEDIA)
            if ext not in IMG_EXT:
                raise UserError('Slika mora biti JPG, PNG ili WEBP.')
            try:
                with Image.open(tmp) as im:
                    im = ImageOps.exif_transpose(im).convert('RGB')
                    w, h = im.size
                    if min(w, h) < 400:
                        raise UserError('Slika je premala (%d×%d) — treba bar 800 px širine.' % (w, h))
                    if kind == 'svc':                       # kartica usluga: cijela slika (na sajtu se sama uklopi)
                        im.thumbnail((1600, 1600), Image.LANCZOS)
                        fname = 'svc_%d_%d.jpg' % (key, stamp)
                    elif kind == 'cover':                   # galerija: 16:10
                        im = ImageOps.fit(im, (1280, 800), Image.LANCZOS)
                        fname = 'cover_%d_%d.jpg' % (key, stamp)
                    else:                                   # dijeljenje linka: 1200×630 (Facebook / WhatsApp)
                        im = ImageOps.fit(im, (1200, 630), Image.LANCZOS)
                        fname = 'share_%d.jpg' % stamp
                    im.save(os.path.join(MEDIA, fname), 'JPEG', quality=84, optimize=True, progressive=True)
            except UserError:
                raise
            except Exception:
                raise UserError('Slika se ne može pročitati.')
        except UserError as e:
            return err(str(e))
        finally:
            if tmp and os.path.exists(tmp):
                os.remove(tmp)
        c = cfg()
        old = _img_set(c, kind, key, fname)
        save(c)
        if old and old != fname:
            _rm(old)
        audit('sajt', 'Sajt 3dtour.me: nova %s — %s' % (IMG_KINDS[kind], label))
        db().commit()
        return jsonify(state())

    @app.route(PREFIX + '/api/sajt/img/<kind>/<int:key>', methods=['DELETE'])
    @login_api
    def api_sajt_img_delete(kind, key):
        try:
            label = _img_target(kind, key) if kind != 'cover' else str(key)
        except UserError as e:
            return err(str(e))
        c = cfg()
        old = _img_set(c, kind, key, None)
        save(c)
        _rm(old)
        if old:
            audit('sajt', 'Sajt 3dtour.me: vraćena početna %s — %s' % (IMG_KINDS[kind], label))
            db().commit()
        return jsonify(state())

    @app.route(PREFIX + '/api/sajt/clients', methods=['POST'])
    @login_api
    def api_sajt_client_add():
        os.makedirs(MEDIA, exist_ok=True)
        c = cfg()
        if len(c['clients']) >= CLIENTS_MAX:
            return err('Najviše %d logoa klijenata.' % CLIENTS_MAX)
        name = re.sub(r'\s+', ' ', str(request.form.get('name') or '')).strip()[:80]
        tmp = None
        stamp = int(time.time() * 1000)
        try:
            tmp, size, ext = save_upload(request.files.get('file'), MEDIA)
            if ext not in CLIENT_EXT:
                raise UserError('Logo mora biti PNG, JPG, WEBP ili SVG.')
            if ext == 'svg':
                if size > 400 * 1024:
                    raise UserError('SVG je prevelik (najviše 400 KB).')
                with open(tmp, 'rb') as f:
                    raw = f.read().decode('utf-8', 'replace')
                if '<svg' not in raw or re.search(r'<script|on\w+\s*=|javascript:|<foreignObject', raw, re.I):
                    raise UserError('Ovaj SVG se ne može koristiti (nije čist logo). Pošaljite PNG.')
                fname = 'klijent_%d.svg' % stamp
                os.replace(tmp, os.path.join(MEDIA, fname))
                tmp = None
            else:
                try:
                    with Image.open(tmp) as im:
                        im = ImageOps.exif_transpose(im).convert('RGBA')
                        im.thumbnail((600, 300), Image.LANCZOS)
                        fname = 'klijent_%d.png' % stamp
                        im.save(os.path.join(MEDIA, fname), 'PNG', optimize=True)
                except UserError:
                    raise
                except Exception:
                    raise UserError('Slika logoa se ne može pročitati.')
        except UserError as e:
            return err(str(e))
        finally:
            if tmp and os.path.exists(tmp):
                os.remove(tmp)
        c = cfg()                                   # svježe (da se ne pregazi promjena napravljena u međuvremenu)
        if len(c['clients']) >= CLIENTS_MAX:
            _rm(fname)
            return err('Najviše %d logoa klijenata.' % CLIENTS_MAX)
        c['clients'].append({'name': name, 'file': fname})
        save(c)
        audit('sajt', 'Sajt 3dtour.me: dodat logo klijenta%s' % ((' „%s“' % name) if name else ''))
        db().commit()
        return jsonify(state())

    @app.route(PREFIX + '/api/sajt/clients/<int:i>', methods=['DELETE'])
    @login_api
    def api_sajt_client_del(i):
        c = cfg()
        if not (0 <= i < len(c['clients'])):
            return err('Logo ne postoji.', 404)
        x = c['clients'].pop(i)
        save(c)
        _rm((x or {}).get('file'))
        audit('sajt', 'Sajt 3dtour.me: obrisan logo klijenta%s' % ((' „%s“' % x.get('name')) if (x or {}).get('name') else ''))
        db().commit()
        return jsonify(state())

    @app.route(PREFIX + '/api/sajt/clients/<int:i>', methods=['PUT'])
    @login_api
    def api_sajt_client_move(i):
        c = cfg()
        d = json_body()
        if not (0 <= i < len(c['clients'])):
            return err('Logo ne postoji.', 404)
        if 'name' in d:
            c['clients'][i]['name'] = re.sub(r'\s+', ' ', str(d.get('name') or '')).strip()[:80]
        if d.get('move') in (-1, 1):
            j = i + d['move']
            if 0 <= j < len(c['clients']):
                c['clients'][i], c['clients'][j] = c['clients'][j], c['clients'][i]
        save(c)
        return jsonify(state())
