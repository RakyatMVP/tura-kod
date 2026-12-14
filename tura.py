#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Virtuelna tura IGNI — 360 virtuelne ture (ODVOJENA aplikacija, nema veze sa Krinikonom).

Folder : /mnt/storage/tura-data/
           tura.py            <- ovaj fajl
           templates/         <- login.html, panel.html, tura.html …
           static/            <- tura.css, panel.js, tura-edit.js …
           ture/<id>/         <- slike tura (panorame, tlocrti)
           sajt/              <- prezentacijski sajt 3dtour.me/ — SVOJ folder: sajt.py, templates/, static/, media/
           tura.db            <- baza
           deploy/            <- ovdje Nikola stavlja nove fajlove prije deploya
Servis : tura.service  (sudo systemctl restart tura)
Port   : 8091
Spolja : https://3dtour.me/virtuelna_tura     (Cloudflare ruta -> http://172.17.0.1:8091)
         https://3dtour.me/                   (sajt — Cloudflare ruta bez putanje -> isti port)
         stari https://krinikon.me/virtuelna_tura se automatski preusmjerava na 3dtour.me

FAZA 1 (23.10.2026): login samo za admine + admini + moja šifra.
FAZA 2 (23.10.2026): ture, etaže, tlocrt (PDF/JPG/PNG), upload panorama, raspored, statistika
                     (prijave + aktivnost admina).
         + desni panel „Aktivnost“ (kao u Krinikon adminu): /api/activity, sessions.last_seen/last_tour_id.
FAZA 3 (23.10.2026): editor panorame — vrata (poligon na slici + natpis + cilj), početni pogled,
                     ispravka horizonta (tilt/roll), smjer na tlocrtu (plan_offset). Sopstveni 360
                     prikazivač static/pano-viewer.js (WebGL, bez biblioteka).
FAZA 4 (23.10.2026): javni link /virtuelna_tura/t/<kod> (samo objavljene ture; admin vidi i neobjavljene),
                     kod za ugradnju (iframe), brojanje posjeta bez kolačića (visits/visit_scenes),
                     statistika posjeta i Aktivnost sa posjetama.
         + OZNAKE (23.10.2026): hotspots.kind icon/floor — ikona u tački ili strelica na podu, akcija
           scene/info/url/none, boja, veličina, natpis, info tekst, link.
SAJT (28.10.2026): prezentacijski sajt na 3dtour.me/ (sajt.py) + Panel → Sajt.
SMJER + GOOGLE (30.10.2026): smjer na tlocrtu se računa SAM iz strelica (auto_headings, scenes.plan_src auto/manual),
                     kvačica „Strelica na Google mapi“ po strelici (hotspots.gsv), upozorenje kad se strelice na Google-u
                     preklapaju, oznaka 360° (GPano) se uvijek prepiše ispravnom, slika za Google uvijek tačno 2:1.

Komande (pokretati kao dzono, BEZ sudo, iz /mnt/storage/tura-data):
    python3 tura.py create-admin              -> novi admin
    python3 tura.py reset-password KORISNIK   -> nova šifra
    python3 tura.py list-admins               -> spisak admina
    python3 tura.py check                     -> provjera servera (Pillow, GDAL/PDF, folderi)
"""
import os
import re
import sys
import time
import shutil
import sqlite3
import secrets
import hashlib
import getpass
import json
import math
import base64
import io
import threading
import urllib.request
import urllib.error
import urllib.parse
import tempfile
import subprocess
import zipfile
from functools import wraps

from flask import (Flask, request, jsonify, redirect, render_template, g,
                   make_response, send_from_directory, abort, Response)
from werkzeug.security import generate_password_hash, check_password_hash
from PIL import Image, ImageOps

# ─────────────────────────── PODEŠAVANJA ───────────────────────────
PREFIX = '/virtuelna_tura'
PUBLIC_HOST = os.environ.get('TURA_HOST', '3dtour.me')          # glavni domen (javni linkovi, kod za ugradnju)
OLD_HOSTS = ('krinikon.me', 'www.krinikon.me', 'www.' + PUBLIC_HOST)  # odavde se preusmjerava na PUBLIC_HOST
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.path.join(BASE_DIR, 'tura.db')
TOURS_DIR = os.path.join(BASE_DIR, 'ture')
PORT = int(os.environ.get('TURA_PORT', '8091'))

APP_NAME = 'Virtuelna tura'
BRAND = 'IGNI'
ASSET_VER = '20261214d'          # cache-buster za css/js

COOKIE_NAME = 'igni_tura_s'
SESSION_LONG = 30 * 86400
SESSION_SHORT = 12 * 3600
MAX_FAIL = 5
FAIL_WINDOW = 600
MIN_PASSWORD = 8
USERNAME_RE = re.compile(r'^[a-z0-9._-]{3,32}$')

# Slike
MAX_UPLOAD_MB = 100                      # Cloudflare propušta najviše 100 MB po zahtjevu
PANO_EXT = {'jpg', 'jpeg', 'png', 'webp', 'tif', 'tiff'}
PLAN_EXT = {'pdf', 'jpg', 'jpeg', 'png', 'webp'}
PANO_WEB = 8192                          # računar
PANO_MOB = 4096                          # telefon
GRID_UNITS_W = 1600                      # „radna površina“ bez tlocrta: širina u jedinicama prikaza
AREA_DEF = (40.0, 25.0)                  # podrazumijevana radna površina (m) — isti odnos kao stara mreža 1600×1000
TRANSITIONS = ('walk', 'aim', 'fly', 'fade', 'black', 'blur', 'slide', 'none')   # aim = „Let naprijed“: zum pravo ka oznaci (08.12.2026)
TURN_SPEEDS = ('off', 'slow', 'mid', 'fast')   # okretanje kamere ka početnom pogledu / pogledu 2 (javna tura)
PANO_FULL_MAX = 16384                    # stare pločice pune rezolucije (full_R_C) — najviše ovoliko širine
TILE_MAX = 4096                          # najveća pločica (svaka grafička podržava 4096)
TILE_PAD = 2                             # preklop pločica (px) da se ne vide šavovi
PANO_MIN_W = 2000
PLAN_MAX = 4000                          # duža strana tlocrta u px
PANO_MAX_MP = 1600                       # najveća panorama u megapikselima (09.12.2026: dron tele 50588×25294 = 1280 MP)
Image.MAX_IMAGE_PIXELS = PANO_MAX_MP * 1_000_000
IMPORT_DIR = os.path.join(BASE_DIR, 'uvoz')   # „Uvezi sa servera“: velike panorame ubačene WinSCP-om (mimo Cloudflare 100 MB)

app = Flask(__name__,
            static_folder=os.path.join(BASE_DIR, 'static'),
            static_url_path=PREFIX + '/static',
            template_folder=os.path.join(BASE_DIR, 'templates'))
app.config['MAX_CONTENT_LENGTH'] = (MAX_UPLOAD_MB + 2) * 1024 * 1024

_DUMMY_HASH = generate_password_hash('igni-dummy-' + secrets.token_hex(8))


class UserError(Exception):
    """Greška koju pokazujemo korisniku (poruka na bosanskom/srpskom)."""


# ─────────────────────────── BAZA ───────────────────────────
SCHEMA = """
CREATE TABLE IF NOT EXISTS admins (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    username      TEXT    NOT NULL,
    name          TEXT    NOT NULL DEFAULT '',
    password_hash TEXT    NOT NULL,
    created_at    INTEGER NOT NULL,
    created_by    INTEGER,
    last_login    INTEGER
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_admins_username ON admins(username);

CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT    PRIMARY KEY,
    admin_id   INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    ip         TEXT,
    user_agent TEXT
);
CREATE INDEX IF NOT EXISTS idx_sessions_admin ON sessions(admin_id);

CREATE TABLE IF NOT EXISTS login_log (
    id       INTEGER PRIMARY KEY AUTOINCREMENT,
    ts       INTEGER NOT NULL,
    ip       TEXT,
    username TEXT,
    admin_id INTEGER,
    ok       INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_login_log_ip_ts ON login_log(ip, ts);

CREATE TABLE IF NOT EXISTS tours (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    code           TEXT    NOT NULL,              -- javni kod za link (faza 4)
    name           TEXT    NOT NULL,
    client         TEXT    NOT NULL DEFAULT '',
    note           TEXT    NOT NULL DEFAULT '',
    start_scene_id INTEGER,
    published      INTEGER NOT NULL DEFAULT 0,
    created_at     INTEGER NOT NULL,
    created_by     INTEGER,
    updated_at     INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_tours_code ON tours(code);

CREATE TABLE IF NOT EXISTS tour_links (              -- dodatne javne adrese iste ture (sajt hotela, Booking, Facebook…)
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    tour_id    INTEGER NOT NULL,
    code       TEXT    NOT NULL,
    label      TEXT    NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    created_by INTEGER
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_tour_links_code ON tour_links(code);
CREATE INDEX IF NOT EXISTS idx_tour_links_tour ON tour_links(tour_id);

CREATE TABLE IF NOT EXISTS floors (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    tour_id    INTEGER NOT NULL,
    name       TEXT    NOT NULL,
    sort       INTEGER NOT NULL DEFAULT 0,
    plan_file  TEXT,
    plan_w     INTEGER,
    plan_h     INTEGER,
    created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_floors_tour ON floors(tour_id);

CREATE TABLE IF NOT EXISTS scenes (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    tour_id    INTEGER NOT NULL,
    floor_id   INTEGER NOT NULL,
    name       TEXT    NOT NULL,
    dir        TEXT    NOT NULL,                 -- folder u ture/<tour_id>/
    src_name   TEXT,
    orig_file  TEXT,
    width      INTEGER,
    height     INTEGER,
    bytes      INTEGER,
    x          REAL,                             -- pozicija na rasporedu 0..1 (NULL = nije postavljena)
    y          REAL,
    sort       INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    created_by INTEGER
);
CREATE INDEX IF NOT EXISTS idx_scenes_tour  ON scenes(tour_id);
CREATE INDEX IF NOT EXISTS idx_scenes_floor ON scenes(floor_id);

CREATE TABLE IF NOT EXISTS audit (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    ts         INTEGER NOT NULL,
    admin_id   INTEGER,
    admin_name TEXT,
    action     TEXT NOT NULL,
    detail     TEXT,
    ip         TEXT
);
CREATE INDEX IF NOT EXISTS idx_audit_ts ON audit(ts);

CREATE TABLE IF NOT EXISTS hotspots (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    tour_id    INTEGER NOT NULL,
    scene_id   INTEGER NOT NULL,                 -- u kojoj panorami su vrata
    kind       TEXT    NOT NULL DEFAULT 'door',
    label      TEXT    NOT NULL DEFAULT '',      -- natpis (npr. Dnevna soba)
    target_id  INTEGER,                          -- kuda vode (NULL = cilj obrisan)
    arrive     TEXT    NOT NULL DEFAULT 'auto',  -- pogled po ulasku: auto | start
    points     TEXT    NOT NULL,                 -- JSON [[lon,lat],...] u stepenima, NA SLICI
    created_at INTEGER NOT NULL,
    created_by INTEGER,
    updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_hotspots_scene  ON hotspots(scene_id);
CREATE INDEX IF NOT EXISTS idx_hotspots_tour   ON hotspots(tour_id);
CREATE INDEX IF NOT EXISTS idx_hotspots_target ON hotspots(target_id);

CREATE TABLE IF NOT EXISTS visits (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    tour_id    INTEGER NOT NULL,
    ts         INTEGER NOT NULL,                 -- početak
    last_ts    INTEGER NOT NULL,
    duration   INTEGER NOT NULL DEFAULT 0,       -- sekundi gledanja (samo dok je stranica vidljiva)
    visitor    TEXT,                             -- dnevni anonimni otisak (bez IP-a, bez kolačića)
    vkey       TEXT,
    ref_host   TEXT,                             -- sa kog sajta (prazno = direktan link)
    embedded   INTEGER NOT NULL DEFAULT 0,       -- 1 = ugrađena na tuđi sajt (iframe)
    device     TEXT,
    country    TEXT,
    n_scenes   INTEGER NOT NULL DEFAULT 0,
    last_scene INTEGER
);
CREATE INDEX IF NOT EXISTS idx_visits_tour_ts ON visits(tour_id, ts);
CREATE INDEX IF NOT EXISTS idx_visits_ts ON visits(ts);

CREATE TABLE IF NOT EXISTS visit_scenes (
    id       INTEGER PRIMARY KEY AUTOINCREMENT,
    visit_id INTEGER NOT NULL,
    tour_id  INTEGER NOT NULL,
    scene_id INTEGER NOT NULL,
    ts       INTEGER NOT NULL,
    seconds  INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_vscenes_visit ON visit_scenes(visit_id);
CREATE INDEX IF NOT EXISTS idx_vscenes_tour ON visit_scenes(tour_id, ts);

CREATE TABLE IF NOT EXISTS kv (
    k TEXT PRIMARY KEY,
    v TEXT
);
"""

# Kolone dodate kasnije (dodaju se same; nikad UNIQUE preko ALTER)
EXTRA_COLUMNS = [
    ('visits', 'via', 'TEXT'),                   # preko koje adrese (koda) je došao posjetilac
    ('tours', 'code_label', 'TEXT'),             # naziv glavne adrese (npr. „Sajt hotela“)
    ('floors', 'geo', 'TEXT'),                   # položaj na Google mapi: JSON {lat, lng} = sredina plana (rotacija = north)
    ('floors', 'gsv_level', 'TEXT'),             # Google Street View: JSON {num, name} oznaka etaže (≤3 znaka)
    ('tours', 'gsv_place', 'TEXT'),              # Google: firma/mjesto na mapi JSON {id, name}
    ('scenes', 'gsv_id', 'TEXT'),                # Google Street View photoId
    ('scenes', 'gsv_status', 'TEXT'),            # PENDING | PUBLISHED | REJECTED | MISSING
    ('scenes', 'gsv_share', 'TEXT'),             # link na Google mapi
    ('scenes', 'gsv_err', 'TEXT'),               # zadnja greška pri slanju
    ('scenes', 'gsv_at', 'INTEGER'),             # kad je poslata / ažurirana
    ('scenes', 'gsv_conn', 'INTEGER'),           # koliko strelica (connections) Google ima zapisano za tu sliku
    ('scenes', 'gsv_pose', 'TEXT'),              # šta Google ima: JSON {lat, lng, heading}
    ('scenes', 'gsv_sync', 'TEXT'),              # 'need' = strelice/položaj još nisu postavljeni (Google još obrađuje sliku)
    ('login_log', 'ua', 'TEXT'),
    ('login_log', 'country', 'TEXT'),
    ('sessions', 'last_seen', 'INTEGER'),        # zadnja aktivnost (panel Aktivnost: online/offline)
    ('sessions', 'last_tour_id', 'INTEGER'),     # u kojoj turi je admin trenutno
    ('scenes', 'view_yaw', 'REAL'),              # početni pogled (stepeni)
    ('scenes', 'view_pitch', 'REAL'),
    ('scenes', 'view_fov', 'REAL'),
    ('scenes', 'tilt', 'REAL'),                  # ispravka horizonta (stepeni)
    ('scenes', 'roll', 'REAL'),
    ('scenes', 'plan_offset', 'REAL'),           # smjer na tlocrtu: ugao_na_planu = yaw + plan_offset
    ('hotspots', 'action', 'TEXT'),              # oznake: scene | info | url | none (vrata = scene)
    ('hotspots', 'icon', 'TEXT'),
    ('hotspots', 'color', 'TEXT'),
    ('hotspots', 'size', 'TEXT'),
    ('hotspots', 'url', 'TEXT'),
    ('hotspots', 'info', 'TEXT'),
    ('hotspots', 'label_always', 'INTEGER'),
    ('hotspots', 'rot', 'REAL'),                 # rotacija znaka (stepeni)
    ('floors', 'mpp', 'REAL'),                   # razmjera tlocrta: metara po pikselu plana (NULL = nije izmjereno)
    ('floors', 'cal', 'TEXT'),                   # mjerenje za razmjeru: JSON {x1,y1,x2,y2,m} (u pikselima plana)
    ('floors', 'area_w', 'REAL'),                # radna površina bez tlocrta: širina/visina u metrima
    ('floors', 'area_h', 'REAL'),
    ('floors', 'north', 'REAL'),                 # sjever na planu: stepeni u smjeru kazaljke od „gore“ na planu (NULL = nije postavljen)
    ('floors', 'origin', 'TEXT'),                # ishodište mreže: JSON {x, y} (udio 0–1)
    ('tours', 'transition', 'TEXT'),             # efekat prelaza između panorama (TRANSITIONS)
    ('tours', 'ui', 'TEXT'),                     # izgled javne ture: meni, grb, naslov, dugmad (JSON)
    ('tours', 'owner_id', 'INTEGER'),            # „tab“ admina kome tura pripada (svi admini i dalje vide sve)
    ('scenes', 'full', 'TEXT'),                  # puna rezolucija: JSON {cols, rows, tw, th, pad, w, h} ili NULL
    ('hotspots', 'mount', 'TEXT'),               # položaj oznake: float (uspravno) | floor (na podu) | wall (na zidu)
    ('hotspots', 'scale', 'REAL'),               # veličina 0.4–3.0 (1 = srednja)
    ('hotspots', 'wall', 'REAL'),                # ugao zida (stepeni, 0 = zid okrenut ka kameri)
    ('hotspots', 'anim', 'TEXT'),                # animacija: none | pulse | ripple | breathe | bounce | glow | blink
    ('hotspots', 'style', 'TEXT'),               # izgled: badge (pun krug) | ring (prsten) | bare (samo znak)
    ('hotspots', 'opacity', 'REAL'),             # providnost 0.3–1 (oznake) · popuna prije hovera 0–1 (vrata)
    ('hotspots', 'opacity_h', 'REAL'),           # vrata: popuna na hover 0–1
    ('hotspots', 'edge', 'TEXT'),                # vrata: ivica none | hover | always
    ('hotspots', 'gsv', 'INTEGER'),              # strelica na Google mapi: 0 = ne šalje se (NULL/1 = šalje se)
    ('scenes', 'plan_src', 'TEXT'),              # smjer na tlocrtu: 'auto' (iz strelica) | 'manual' (klik na plan)
    ('scenes', 'plan_auto', 'TEXT'),             # automatski smjer: JSON {n: broj strelica, spread: najveće odstupanje °}
    ('hotspots', 'sub', 'TEXT'),                 # premium natpis: podnaslov (kapsula: „Dalje“, tabla: opis ispod naziva)
    ('hotspots', 'flip', 'INTEGER'),             # premium natpis okrenut u ogledalo (strelica lijevo); tekst ostaje čitljiv
    ('hotspots', 'num', 'TEXT'),
    ('scenes', 'mr', 'TEXT'),
    ('scenes', 'view2_yaw', 'REAL'),             # pogled 2 („završni“): kamera se sama okrene na njega (08.12.2026)
    ('scenes', 'view2_pitch', 'REAL'),
    ('scenes', 'view2_fov', 'REAL'),
    ('scenes', 'view_lock', 'INTEGER'),
    ('scenes', 'turn', 'TEXT'),                  # okretanje u ovoj slici: NULL = kao tura | off | slow | mid | fast          # katanac: uvijek se otvara na početnom pogledu, odakle god da dođeš (08.12.2026)
    ('tours', 'turn', 'TEXT'),                   # brzina okretanja kamere: off | slow | mid | fast (NULL = mid)
    ('tours', 'share', 'TEXT'),                  # slika za link (og:image): JSON {scene_id, dir, file, yaw, pitch, fov, at} (14.12.2026)
    ('hotspots', 'trans', 'TEXT'),               # prelaz za ovu strelicu: NULL = kao tura | walk | aim …                    # pločice po nivoima (JSON: levels, tile, pad, at) — brzo učitavanje (08.12.2026)                 # premium natpis: broj stola (tabla sa brojem) ili razdaljina u m (kapsula)
]


def connect():
    # timeout: koliko dugo se čeka ako baza trenutno upisuje (ranije 15 s)
    con = sqlite3.connect(DB_PATH, timeout=30)
    con.row_factory = sqlite3.Row
    return con


def init_db():
    os.makedirs(TOURS_DIR, exist_ok=True)
    os.makedirs(IMPORT_DIR, exist_ok=True)
    con = connect()
    try:
        # WAL (08.12.2026): čitanje i upis više ne čekaju jedno na drugo — „database is locked“ se javljao dok
        # pozadinski poslovi (pločice, Google) i panel rade u isto vrijeme. Pored tura.db stoje tura.db-wal i tura.db-shm.
        try:
            con.execute('PRAGMA journal_mode=WAL')
        except sqlite3.DatabaseError:
            app.logger.warning('WAL nije uključen (baza zauzeta?) — radi i bez njega.')
        con.executescript(SCHEMA)
        for table, col, decl in EXTRA_COLUMNS:
            cols = [r['name'] for r in con.execute('PRAGMA table_info(%s)' % table)]
            if col not in cols:
                con.execute('ALTER TABLE %s ADD COLUMN %s %s' % (table, col, decl))
        # Google: slike koje Google još nije obradio nisu greška — strelice se postave kad ih obradi
        con.execute("UPDATE scenes SET gsv_sync = 'need', gsv_err = NULL WHERE gsv_id IS NOT NULL AND gsv_err LIKE '%does not exist%'")
        con.execute("UPDATE scenes SET gsv_status = 'PENDING' WHERE gsv_status = 'MISSING'")
        # stare ture: vlasnik = ko ju je napravio
        con.execute('UPDATE tours SET owner_id = created_by WHERE owner_id IS NULL AND created_by IN (SELECT id FROM admins)')
        # smjer na tlocrtu (30.10.2026): već postavljeni smjer ostaje kao „ručno“, ostali se računaju sami iz strelica
        con.execute("UPDATE scenes SET plan_src = 'manual' WHERE plan_src IS NULL AND plan_offset IS NOT NULL")
        con.execute("UPDATE scenes SET plan_src = 'auto' WHERE plan_src IS NULL")
        for r in con.execute('SELECT id FROM tours').fetchall():
            auto_headings(con, r['id'])
        con.commit()
    finally:
        con.close()


def db():
    if 'db' not in g:
        g.db = connect()
    return g.db


@app.teardown_appcontext
def _close_db(exc):
    con = g.pop('db', None)
    if con is not None:
        con.close()


def now():
    return int(time.time())


def sha256(s):
    return hashlib.sha256(s.encode('utf-8')).hexdigest()


# ─────────────────────────── POMOĆNO ───────────────────────────
def client_ip():
    ip = request.headers.get('CF-Connecting-IP')
    if not ip:
        xff = request.headers.get('X-Forwarded-For', '')
        ip = xff.split(',')[0].strip() if xff else ''
    return ip or (request.remote_addr or '?')


def client_country():
    c = (request.headers.get('CF-IPCountry') or '').strip().upper()
    return c if re.match(r'^[A-Z]{2}$', c) and c not in ('XX', 'T1') else None


def is_https():
    if request.is_secure:
        return True
    if request.headers.get('X-Forwarded-Proto', '').lower() == 'https':
        return True
    return 'https' in request.headers.get('CF-Visitor', '').lower()


def norm_username(u):
    return (u or '').strip().lower()


def check_new_password(pw):
    if not isinstance(pw, str) or len(pw) < MIN_PASSWORD:
        return 'Šifra mora imati najmanje %d znakova.' % MIN_PASSWORD
    if len(pw) > 200:
        return 'Šifra je predugačka.'
    return None


def json_body():
    data = request.get_json(silent=True)
    return data if isinstance(data, dict) else {}


def err(msg, code=400, **extra):
    out = {'ok': False, 'error': msg}
    out.update(extra)
    return jsonify(out), code


def clean_text(v, maxlen):
    return re.sub(r'\s+', ' ', str(v or '')).strip()[:maxlen]


def ua_short(ua):
    """Kratak opis uređaja iz User-Agent-a: 'Telefon · Android · Chrome'."""
    ua = ua or ''
    if re.search(r'iPad|Tablet', ua):
        dev = 'Tablet'
    elif re.search(r'Mobile|iPhone|Android', ua):
        dev = 'Telefon'
    else:
        dev = 'Računar'
    if 'Windows' in ua:
        os_ = 'Windows'
    elif re.search(r'iPhone|iPad|iOS', ua):
        os_ = 'iOS'
    elif 'Android' in ua:
        os_ = 'Android'
    elif 'Mac OS' in ua:
        os_ = 'Mac'
    elif 'Linux' in ua:
        os_ = 'Linux'
    else:
        os_ = ''
    if 'Edg/' in ua:
        br = 'Edge'
    elif 'OPR/' in ua or 'Opera' in ua:
        br = 'Opera'
    elif 'SamsungBrowser' in ua:
        br = 'Samsung'
    elif 'Firefox/' in ua:
        br = 'Firefox'
    elif 'Chrome/' in ua or 'CriOS' in ua:
        br = 'Chrome'
    elif 'Safari/' in ua:
        br = 'Safari'
    elif 'curl' in ua.lower() or 'python' in ua.lower():
        br = 'skripta'
    else:
        br = ''
    return ' · '.join(x for x in (dev, os_, br) if x)


def admin_public(row, me_id=None):
    return {
        'id': row['id'],
        'username': row['username'],
        'name': row['name'],
        'created_at': row['created_at'],
        'last_login': row['last_login'],
        'is_me': (me_id is not None and row['id'] == me_id),
    }


def audit(action, detail=''):
    """Zapis u 'Aktivnost' (Statistika)."""
    me = current_admin()
    db().execute('INSERT INTO audit (ts, admin_id, admin_name, action, detail, ip) VALUES (?,?,?,?,?,?)',
                 (now(), me['id'] if me else None, (me['name'] or me['username']) if me else None,
                  action, (detail or '')[:500], client_ip()))


# ─────────────────────────── SESIJE ───────────────────────────
def current_admin():
    if 'admin' in g:
        return g.admin
    g.admin = None
    g.token_hash = None
    tok = request.cookies.get(COOKIE_NAME)
    if tok and len(tok) < 200:
        th = sha256(tok)
        row = db().execute(
            'SELECT a.* FROM sessions s JOIN admins a ON a.id = s.admin_id '
            'WHERE s.token_hash = ? AND s.expires_at > ?', (th, now())).fetchone()
        if row:
            g.admin = row
            g.token_hash = th
            _touch_session(th)
    return g.admin


def _touch_session(th, tour_id=False):
    """Upiši zadnju aktivnost sesije (najviše jednom u 30 s, osim kad se mijenja tura)."""
    t = now()
    con = db()
    if tour_id is not False:
        con.execute('UPDATE sessions SET last_seen = ?, last_tour_id = ? WHERE token_hash = ?', (t, tour_id, th))
    else:
        con.execute('UPDATE sessions SET last_seen = ? WHERE token_hash = ? AND (last_seen IS NULL OR last_seen < ?)',
                    (t, th, t - 30))
    con.commit()


def create_session(admin_id, remember):
    tok = secrets.token_urlsafe(32)
    t = now()
    life = SESSION_LONG if remember else SESSION_SHORT
    con = db()
    con.execute('DELETE FROM sessions WHERE expires_at <= ?', (t,))
    con.execute('INSERT INTO sessions (token_hash, admin_id, created_at, expires_at, ip, user_agent, last_seen) '
                'VALUES (?,?,?,?,?,?,?)',
                (sha256(tok), admin_id, t, t + life, client_ip(),
                 (request.headers.get('User-Agent') or '')[:300], t))
    con.commit()
    return tok, life


def set_session_cookie(resp, tok, life, remember):
    resp.set_cookie(COOKIE_NAME, tok,
                    max_age=life if remember else None,
                    path=PREFIX, httponly=True, secure=is_https(), samesite='Lax')


def clear_session_cookie(resp):
    resp.set_cookie(COOKIE_NAME, '', expires=0, max_age=0, path=PREFIX,
                    httponly=True, secure=is_https(), samesite='Lax')


def api_login_required(fn):
    @wraps(fn)
    def wrapper(*a, **kw):
        if not current_admin():
            return err('Niste prijavljeni.', 401)
        return fn(*a, **kw)
    return wrapper


def page_login_required(fn):
    @wraps(fn)
    def wrapper(*a, **kw):
        if not current_admin():
            return redirect(PREFIX + '/login')
        return fn(*a, **kw)
    return wrapper


# ─────────────────────────── ZAŠTITA ───────────────────────────
@app.before_request
def _old_domain_redirect():
    """krinikon.me/virtuelna_tura/… i www.3dtour.me/… → https://3dtour.me/virtuelna_tura/… (ista stranica)."""
    host = (request.headers.get('X-Forwarded-Host') or request.host or '').split(',')[0].split(':')[0].strip().lower()
    if host in OLD_HOSTS and request.method in ('GET', 'HEAD'):
        qs = request.query_string.decode('latin-1')
        return redirect('https://' + PUBLIC_HOST + request.path + ('?' + qs if qs else ''), 302)


@app.before_request
def _csrf_guard():
    if request.method in ('POST', 'PUT', 'PATCH', 'DELETE') and request.path.startswith(PREFIX + '/api/'):
        if request.headers.get('X-Tura') != '1':
            return err('Nedozvoljen zahtjev.', 403)


@app.errorhandler(413)
def _too_large(e):
    return err('Fajl je veći od %d MB. Izvezite ga kao JPG (ili smanjite) pa pokušajte ponovo.' % MAX_UPLOAD_MB, 413)


@app.after_request
def _headers(resp):
    resp.headers['X-Content-Type-Options'] = 'nosniff'
    resp.headers['Referrer-Policy'] = 'same-origin'
    ct = resp.headers.get('Content-Type', '')
    public = request.path.startswith(PREFIX + '/t/')
    if public:
        # Javna tura: smije se ugraditi bilo gdje (iframe) — zato NEMA X-Frame-Options ni frame-ancestors.
        # ('frame-ancestors *' bi blokirao stranicu otvorenu sa diska (file://), pa ga namjerno ne šaljemo.)
        resp.headers.pop('X-Frame-Options', None)
        resp.headers['Referrer-Policy'] = 'strict-origin-when-cross-origin'
        if '/m/' in request.path:
            resp.headers['Cache-Control'] = 'public, max-age=604800'
        else:
            resp.headers['Cache-Control'] = 'no-store'
    elif ct.startswith('text/html') or ct.startswith('application/json'):
        resp.headers['Cache-Control'] = 'no-store'
        resp.headers['X-Frame-Options'] = 'SAMEORIGIN'
    elif request.path.startswith(PREFIX + '/static/'):
        resp.headers['Cache-Control'] = 'no-cache'
    elif request.path.startswith(PREFIX + '/media/'):
        resp.headers['Cache-Control'] = 'private, max-age=86400'
    return resp


def failures_left(ip):
    t = now()
    con = db()
    last_ok = con.execute('SELECT MAX(ts) FROM login_log WHERE ip = ? AND ok = 1', (ip,)).fetchone()[0] or 0
    since = max(t - FAIL_WINDOW, last_ok)
    rows = con.execute('SELECT ts FROM login_log WHERE ip = ? AND ok = 0 AND ts > ? ORDER BY ts',
                       (ip, since)).fetchall()
    n = len(rows)
    if n >= MAX_FAIL:
        wait = rows[n - MAX_FAIL]['ts'] + FAIL_WINDOW - t
        return 0, max(wait, 1)
    return MAX_FAIL - n, 0


# ─────────────────────────── STRANICE ───────────────────────────
def page_ctx(**extra):
    ctx = {'prefix': PREFIX, 'app_name': APP_NAME, 'brand': BRAND, 'ver': ASSET_VER}
    me = current_admin()
    if me:
        ctx['me_name'] = me['name'] or me['username']
        ctx['me_username'] = me['username']
    ctx.update(extra)
    return ctx


@app.route(PREFIX)
def root_noslash():
    return redirect(PREFIX + '/')


@app.route(PREFIX + '/')
def home():
    return redirect(PREFIX + ('/panel' if current_admin() else '/login'))


@app.route(PREFIX + '/login')
def login_page():
    if current_admin():
        return redirect(PREFIX + '/panel')
    return render_template('login.html', **page_ctx())


@app.route(PREFIX + '/panel')
@page_login_required
def panel_page():
    _touch_session(g.token_hash, None)
    return render_template('panel.html', **page_ctx())


@app.route(PREFIX + '/panel/tura/<int:tid>')
@page_login_required
def tour_page(tid):
    if not db().execute('SELECT 1 FROM tours WHERE id = ?', (tid,)).fetchone():
        return redirect(PREFIX + '/panel#ture')
    _touch_session(g.token_hash, tid)
    return render_template('tura.html', **page_ctx(tour_id=tid, maps_key=kv_get('google_maps_key', '')))


@app.route(PREFIX + '/panel/tura/<int:tid>/scena/<int:sid>')
@page_login_required
def scene_page(tid, sid):
    s = db().execute('SELECT id FROM scenes WHERE id = ? AND tour_id = ?', (sid, tid)).fetchone()
    if not s:
        return redirect(PREFIX + '/panel/tura/%d' % tid)
    _touch_session(g.token_hash, tid)
    return render_template('scena.html', **page_ctx(tour_id=tid, scene_id=sid))


@app.route(PREFIX + '/health')
def health():
    return jsonify(ok=True, app='tura', faza=4)


# ─────────────────────────── API: PRIJAVA ───────────────────────────
@app.route(PREFIX + '/api/login', methods=['POST'])
def api_login():
    d = json_body()
    username = norm_username(d.get('username'))
    password = d.get('password') or ''
    remember = bool(d.get('remember'))
    ip = client_ip()

    left, wait = failures_left(ip)
    if wait:
        mins = (wait + 59) // 60
        return err('Previše pogrešnih pokušaja. Pokušajte ponovo za %d min.' % mins, 429, wait=wait)

    con = db()
    row = con.execute('SELECT * FROM admins WHERE username = ?', (username,)).fetchone() if username else None
    ok = check_password_hash(row['password_hash'] if row else _DUMMY_HASH, password) and row is not None

    con.execute('INSERT INTO login_log (ts, ip, username, admin_id, ok, ua, country) VALUES (?,?,?,?,?,?,?)',
                (now(), ip, username[:64], row['id'] if (row and ok) else None, 1 if ok else 0,
                 (request.headers.get('User-Agent') or '')[:300], client_country()))
    con.commit()

    if not ok:
        left -= 1
        if left <= 0:
            return err('Previše pogrešnih pokušaja. Pokušajte ponovo za %d min.' % (FAIL_WINDOW // 60),
                       429, wait=FAIL_WINDOW)
        msg = 'Pogrešno korisničko ime ili šifra.'
        if left <= 2:
            msg += ' Preostalo pokušaja: %d.' % left
        return err(msg, 401)

    con.execute('UPDATE admins SET last_login = ? WHERE id = ?', (now(), row['id']))
    con.commit()
    tok, life = create_session(row['id'], remember)
    resp = make_response(jsonify(ok=True))
    set_session_cookie(resp, tok, life, remember)
    return resp


@app.route(PREFIX + '/api/logout', methods=['POST'])
def api_logout():
    if current_admin() and g.token_hash:
        db().execute('DELETE FROM sessions WHERE token_hash = ?', (g.token_hash,))
        db().commit()
    resp = make_response(jsonify(ok=True))
    clear_session_cookie(resp)
    return resp


@app.route(PREFIX + '/api/me')
@api_login_required
def api_me():
    return jsonify(ok=True, me=admin_public(current_admin(), current_admin()['id']))


@app.route(PREFIX + '/api/me/password', methods=['PUT'])
@api_login_required
def api_me_password():
    me = current_admin()
    d = json_body()
    if not check_password_hash(me['password_hash'], d.get('current') or ''):
        return err('Trenutna šifra nije tačna.', 400)
    new = d.get('new') or ''
    e = check_new_password(new)
    if e:
        return err(e)
    con = db()
    con.execute('UPDATE admins SET password_hash = ? WHERE id = ?', (generate_password_hash(new), me['id']))
    con.execute('DELETE FROM sessions WHERE admin_id = ? AND token_hash != ?', (me['id'], g.token_hash))
    audit('my_password', 'Promijenio svoju šifru')
    con.commit()
    return jsonify(ok=True)


# ─────────────────────────── API: ADMINI ───────────────────────────
@app.route(PREFIX + '/api/admins')
@api_login_required
def api_admins():
    me_id = current_admin()['id']
    rows = db().execute(
        'SELECT a.*, c.name AS cb_name, c.username AS cb_username '
        'FROM admins a LEFT JOIN admins c ON c.id = a.created_by ORDER BY a.id').fetchall()
    out = []
    for r in rows:
        x = admin_public(r, me_id)
        x['created_by'] = (r['cb_name'] or r['cb_username']) if (r['cb_name'] or r['cb_username']) else None
        out.append(x)
    return jsonify(ok=True, admins=out)


@app.route(PREFIX + '/api/admins', methods=['POST'])
@api_login_required
def api_admin_create():
    d = json_body()
    username = norm_username(d.get('username'))
    name = clean_text(d.get('name'), 80)
    password = d.get('password') or ''
    if not USERNAME_RE.match(username):
        return err('Korisničko ime: 3–32 znaka, samo mala slova, brojevi i . _ -')
    if not name:
        return err('Upišite ime.')
    e = check_new_password(password)
    if e:
        return err(e)
    con = db()
    try:
        cur = con.execute('INSERT INTO admins (username, name, password_hash, created_at, created_by) '
                          'VALUES (?,?,?,?,?)',
                          (username, name, generate_password_hash(password), now(), current_admin()['id']))
    except sqlite3.IntegrityError:
        return err('Korisničko ime "%s" je zauzeto.' % username, 409)
    audit('admin_create', 'Dodao admina %s (%s)' % (name, username))
    con.commit()
    return jsonify(ok=True, id=cur.lastrowid)


def _admin_label(aid):
    r = db().execute('SELECT name, username FROM admins WHERE id = ?', (aid,)).fetchone()
    return ('%s (%s)' % (r['name'] or r['username'], r['username'])) if r else None


@app.route(PREFIX + '/api/admins/<int:aid>', methods=['PUT'])
@api_login_required
def api_admin_rename(aid):
    name = clean_text(json_body().get('name'), 80)
    if not name:
        return err('Upišite ime.')
    old = _admin_label(aid)
    if not old:
        return err('Admin ne postoji.', 404)
    con = db()
    con.execute('UPDATE admins SET name = ? WHERE id = ?', (name, aid))
    audit('admin_rename', 'Promijenio ime: %s → %s' % (old, name))
    con.commit()
    return jsonify(ok=True)


@app.route(PREFIX + '/api/admins/<int:aid>/password', methods=['PUT'])
@api_login_required
def api_admin_password(aid):
    if aid == current_admin()['id']:
        return err('Svoju šifru mijenjate u "Moja šifra".')
    pw = json_body().get('password') or ''
    e = check_new_password(pw)
    if e:
        return err(e)
    label = _admin_label(aid)
    if not label:
        return err('Admin ne postoji.', 404)
    con = db()
    con.execute('UPDATE admins SET password_hash = ? WHERE id = ?', (generate_password_hash(pw), aid))
    con.execute('DELETE FROM sessions WHERE admin_id = ?', (aid,))
    audit('admin_password', 'Postavio novu šifru za %s' % label)
    con.commit()
    return jsonify(ok=True)


@app.route(PREFIX + '/api/admins/<int:aid>', methods=['DELETE'])
@api_login_required
def api_admin_delete(aid):
    if aid == current_admin()['id']:
        return err('Ne možete obrisati sami sebe.')
    label = _admin_label(aid)
    if not label:
        return err('Admin ne postoji.', 404)
    con = db()
    if con.execute('SELECT COUNT(*) FROM admins').fetchone()[0] <= 1:
        return err('Ne može se obrisati zadnji admin.')
    con.execute('DELETE FROM sessions WHERE admin_id = ?', (aid,))
    con.execute('UPDATE admins SET created_by = NULL WHERE created_by = ?', (aid,))
    moved = con.execute('UPDATE tours SET owner_id = ? WHERE owner_id = ?', (current_admin()['id'], aid)).rowcount
    con.execute('DELETE FROM admins WHERE id = ?', (aid,))
    audit('admin_delete', 'Obrisao admina %s%s' % (label, (' — njegove ture (%d) prebačene su na %s' % (
        moved, _admin_label(current_admin()['id']))) if moved else ''))
    con.commit()
    return jsonify(ok=True)


# ─────────────────────────── SLIKE: OBRADA ───────────────────────────
def tour_dir(tid):
    return os.path.join(TOURS_DIR, str(int(tid)))


def media_url(tid, rel):
    return '%s/media/%d/%s' % (PREFIX, tid, rel)


def file_ext(name):
    return (name.rsplit('.', 1)[-1] if '.' in (name or '') else '').lower()


def default_scene_name(filename, n):
    """'dnevna_soba.jpg' -> 'Dnevna soba';  'IMG_20261023_143012_00_123.jpg' -> 'Panorama N'."""
    stem = os.path.splitext(os.path.basename(filename or ''))[0]
    if (not stem or re.match(r'^(img|vid|pano|dji|insp|insta|r00|pxl|dsc|gs|photo|image)[-_ ]?\d', stem, re.I)
            or sum(c.isdigit() for c in stem) > len(stem) / 2):
        return 'Panorama %d' % n
    s = re.sub(r'[_\-.]+', ' ', stem).strip()
    s = re.sub(r'\s+', ' ', s)[:80]
    return (s[0].upper() + s[1:]) if s else 'Panorama %d' % n


def _save_jpeg(im, path, q):
    im.save(path, 'JPEG', quality=q, subsampling=0 if q >= 88 else 2)


def process_pano(src, out_dir):
    """Napravi web.jpg (≤8192), mob.jpg (≤4096), thumb.jpg (512×256), card.jpg (640×400).
    Vraća (širina, visina) originala. Baca UserError ako slika nije 360."""
    try:
        im = Image.open(src)
        im.size  # noqa
    except Image.DecompressionBombError:
        raise UserError('Slika je prevelika (više od %d megapiksela).' % PANO_MAX_MP)
    except Exception:
        raise UserError('Fajl nije slika koju server može da pročita.')
    with im:
        w, h = im.size
        if w * h > PANO_MAX_MP * 1_000_000:
            raise UserError('Slika je prevelika: %d MP (najviše %d MP).' % (w * h // 1_000_000, PANO_MAX_MP))
        ratio = w / float(h)
        if not (1.97 <= ratio <= 2.03):
            raise UserError('Slika nije 360° panorama: odnos strana mora biti 2:1, a ova je %d×%d.' % (w, h))
        if w < PANO_MIN_W:
            raise UserError('Panorama je premala (%d×%d). Najmanje %d px širine.' % (w, h, PANO_MIN_W))
        web_w = min(w, PANO_WEB)
        if im.format == 'JPEG':
            im.draft('RGB', (web_w, web_w // 2))     # brže čitanje velikih JPG-ova
        im = im.convert('RGB')
        web = im.resize((web_w, web_w // 2), Image.LANCZOS) if im.size != (web_w, web_w // 2) else im
    _save_jpeg(web, os.path.join(out_dir, 'web.jpg'), 88)
    mob_w = min(web_w, PANO_MOB)
    mob = web.resize((mob_w, mob_w // 2), Image.LANCZOS) if mob_w != web_w else web
    _save_jpeg(mob, os.path.join(out_dir, 'mob.jpg'), 85)
    mob.resize((512, 256), Image.LANCZOS).save(os.path.join(out_dir, 'thumb.jpg'), 'JPEG', quality=80)
    W, H = mob.size
    # "kartica": sredina panorame (≈90° × 56°) — izgleda skoro kao obična fotka
    box = (int(W * 0.375), int(H * 0.34375), int(W * 0.625), int(H * 0.65625))
    mob.crop(box).resize((640, 400), Image.LANCZOS).save(os.path.join(out_dir, 'card.jpg'), 'JPEG', quality=82)
    return w, h


def _crop_wrap(img, x0, y0, x1, y1):
    """Isječak sa „omotavanjem“ lijevo-desno (360°) i ponavljanjem ivice gore-dolje."""
    W, H = img.size
    out = Image.new('RGB', (x1 - x0, y1 - y0))
    cy0, cy1 = max(0, y0), min(H, y1)
    x = x0
    while x < x1:                                   # horizontalno: modulo širine
        sx = x % W
        n = min(x1 - x, W - sx)
        out.paste(img.crop((sx, cy0, sx + n, cy1)), (x - x0, cy0 - y0))
        x += n
    if y0 < 0:                                      # gore: ponovi prvi red
        row = out.crop((0, cy0 - y0, x1 - x0, cy0 - y0 + 1)).resize((x1 - x0, cy0 - y0))
        out.paste(row, (0, 0))
    if y1 > H:                                      # dolje: ponovi zadnji red
        r0 = cy1 - y0 - 1
        row = out.crop((0, r0, x1 - x0, r0 + 1)).resize((x1 - x0, y1 - H))
        out.paste(row, (0, cy1 - y0))
    return out


def make_tiles(src, out_dir):
    """Puna rezolucija za zumiranje: panorama isječena na pločice full_R_C.jpg (≤4096 px).
    Vraća meta-podatke (dict) ili None ako slika nije veća od web verzije."""
    with Image.open(src) as im:
        w, h = im.size
        if w <= PANO_WEB:
            return None
        fw0 = min(w, PANO_FULL_MAX)
        if im.format == 'JPEG':
            im.draft('RGB', (fw0, fw0 // 2))          # velike JPG-ove čita odmah umanjene (1/2, 1/4…) — brže, manje memorije
        im = im.convert('RGB') if im.mode != 'RGB' else im
        cols = -(-fw0 // TILE_MAX)
        tw = max(4, int(round(fw0 / float(cols) / 4.0)) * 4)
        FW = cols * tw
        FH = FW // 2
        rows = -(-FH // TILE_MAX)
        while FH % rows:
            rows += 1
        th = FH // rows
        full = im.resize((FW, FH), Image.LANCZOS) if (FW, FH) != im.size else im
    for f in os.listdir(out_dir):
        if f.startswith('full_'):
            os.remove(os.path.join(out_dir, f))
    P = TILE_PAD
    for r in range(rows):
        for c in range(cols):
            t = _crop_wrap(full, c * tw - P, r * th - P, (c + 1) * tw + P, (r + 1) * th + P)
            _save_jpeg(t, os.path.join(out_dir, 'full_%d_%d.jpg' % (r, c)), 90)
    return {'cols': cols, 'rows': rows, 'tw': tw, 'th': th, 'pad': P, 'w': FW, 'h': FH}


def full_json(s, base):
    """Opis pločica za prikazivač (base = URL foldera panorame, sa '/' na kraju)."""
    try:
        m = json.loads(s['full']) if s['full'] else None
    except (ValueError, TypeError):
        m = None
    if not m:
        return None
    m = dict(m)
    m['urls'] = [base + 'full_%d_%d.jpg' % (r, c) for r in range(m['rows']) for c in range(m['cols'])]
    return m


# ─────────────────────────── PLOČICE PO NIVOIMA (brzo učitavanje, 08.12.2026) ───────────────────────────
# Panorama se iseče na pločice 512 px u više nivoa (2048, 4096, 8192 … do pune širine originala) + mala slika
# 1024 px (p.jpg). Prikazivač prvo učita malu sliku, pa samo pločice dijela koji se gleda — u oštrini koju
# ekran traži. Fajlovi:  <panorama>/mr/p.jpg  i  <panorama>/mr/<nivo 1..N>/<red>_<kolona>.jpg  (514 px, 1 px preklopa).
# Prave se u pozadini (jedan po jedan), posle uploada sami, a za postojeće ture dugmetom „Pločice“ u editoru.
MR_TILE = 512
MR_PAD = 1
MR_PREVIEW = 1024
MR_MAX = 65536                    # 09.12.2026: bilo 16384 — sad do pune širine (dron tele 50k → 2048…32768, 50176)
MR_VER = 1


def mr_levels(w):
    """Širine nivoa: 2048, 4096, 8192 … i na kraju puna širina (zaokružena na 1024, najviše MR_MAX)."""
    top = min(MR_MAX, max(2048, int(round(w / 1024.0)) * 1024))
    lv, x = [], 2048
    while x < top:
        lv.append(x)
        x *= 2
    lv.append(top)
    return lv


def _mr_level_bands(im, W, d):
    """Jedan nivo pločica direktno iz originala, u trakama (red po red pločica) — ne pravi cijelu sliku nivoa u memoriji.
    Za ogromne panorame (09.12.2026: dron 50588×25294 = 1280 MP) — memorija ≈ samo original."""
    T, P = MR_TILE, MR_PAD
    sw, sh = im.size
    H = W // 2
    k = sh / float(H)                                # koliko piksela originala na piksel nivoa (vertikalno)
    for r in range(H // T):
        y0, y1 = max(0, r * T - P), min(H, (r + 1) * T + P)
        band = im.resize((W, y1 - y0), Image.LANCZOS, box=(0, y0 * k, sw, y1 * k))
        for c in range(W // T):
            t = _crop_wrap(band, c * T - P, r * T - P - y0, (c + 1) * T + P, (r + 1) * T + P - y0)
            t.save(os.path.join(d, '%d_%d.jpg' % (r, c)), 'JPEG', quality=84)
        del band


def make_mr(src, out_dir):
    """Napravi mr/ (nivoe pločica) od originala. Stari mr/ se zamijeni tek kad je novi potpun.
    Nivoi šireg od 8192 px se prave u trakama direktno iz originala; manji iz jedne slike od 8192 px."""
    tmp, final = os.path.join(out_dir, 'mr.tmp'), os.path.join(out_dir, 'mr')
    shutil.rmtree(tmp, ignore_errors=True)
    os.mkdir(tmp)
    T, P = MR_TILE, MR_PAD
    try:
        with Image.open(src) as im0:
            levels = mr_levels(im0.size[0])
            big = [i for i, W in enumerate(levels) if W > 8192]
            top = levels[-1]
            if im0.format == 'JPEG':
                im0.draft('RGB', (top, top // 2))     # original veći od 2× vrha → čitaj odmah umanjeno
            im = im0.convert('RGB') if im0.mode != 'RGB' else im0
            im.load()
            for i in big:
                d = os.path.join(tmp, str(i + 1))
                os.mkdir(d)                          # mkdir (ne makedirs): ako je panorama obrisana usred posla — greška, ne novi folder
                _mr_level_bands(im, levels[i], d)
            small = [i for i in range(len(levels)) if i not in big]
            sw = levels[small[-1]] if small else 8192
            cur = im.resize((sw, sw // 2), Image.LANCZOS) if im.size != (sw, sw // 2) else im.copy()
            if im is not im0:
                del im
        for i in sorted(small, reverse=True):
            W = levels[i]
            if cur.size[0] != W:
                cur = cur.resize((W, W // 2), Image.LANCZOS)
            d = os.path.join(tmp, str(i + 1))
            os.mkdir(d)
            cols, rows = W // T, (W // 2) // T
            for r in range(rows):
                for c in range(cols):
                    t = _crop_wrap(cur, c * T - P, r * T - P, (c + 1) * T + P, (r + 1) * T + P)
                    t.save(os.path.join(d, '%d_%d.jpg' % (r, c)), 'JPEG', quality=84)
        cur.resize((MR_PREVIEW, MR_PREVIEW // 2), Image.LANCZOS).save(os.path.join(tmp, 'p.jpg'), 'JPEG', quality=80)
        if not os.path.isfile(src):                  # panorama obrisana dok su se pravile pločice
            raise FileNotFoundError(src)
        shutil.rmtree(final, ignore_errors=True)
        os.replace(tmp, final)
    except Exception:
        shutil.rmtree(tmp, ignore_errors=True)
        if not os.path.isfile(src):                  # … i ne ostavljaj prazan folder iza nje
            try:
                os.rmdir(out_dir)
            except OSError:
                pass
        raise
    return {'v': MR_VER, 'tile': MR_TILE, 'pad': MR_PAD, 'levels': levels, 'at': int(time.time())}


def _long_cache(resp):
    resp.cache_control.public = True
    resp.cache_control.max_age = 31536000
    return resp


def mr_json(s, base):
    """Opis pločica za prikazivač (base = URL foldera panorame sa '/' na kraju) ili None."""
    m = _jload(s['mr']) if s['mr'] else None
    if not m or m.get('v') != MR_VER:
        return None
    return {'base': base + 'mr/', 'levels': m['levels'], 'tile': m['tile'], 'pad': m['pad'], 'at': m.get('at', 0)}


# red poslova (u memoriji; jedan radnik — da server ne uspori)
MR_Q = []
MR_STATE = {}                     # scene_id → 'queued' | 'working' | 'error'
MR_ERR = {}                       # scene_id → poruka greške
MR_LOCK = threading.Lock()
MR_WORKER = [None]


def mr_enqueue(sids):
    with MR_LOCK:
        for sid in sids:
            if MR_STATE.get(sid) in ('queued', 'working'):
                continue
            MR_Q.append(sid)
            MR_STATE[sid] = 'queued'
            MR_ERR.pop(sid, None)
        w = MR_WORKER[0]
        if MR_Q and (w is None or not w.is_alive()):
            MR_WORKER[0] = threading.Thread(target=mr_worker, daemon=True)
            MR_WORKER[0].start()


def mr_worker():
    try:                                            # ovaj posao ima manju prednost od ostatka servera
        os.setpriority(os.PRIO_PROCESS, threading.get_native_id(), 10)
    except Exception:
        pass
    while True:
        with MR_LOCK:
            if not MR_Q:
                MR_WORKER[0] = None
                return
            sid = MR_Q.pop(0)
            MR_STATE[sid] = 'working'
        con = None
        try:
            con = connect()
            s = con.execute('SELECT * FROM scenes WHERE id = ?', (sid,)).fetchone()
            if not s:
                with MR_LOCK:
                    MR_STATE.pop(sid, None)
                continue
            d = os.path.join(tour_dir(s['tour_id']), s['dir'])
            src = os.path.join(d, s['orig_file']) if s['orig_file'] else None
            if not src or not os.path.isfile(src):
                src = os.path.join(d, 'web.jpg')      # nema originala → bar od web verzije
            if not os.path.isfile(src):
                raise IOError('nema slike panorame')
            m = make_mr(src, d)
            con.execute('UPDATE scenes SET mr = ? WHERE id = ?', (json.dumps(m), sid))
            con.commit()
            with MR_LOCK:
                MR_STATE.pop(sid, None)
        except Exception as e:
            app.logger.exception('pločice (mr) za panoramu %s', sid)
            with MR_LOCK:
                MR_STATE[sid] = 'error'
                MR_ERR[sid] = '%s' % (e,) or type(e).__name__
        finally:
            if con is not None:
                con.close()


def _mr_status(tid):
    con = db()
    rows = con.execute('SELECT s.id, s.name, s.mr, s.width, f.name AS floor FROM scenes s LEFT JOIN floors f ON f.id = s.floor_id '
                       'WHERE s.tour_id = ? ORDER BY f.sort, f.id, s.sort, s.id', (tid,)).fetchall()
    out, done, busy = [], 0, 0
    with MR_LOCK:
        order = {sid: i for i, sid in enumerate(MR_Q)}
        for r in rows:
            st = MR_STATE.get(r['id'])
            m = _jload(r['mr']) if r['mr'] else None
            ok = bool(m and m.get('v') == MR_VER)
            if st in ('queued', 'working'):
                busy += 1
            elif ok:
                done += 1
            out.append({'id': r['id'], 'name': r['name'], 'floor': r['floor'], 'has': ok,
                        'state': st or ('done' if ok else 'none'), 'err': MR_ERR.get(r['id']) if st == 'error' else None,
                        'levels': len(m['levels']) if ok else 0, 'top': m['levels'][-1] if ok else None,
                        'pos': order.get(r['id'])})
    return {'ok': True, 'scenes': out, 'done': done, 'total': len(rows), 'busy': busy}


# ─────────────────────────── PREUZIMANJE ORIGINALA (08.12.2026) ───────────────────────────
# Svaki admin može preuzeti originale svih panorama bilo koje ture (bez obzira u čijem je tabu) kao jedan ZIP.
# Slike se ne sažimaju (ZIP_STORED) i šalju se odmah, dio po dio — server ne pravi privremeni fajl.
_BAD_FN = re.compile(r'[\\/:*?"<>|\x00-\x1f]+')


def _safe_fn(x, default='panorama'):
    x = _BAD_FN.sub(' ', (x or '').strip()).strip(' .')
    return re.sub(r'\s+', ' ', x)[:120] or default


class _ZipSink:
    """Fajl-objekat bez seek-a: zipfile u njega piše, a mi odmah šaljemo ono što se skupilo."""
    def __init__(self):
        self.buf, self.pos = [], 0

    def write(self, b):
        b = bytes(b)
        self.buf.append(b)
        self.pos += len(b)
        return len(b)

    def tell(self):
        return self.pos

    def flush(self):
        pass

    def take(self):
        out = b''.join(self.buf)
        self.buf = []
        return out


def _originals_list(tid):
    con = db()
    floors = con.execute('SELECT id, name FROM floors WHERE tour_id = ? ORDER BY sort, id', (tid,)).fetchall()
    multi = len(floors) > 1
    items, notes, total = [], [], 0
    for fi, f in enumerate(floors):
        rows = con.execute('SELECT * FROM scenes WHERE floor_id = ? ORDER BY sort, id', (f['id'],)).fetchall()
        folder = ('%02d %s/' % (fi + 1, _safe_fn(f['name'], 'Etaža'))) if multi else ''
        for i, s in enumerate(rows):
            d = os.path.join(tour_dir(tid), s['dir'])
            src = os.path.join(d, s['orig_file']) if s['orig_file'] else None
            if not src or not os.path.isfile(src):
                src = os.path.join(d, 'web.jpg')
                if not os.path.isfile(src):
                    notes.append('%s — nema slike na serveru' % (s['name'],))
                    continue
                notes.append('%s — original ne postoji, poslata je web verzija (do 8192 px)' % (s['name'],))
            ext = os.path.splitext(src)[1].lower() or '.jpg'
            name = '%s%02d %s%s' % (folder, i + 1, _safe_fn(s['name']), ext)
            sz = os.path.getsize(src)
            total += sz
            items.append((name, src, sz))
    return items, notes, total


@app.route(PREFIX + '/api/tours/<int:tid>/originals', methods=['GET'])
@api_login_required
def api_originals_info(tid):
    if not get_tour(tid):
        return err('Tura ne postoji.', 404)
    items, notes, total = _originals_list(tid)
    return jsonify(ok=True, n=len(items), bytes=total, notes=notes)


@app.route(PREFIX + '/api/scenes/<int:sid>/original', methods=['GET'])
@api_login_required
def api_scene_original(sid):
    """Original jedne panorame (11.12.2026: „⋯“ → Preuzmi original). Ime fajla = kako je ubačen."""
    con = db()
    s = con.execute('SELECT * FROM scenes WHERE id = ?', (sid,)).fetchone()
    if not s:
        return err('Panorama ne postoji.', 404)
    d = os.path.join(tour_dir(s['tour_id']), s['dir'])
    fn = s['orig_file'] if s['orig_file'] and os.path.isfile(os.path.join(d, s['orig_file'])) else None
    if not fn:
        if not os.path.isfile(os.path.join(d, 'web.jpg')):
            return err('Za ovu panoramu nema slike na serveru.', 404)
        fn = 'web.jpg'                                 # stare panorame bez originala → bar web verzija
    ext = os.path.splitext(fn)[1].lower() or '.jpg'
    base = os.path.splitext(s['src_name'] or '')[0] or s['name']
    name = _safe_fn(base, 'panorama') + ('' if fn != 'web.jpg' else ' (web)') + ext
    sz = os.path.getsize(os.path.join(d, fn))
    audit('scene_download', 'Preuzeo original panorame „%s“ (%.0f MB) — tura „%s“' % (s['name'], sz / 1048576.0, get_tour(s['tour_id'])['name']))
    con.commit()
    resp = send_from_directory(d, fn, as_attachment=True, download_name=name, max_age=0)
    resp.headers['Cache-Control'] = 'private, no-store'
    return resp


@app.route(PREFIX + '/api/tours/<int:tid>/originals.zip', methods=['GET'])
@api_login_required
def api_originals_zip(tid):
    t = get_tour(tid)
    if not t:
        return err('Tura ne postoji.', 404)
    items, notes, total = _originals_list(tid)
    if not items:
        return err('Ova tura nema panorama.', 404)
    audit('tour_download', 'Preuzeo originale (%d panorama, %.0f MB) — tura „%s“' % (len(items), total / 1048576.0, t['name']))
    db().commit()
    zname = '%s - originali.zip' % _safe_fn(t['name'], 'tura')

    def gen():
        sink = _ZipSink()
        zf = zipfile.ZipFile(sink, 'w', zipfile.ZIP_STORED, allowZip64=True)
        for name, src, sz in items:
            zi = zipfile.ZipInfo(name, date_time=time.localtime(os.path.getmtime(src))[:6])
            zi.compress_type = zipfile.ZIP_STORED
            with open(src, 'rb') as fh, zf.open(zi, 'w', force_zip64=True) as dst:
                while True:
                    chunk = fh.read(1048576)
                    if not chunk:
                        break
                    dst.write(chunk)
                    yield sink.take()
            yield sink.take()
        if notes:
            zf.writestr('napomena.txt', 'Napomena uz originale ture „%s“:\r\n\r\n%s\r\n' % (t['name'], '\r\n'.join(notes)))
        zf.close()
        yield sink.take()

    ascii_name = zname.encode('ascii', 'ignore').decode() or 'originali.zip'
    resp = Response(gen(), mimetype='application/zip')
    resp.headers['Content-Disposition'] = "attachment; filename=\"%s\"; filename*=UTF-8''%s" % (
        ascii_name.replace('"', ''), urllib.parse.quote(zname))
    resp.headers['Cache-Control'] = 'no-store'
    resp.headers['X-Accel-Buffering'] = 'no'
    return resp


@app.route(PREFIX + '/api/tours/<int:tid>/tiles', methods=['GET'])
@api_login_required
def api_tiles_get(tid):
    if not get_tour(tid):
        return err('Tura ne postoji.', 404)
    return jsonify(_mr_status(tid))


@app.route(PREFIX + '/api/tours/<int:tid>/tiles', methods=['POST'])
@api_login_required
def api_tiles_make(tid):
    t = get_tour(tid)
    if not t:
        return err('Tura ne postoji.', 404)
    d = request.get_json(silent=True) or {}
    redo = bool(d.get('redo'))
    only = d.get('scene_id')
    rows = db().execute('SELECT id, mr FROM scenes WHERE tour_id = ? ORDER BY sort, id', (tid,)).fetchall()
    todo = []
    for r in rows:
        if only is not None and r['id'] != only:
            continue
        m = _jload(r['mr']) if r['mr'] else None
        if redo or only is not None or not (m and m.get('v') == MR_VER):
            todo.append(r['id'])
    if todo:
        mr_enqueue(todo)
        audit('tiles', 'Pokrenuo pravljenje pločica (brzo učitavanje) za %d panorama — tura „%s“' % (len(todo), t['name']))
        db().commit()
    st = _mr_status(tid)
    st['queued'] = len(todo)
    return jsonify(st)


def _pdf_page_size_72(src):
    """Veličina prve strane PDF-a u pikselima pri 72 DPI (= tačke)."""
    try:
        from osgeo import gdal
        gdal.UseExceptions()
        gdal.SetConfigOption('GDAL_PDF_DPI', '72')
        ds = gdal.Open(src)
        try:
            return ds.RasterXSize, ds.RasterYSize
        finally:
            ds = None
            gdal.SetConfigOption('GDAL_PDF_DPI', None)
    except ImportError:
        out = subprocess.run(['gdalinfo', '--config', 'GDAL_PDF_DPI', '72', src],
                             capture_output=True, text=True, timeout=60).stdout
        m = re.search(r'Size is (\d+), (\d+)', out)
        if not m:
            raise RuntimeError('gdalinfo nije pročitao PDF')
        return int(m.group(1)), int(m.group(2))


def pdf_to_png(src, dst):
    """Prva strana PDF-a -> PNG, duža strana ≈ PLAN_MAX px (GDAL, već postoji na serveru)."""
    try:
        w72, h72 = _pdf_page_size_72(src)
    except Exception:
        raise UserError('PDF se ne može pročitati (oštećen, zaključan šifrom ili prazan).')
    dpi = int(72.0 * PLAN_MAX / max(w72, h72, 1))
    dpi = max(50, min(dpi, 600))
    try:
        try:
            from osgeo import gdal
            gdal.UseExceptions()
            gdal.SetConfigOption('GDAL_PDF_DPI', str(dpi))
            try:
                ds = gdal.Open(src)
                gdal.Translate(dst, ds, format='PNG')
                ds = None
            finally:
                gdal.SetConfigOption('GDAL_PDF_DPI', None)
        except ImportError:
            r = subprocess.run(['gdal_translate', '-q', '--config', 'GDAL_PDF_DPI', str(dpi),
                                '-of', 'PNG', src, dst], capture_output=True, text=True, timeout=180)
            if r.returncode != 0:
                raise RuntimeError(r.stderr)
    except UserError:
        raise
    except Exception:
        raise UserError('PDF se ne može pretvoriti u sliku.')
    if not os.path.exists(dst):
        raise UserError('PDF se ne može pretvoriti u sliku.')


def process_plan(src, ext, out_dir, base_name):
    """Tlocrt (PDF/JPG/PNG/WEBP) -> PNG ili JPG, duža strana ≤ PLAN_MAX. Vraća (ime_fajla, w, h)."""
    work = tempfile.mkdtemp(prefix='.plan-', dir=out_dir)
    try:
        img_path = src
        if ext == 'pdf':
            img_path = os.path.join(work, 'page.png')
            pdf_to_png(src, img_path)
        try:
            im = Image.open(img_path)
            im.load()
        except Exception:
            raise UserError('Tlocrt nije slika koju server može da pročita.')
        im = ImageOps.exif_transpose(im)
        if im.mode in ('RGBA', 'LA', 'P', 'PA'):
            im = im.convert('RGBA')
            bg = Image.new('RGB', im.size, (255, 255, 255))     # providno -> bijelo
            bg.paste(im, mask=im.split()[-1])
            im = bg
        else:
            im = im.convert('RGB')
        if max(im.size) > PLAN_MAX:
            im.thumbnail((PLAN_MAX, PLAN_MAX), Image.LANCZOS)
        if ext in ('jpg', 'jpeg'):
            name = base_name + '.jpg'
            im.save(os.path.join(out_dir, name), 'JPEG', quality=90)
        else:
            name = base_name + '.png'                                # crteži: oštre linije
            im.save(os.path.join(out_dir, name), 'PNG', compress_level=6)
        return name, im.size[0], im.size[1]
    finally:
        shutil.rmtree(work, ignore_errors=True)


def save_upload(fs, folder):
    """Snimi upload u privremeni fajl u folderu ture. Vraća (putanja, veličina, ext)."""
    if not fs or not fs.filename:
        raise UserError('Nije izabran fajl.')
    ext = file_ext(fs.filename)
    os.makedirs(folder, exist_ok=True)
    fd, tmp = tempfile.mkstemp(prefix='.up-', suffix='.' + (ext or 'bin'), dir=folder)
    os.close(fd)
    fs.save(tmp)
    return tmp, os.path.getsize(tmp), ext


# ─────────────────────────── TURE: POMOĆNO ───────────────────────────
def get_tour(tid):
    return db().execute('SELECT * FROM tours WHERE id = ?', (tid,)).fetchone()


def touch_tour(tid):
    db().execute('UPDATE tours SET updated_at = ? WHERE id = ?', (now(), tid))


def new_code():
    con = db()
    while True:
        c = secrets.token_urlsafe(6).replace('-', 'x').replace('_', 'z').lower()[:8]
        if not con.execute('SELECT 1 FROM tours WHERE code = ?', (c,)).fetchone() and \
                not con.execute('SELECT 1 FROM tour_links WHERE code = ?', (c,)).fetchone():
            return c


def public_base():
    """https://3dtour.me/virtuelna_tura — osnova svih javnih linkova."""
    return 'https://' + PUBLIC_HOST + PREFIX


def tour_links_json(t):
    """Sve važeće javne adrese ture: glavna + dodatne, sa brojem posjeta preko svake."""
    con = db()
    cnt = {r['via']: r['n'] for r in con.execute(
        'SELECT via, COUNT(*) AS n FROM visits WHERE tour_id = ? GROUP BY via', (t['id'],)).fetchall()}
    main_n = cnt.get(t['code'], 0) + cnt.get(None, 0)       # stare posjete (prije adresa) idu glavnoj
    out = [{'id': 0, 'main': True, 'code': t['code'], 'label': t['code_label'] or '',
            'url': public_base() + '/t/' + t['code'], 'visits': main_n}]
    for r in con.execute('SELECT * FROM tour_links WHERE tour_id = ? ORDER BY id', (t['id'],)).fetchall():
        out.append({'id': r['id'], 'main': False, 'code': r['code'], 'label': r['label'] or '',
                    'url': public_base() + '/t/' + r['code'], 'visits': cnt.get(r['code'], 0)})
    return out


# ─────────────── IZGLED JAVNE TURE (meni sa lijeve strane, grb, dugmad dolje) ───────────────
UI_BTNS = ('email', 'whatsapp', 'phone', 'facebook', 'instagram', 'youtube', 'web', 'booking', 'location', 'share', 'fullscreen')
UI_BTN_NEEDS = {'email': 'email', 'whatsapp': 'phone', 'phone': 'phone', 'facebook': 'url', 'instagram': 'url',
                'youtube': 'url', 'web': 'url', 'booking': 'url', 'location': 'url', 'share': None, 'fullscreen': None}
UI_DEFAULT = {
    'menu': {'on': False, 'open': True, 'theme': 'light', 'opacity': 0.9, 'shape': 'soft', 'accent': '#a57c2c',
             'mode': 'auto', 'items': []},
    'title': {'on': True},
    'bar': {'on': False, 'anim': 'hop', 'style': 'white', 'size': 'm', 'opacity': 1.0},
    'buttons': [],
    'logo': None,
    'brand': None,                               # boja brenda za premium oznake (#rrggbb) — 01.12.2026
}


def ui_get(t):
    """Izgled ture sa svim podrazumijevanim vrijednostima."""
    u = _jload(t['ui']) if t['ui'] else None
    out = json.loads(json.dumps(UI_DEFAULT))
    if isinstance(u, dict):
        for k in ('menu', 'title', 'bar'):
            if isinstance(u.get(k), dict):
                out[k].update(u[k])
        if isinstance(u.get('buttons'), list):
            out['buttons'] = u['buttons']
        out['logo'] = u.get('logo')
        if COLOR_HEX_RE.match(str(u.get('brand') or '')):
            out['brand'] = u['brand'].lower()
    return out


def _menu_items(items, tour_id, depth=0):
    """Stavke ručnog menija: [{label, scene_id, children:[...]}] — najviše 2 nivoa."""
    out = []
    if not isinstance(items, list):
        return out
    ok_ids = set(r['id'] for r in db().execute('SELECT id FROM scenes WHERE tour_id = ?', (tour_id,)))
    for x in items[:60]:
        if not isinstance(x, dict):
            continue
        label = clean_text(x.get('label'), 60)
        sid = x.get('scene_id')
        try:
            sid = int(sid) if sid not in (None, '', 0) else None
        except (TypeError, ValueError):
            sid = None
        if sid is not None and sid not in ok_ids:
            sid = None
        node = {'label': label, 'scene_id': sid}
        if depth == 0 and isinstance(x.get('children'), list):
            node['children'] = _menu_items(x['children'], tour_id, 1)
        if not label and sid is None and not node.get('children'):
            continue
        out.append(node)
    return out


def ui_clean(d, old, tour_id=None):
    """Provjeri izgled poslat iz panela (sve van liste se odbacuje)."""
    u = json.loads(json.dumps(old))
    m = d.get('menu') or {}
    if isinstance(m, dict):
        if 'on' in m: u['menu']['on'] = bool(m['on'])
        if 'open' in m: u['menu']['open'] = bool(m['open'])
        if m.get('theme') in ('light', 'dark'): u['menu']['theme'] = m['theme']
        if m.get('shape') in ('square', 'soft', 'round'): u['menu']['shape'] = m['shape']
        if 'opacity' in m:
            try:
                u['menu']['opacity'] = round(max(0.3, min(1.0, float(m['opacity']))), 2)
            except (TypeError, ValueError):
                raise UserError('Neispravna providnost menija.')
        if 'accent' in m:
            if not COLOR_HEX_RE.match(str(m['accent'] or '')):
                raise UserError('Boja naglaska mora biti oblika #rrggbb.')
            u['menu']['accent'] = m['accent']
        if m.get('mode') in ('auto', 'custom'):
            u['menu']['mode'] = m['mode']
        if 'items' in m:
            u['menu']['items'] = _menu_items(m.get('items'), tour_id)
    if 'brand' in d:                             # boja brenda (premium oznake); prazno = nema
        br = str(d.get('brand') or '').strip()
        if br and not COLOR_HEX_RE.match(br):
            raise UserError('Boja brenda mora biti oblika #rrggbb.')
        u['brand'] = br.lower() or None
    t = d.get('title') or {}
    if isinstance(t, dict) and 'on' in t:
        u['title']['on'] = bool(t['on'])
    b = d.get('bar') or {}
    if isinstance(b, dict):
        if 'on' in b: u['bar']['on'] = bool(b['on'])
        if 'anim' in b:
            an = b['anim']
            an = 'hop' if an is True else ('none' if an is False else an)
            if an not in ('hop', 'float', 'pulse', 'wiggle', 'none'):
                raise UserError('Nepoznata animacija dugmadi.')
            u['bar']['anim'] = an
        if b.get('style') in ('white', 'brand', 'glass', 'frost', 'accent', 'square', 'pill', 'dock', 'bare'):
            u['bar']['style'] = b['style']
        if b.get('size') in ('s', 'm', 'l'):
            u['bar']['size'] = b['size']
        if 'opacity' in b:
            try:
                u['bar']['opacity'] = round(max(0.3, min(1.0, float(b['opacity']))), 2)
            except (TypeError, ValueError):
                raise UserError('Neispravna providnost dugmadi.')
    if 'buttons' in d:
        btns, seen = [], set()
        for x in (d.get('buttons') or [])[:12]:
            if not isinstance(x, dict) or x.get('type') not in UI_BTNS or x['type'] in seen:
                continue
            seen.add(x['type'])
            need, v = UI_BTN_NEEDS[x['type']], str(x.get('value') or '').strip()[:300]
            if need == 'url' and v and not re.match(r'^https?://\S+$', v):
                if re.match(r'^[\w.-]+\.[a-z]{2,}(/\S*)?$', v, re.I):
                    v = 'https://' + v
                else:
                    raise UserError('Link za „%s“ mora počinjati sa https://' % x['type'])
            if need == 'email' and v and not re.match(r'^[^@\s]+@[^@\s]+\.[^@\s]+$', v):
                raise UserError('Neispravna e-mail adresa.')
            if need == 'phone' and v:
                v = re.sub(r'[^\d+]', '', v)
                if len(re.sub(r'\D', '', v)) < 6:
                    raise UserError('Neispravan broj telefona.')
            btns.append({'type': x['type'], 'on': bool(x.get('on', True)), 'value': v})
        u['buttons'] = btns
    return u


def ui_json(t, base):
    """Izgled za prikaz; base = URL foldera ture (za grb)."""
    u = ui_get(t)
    u['logo_url'] = (base + u['logo']) if u.get('logo') else None
    return u


def _jload(v):
    try:
        return json.loads(v) if v else None
    except (ValueError, TypeError):
        return None


def floor_area(f):
    return (f['area_w'] or AREA_DEF[0], f['area_h'] or AREA_DEF[1])


# ── položaj na zemlji (Google mapa) ──
EARTH_R = 6378137.0


def floor_geom(f):
    """(širina, visina, metara_po_jedinici) prikaza etaže — isto kao u editoru. None ako nema razmjere."""
    if f['plan_file']:
        if not f['mpp'] or not f['plan_w'] or not f['plan_h']:
            return None
        return float(f['plan_w']), float(f['plan_h']), float(f['mpp'])
    aw, ah = floor_area(f)
    return float(GRID_UNITS_W), float(int(GRID_UNITS_W * ah / aw + 0.5)), aw / GRID_UNITS_W


def scene_latlng(f, x, y):
    """GPS tačke plana (udio 0–1). Plan je postavljen sredinom na geo {lat,lng}, sjever = ugao od vrha plana."""
    g = _jload(f['geo']) if f['geo'] else None
    gm = floor_geom(f)
    if not g or not gm or x is None or y is None:
        return None
    w, h, m = gm
    dx, dy = (x - 0.5) * w * m, (y - 0.5) * h * m          # metri: desno, dolje (na planu)
    n = math.radians(f['north'] or 0.0)
    east = dx * math.cos(n) + dy * math.sin(n)
    north = dx * math.sin(n) - dy * math.cos(n)
    lat0 = float(g['lat'])
    lat = lat0 + math.degrees(north / EARTH_R)
    lng = float(g['lng']) + math.degrees(east / (EARTH_R * math.cos(math.radians(lat0))))
    return round(lat, 7), round(lng, 7)


def kv_get(k, default=None):
    r = db().execute('SELECT v FROM kv WHERE k = ?', (k,)).fetchone()
    return r['v'] if r and r['v'] is not None else default


def kv_set(k, v):
    db().execute('INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v', (k, v))


def floor_json(f, count=None):
    aw, ah = floor_area(f)
    return {
        'id': f['id'], 'name': f['name'], 'sort': f['sort'],
        'plan_url': media_url(f['tour_id'], f['plan_file']) if f['plan_file'] else None,
        'plan_w': f['plan_w'], 'plan_h': f['plan_h'],
        'mpp': f['mpp'], 'cal': _jload(f['cal']), 'area_w': aw, 'area_h': ah, 'origin': _jload(f['origin']),
        'north': f['north'], 'geo': _jload(f['geo']) if f['geo'] else None,
        'count': count,
    }


def scene_json(s):
    base = '%s/%s/' % (s['tour_id'], s['dir'])
    u = lambda n: '%s/media/%s%s' % (PREFIX, base, n)
    return {
        'id': s['id'], 'floor_id': s['floor_id'], 'name': s['name'],
        'x': s['x'], 'y': s['y'], 'width': s['width'], 'height': s['height'], 'bytes': s['bytes'],
        'src_name': s['src_name'], 'created_at': s['created_at'],
        'thumb': u('thumb.jpg'), 'card': u('card.jpg'), 'web': u('web.jpg'), 'mob': u('mob.jpg'),
        'view_yaw': s['view_yaw'], 'view_pitch': s['view_pitch'], 'view_fov': s['view_fov'],
        'view2_yaw': s['view2_yaw'], 'view2_pitch': s['view2_pitch'], 'view2_fov': s['view2_fov'],
        'view_lock': bool(s['view_lock']), 'turn': s['turn'] or '',
        'tilt': s['tilt'] or 0, 'roll': s['roll'] or 0, 'plan_offset': s['plan_offset'],
        'plan_src': plan_src(s), 'plan_auto': _jload(s['plan_auto']),
        'full': full_json(s, '%s/media/%s' % (PREFIX, base)),
        'mr': mr_json(s, '%s/media/%s' % (PREFIX, base)),
    }


def plan_src(s):
    """Kako je postavljen smjer na tlocrtu: 'manual' (klik na plan) ili 'auto' (sam se računa iz strelica)."""
    if s['plan_src'] in ('auto', 'manual'):
        return s['plan_src']
    return 'manual' if s['plan_offset'] is not None else 'auto'


def hotspot_json(h):
    try:
        pts = json.loads(h['points'])
    except ValueError:
        pts = []
    k = h['kind'] or 'door'
    out = {'id': h['id'], 'scene_id': h['scene_id'], 'kind': k, 'label': h['label'],
           'target_id': h['target_id'], 'arrive': h['arrive'], 'points': pts,
           'action': h['action'] or 'scene', 'gsv': h['gsv'] is None or bool(h['gsv']), 'trans': h['trans'] or ''}
    if k == 'door':
        out.update({'color': h['color'] or 'white', 'anim': h['anim'] if h['anim'] in DOOR_ANIMS else 'none',
                    'opacity': h['opacity'] if h['opacity'] is not None else 0.0,
                    'opacity_h': h['opacity_h'] if h['opacity_h'] is not None else 0.22,
                    'edge': h['edge'] or 'hover'})
    if k != 'door':
        ic = h['icon'] or ('arrow' if k == 'floor' else 'info')
        if k == 'floor' and ic not in HS_SHAPES:
            ic = 'arrow'
        out.update({'icon': ic, 'color': h['color'] or 'orange', 'size': h['size'] or 'm',
                    'url': h['url'] or '', 'info': h['info'] or '', 'label_always': bool(h['label_always']),
                    'rot': h['rot'] or 0,
                    'mount': h['mount'] or ('floor' if k == 'floor' else 'float'),
                    'scale': h['scale'] if h['scale'] else {'s': 0.75, 'm': 1.0, 'l': 1.3}.get(h['size'] or 'm', 1.0),
                    'wall': h['wall'] or 0,
                    'anim': h['anim'] or ('pulse' if (h['icon'] == 'dot' and k == 'icon') else 'none'),
                    'style': h['style'] or ('bare' if k == 'floor' else 'badge'),
                    'opacity': h['opacity'] if h['opacity'] else 1.0,
                    'sub': h['sub'] or '', 'flip': int(h['flip'] or 0), 'num': h['num'] or ''})
    return out


def tour_full(tid):
    t = get_tour(tid)
    if not t:
        return None
    con = db()
    floors = con.execute('SELECT * FROM floors WHERE tour_id = ? ORDER BY sort, id', (tid,)).fetchall()
    scenes = con.execute('SELECT * FROM scenes WHERE tour_id = ? ORDER BY sort, id', (tid,)).fetchall()
    counts = {}
    for s in scenes:
        counts[s['floor_id']] = counts.get(s['floor_id'], 0) + 1
    fmap = {f['id']: f for f in floors}
    return {
        'id': t['id'], 'name': t['name'], 'client': t['client'], 'note': t['note'],
        'code': t['code'], 'published': bool(t['published']), 'start_scene_id': t['start_scene_id'],
        'transition': t['transition'] or 'walk', 'turn': t['turn'] or 'mid', 'owner_id': t['owner_id'],
        'share': share_json(t),
        'ui': ui_json(t, '%s/media/%d/' % (PREFIX, t['id'])),
        'created_at': t['created_at'], 'updated_at': t['updated_at'],
        'floors': [floor_json(f, counts.get(f['id'], 0)) for f in floors],
        'scenes': [_with_geo(scene_json(s), fmap.get(s['floor_id']), s) for s in scenes],
        'public_path': '%s/t/%s' % (PREFIX, t['code']),
        'public_url': public_base() + '/t/' + t['code'],
        'links': tour_links_json(t),
        'hotspots': [hotspot_json(h) for h in con.execute(
            'SELECT * FROM hotspots WHERE tour_id = ? ORDER BY id', (tid,)).fetchall()],
    }


def _with_geo(sj, f, s):
    ll = scene_latlng(f, s['x'], s['y']) if f is not None else None
    sj['lat'], sj['lng'] = (ll if ll else (None, None))
    return sj


def ensure_start_scene(tid):
    """Ako tura nema (ispravnu) početnu panoramu, postavi prvu postojeću."""
    con = db()
    t = get_tour(tid)
    if t['start_scene_id'] and con.execute('SELECT 1 FROM scenes WHERE id = ? AND tour_id = ?',
                                           (t['start_scene_id'], tid)).fetchone():
        return
    first = con.execute('SELECT s.id FROM scenes s JOIN floors f ON f.id = s.floor_id '
                        'WHERE s.tour_id = ? ORDER BY f.sort, f.id, s.sort, s.id LIMIT 1', (tid,)).fetchone()
    con.execute('UPDATE tours SET start_scene_id = ? WHERE id = ?', (first['id'] if first else None, tid))


def renumber_floors(tid):
    con = db()
    for i, f in enumerate(con.execute('SELECT id FROM floors WHERE tour_id = ? ORDER BY sort, id', (tid,)).fetchall()):
        con.execute('UPDATE floors SET sort = ? WHERE id = ?', (i, f['id']))


def forget_scene_hotspots(sid):
    """Panorama se briše: njena vrata nestaju, a vrata koja vode u nju ostaju bez cilja (crveno u editoru)."""
    con = db()
    con.execute('DELETE FROM hotspots WHERE scene_id = ?', (sid,))
    con.execute('UPDATE hotspots SET target_id = NULL WHERE target_id = ?', (sid,))


def remove_scene_files(tid, dirname):
    if dirname and re.match(r'^s[0-9a-f]{6,}$', dirname):
        shutil.rmtree(os.path.join(tour_dir(tid), dirname), ignore_errors=True)


def remove_plan_file(tid, fname):
    if fname and re.match(r'^plan_\d+_\d+\.(png|jpg)$', fname):
        try:
            os.remove(os.path.join(tour_dir(tid), fname))
        except OSError:
            pass


# ─────────────────────────── API: TURE ───────────────────────────
# ─────────────────────────── API: GOOGLE PODEŠAVANJA ───────────────────────────
GOOGLE_REDIRECT_PATH = '/google/callback'
GKEY_RE = re.compile(r'^[A-Za-z0-9_\-]{20,80}$')


@app.route(PREFIX + '/api/settings/google')
@api_login_required
def api_google_get():
    return jsonify(ok=True, maps_key=kv_get('google_maps_key', ''), client_id=kv_get('google_client_id', ''),
                   has_secret=bool(kv_get('google_client_secret')),
                   redirect_uri=public_base() + GOOGLE_REDIRECT_PATH)


@app.route(PREFIX + '/api/settings/google', methods=['PUT'])
@api_login_required
def api_google_put():
    d = json_body()
    changed = []
    if 'maps_key' in d:
        v = str(d.get('maps_key') or '').strip()
        if v and not GKEY_RE.match(v):
            return err('API ključ ne izgleda ispravno (kopiraj ga ponovo iz Google Cloud-a).')
        kv_set('google_maps_key', v); changed.append('ključ za mapu')
    if 'client_id' in d:
        v = str(d.get('client_id') or '').strip()
        if v and not re.match(r'^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$', v):
            return err('Client ID treba da izgleda ovako: 1234567890-abc….apps.googleusercontent.com')
        kv_set('google_client_id', v); changed.append('Client ID')
    if d.get('client_secret'):
        v = str(d.get('client_secret')).strip()
        if not re.match(r'^[A-Za-z0-9_\-]{10,80}$', v):
            return err('Client secret ne izgleda ispravno.')
        kv_set('google_client_secret', v); changed.append('Client secret')
    if changed:
        audit('google_settings', 'Promijenio Google podešavanja: ' + ', '.join(changed))
    db().commit()
    return api_google_get()


@app.route(PREFIX + '/api/tours')
@api_login_required
def api_tours():
    con = db()
    rows = con.execute(
        'SELECT t.*, '
        ' (SELECT COUNT(*) FROM scenes s WHERE s.tour_id = t.id) AS n_scenes, '
        ' (SELECT COUNT(*) FROM floors f WHERE f.tour_id = t.id) AS n_floors, '
        ' (SELECT COALESCE(SUM(s.bytes), 0) FROM scenes s WHERE s.tour_id = t.id) AS orig_bytes, '
        ' a.name AS cb_name, o.id AS ow_id '
        'FROM tours t LEFT JOIN admins a ON a.id = t.created_by LEFT JOIN admins o ON o.id = t.owner_id '
        'ORDER BY t.updated_at DESC').fetchall()
    out = []
    for t in rows:
        cover = None
        if t['start_scene_id']:
            s = con.execute('SELECT tour_id, dir FROM scenes WHERE id = ?', (t['start_scene_id'],)).fetchone()
            if s:
                cover = media_url(s['tour_id'], s['dir'] + '/card.jpg')
        out.append({
            'id': t['id'], 'name': t['name'], 'client': t['client'], 'published': bool(t['published']),
            'n_scenes': t['n_scenes'], 'n_floors': t['n_floors'], 'cover': cover, 'orig_bytes': t['orig_bytes'],
            'created_at': t['created_at'], 'updated_at': t['updated_at'], 'created_by': t['cb_name'],
            'owner_id': t['ow_id'],
        })
    admins = [{'id': a['id'], 'name': a['name'] or a['username'], 'username': a['username']}
              for a in con.execute('SELECT id, name, username FROM admins ORDER BY COALESCE(name, username) COLLATE NOCASE')]
    return jsonify(ok=True, tours=out, admins=admins, me_id=current_admin()['id'])


@app.route(PREFIX + '/api/tours', methods=['POST'])
@api_login_required
def api_tour_create():
    d = json_body()
    name = clean_text(d.get('name'), 120)
    if not name:
        return err('Upišite naziv ture.')
    client = clean_text(d.get('client'), 120)
    note = str(d.get('note') or '').strip()[:2000]
    t = now()
    con = db()
    cur = con.execute('INSERT INTO tours (code, name, client, note, created_at, created_by, updated_at, owner_id) '
                      'VALUES (?,?,?,?,?,?,?,?)', (new_code(), name, client, note, t, current_admin()['id'], t,
                                                   current_admin()['id']))
    tid = cur.lastrowid
    con.execute('INSERT INTO floors (tour_id, name, sort, created_at) VALUES (?,?,?,?)', (tid, 'Etaža 1', 0, t))
    os.makedirs(tour_dir(tid), exist_ok=True)
    audit('tour_create', 'Napravio turu „%s“%s' % (name, (' — ' + client) if client else ''))
    con.commit()
    return jsonify(ok=True, id=tid)


@app.route(PREFIX + '/api/tours/<int:tid>')
@api_login_required
def api_tour_get(tid):
    t = tour_full(tid)
    if not t:
        return err('Tura ne postoji.', 404)
    return jsonify(ok=True, tour=t)


@app.route(PREFIX + '/api/tours/<int:tid>', methods=['PUT'])
@api_login_required
def api_tour_update(tid):
    t = get_tour(tid)
    if not t:
        return err('Tura ne postoji.', 404)
    d = json_body()
    con = db()
    if 'name' in d or 'client' in d or 'note' in d:
        name = clean_text(d.get('name', t['name']), 120)
        if not name:
            return err('Upišite naziv ture.')
        client = clean_text(d.get('client', t['client']), 120)
        note = str(d.get('note', t['note']) or '').strip()[:2000]
        con.execute('UPDATE tours SET name = ?, client = ?, note = ? WHERE id = ?', (name, client, note, tid))
        if name != t['name'] or client != t['client']:
            audit('tour_update', 'Izmijenio turu „%s“%s' % (
                name, (' (bilo: „%s“)' % t['name']) if name != t['name'] else ''))
    if 'published' in d:
        pub = 1 if d.get('published') else 0
        if pub and not con.execute('SELECT 1 FROM scenes WHERE tour_id = ?', (tid,)).fetchone():
            return err('Tura nema nijednu panoramu — nema šta da se objavi.')
        if pub != t['published']:
            con.execute('UPDATE tours SET published = ? WHERE id = ?', (pub, tid))
            audit('tour_publish' if pub else 'tour_unpublish',
                  '%s turu „%s“' % ('Objavio' if pub else 'Sakrio (povukao link)', t['name']))
    if 'ui' in d and isinstance(d.get('ui'), dict):
        try:
            u = ui_clean(d['ui'], ui_get(t), tid)
        except UserError as e:
            return err(str(e))
        con.execute('UPDATE tours SET ui = ? WHERE id = ?', (json.dumps(u), tid))
        audit('tour_ui', 'Izmijenio izgled ture „%s“ za klijenta' % t['name'])
    if 'owner_id' in d:
        try:
            oid = int(d.get('owner_id'))
        except (TypeError, ValueError):
            return err('Izaberite admina.')
        if oid != t['owner_id']:
            lab = _admin_label(oid)
            if not lab:
                return err('Taj admin ne postoji.')
            con.execute('UPDATE tours SET owner_id = ? WHERE id = ?', (oid, tid))
            audit('tour_owner', 'Predao turu „%s“ adminu %s' % (t['name'], lab))
    if 'transition' in d:
        tr = d.get('transition') or 'walk'
        if tr not in TRANSITIONS:
            return err('Nepoznat efekat prelaza.')
        con.execute('UPDATE tours SET transition = ? WHERE id = ?', (tr, tid))
    if 'turn' in d:
        tn = d.get('turn') or 'mid'
        if tn not in TURN_SPEEDS:
            return err('Nepoznata brzina okretanja.')
        con.execute('UPDATE tours SET turn = ? WHERE id = ?', (tn, tid))
    if d.get('new_code'):
        con.execute('UPDATE tours SET code = ? WHERE id = ?', (new_code(), tid))
        audit('tour_newcode', 'Napravio novi javni link za turu „%s“ (stari više ne radi)' % t['name'])
    if 'start_scene_id' in d:
        sid = d.get('start_scene_id')
        if not con.execute('SELECT 1 FROM scenes WHERE id = ? AND tour_id = ?', (sid, tid)).fetchone():
            return err('Panorama ne postoji u ovoj turi.')
        con.execute('UPDATE tours SET start_scene_id = ? WHERE id = ?', (sid, tid))
    touch_tour(tid)
    con.commit()
    return jsonify(ok=True)


# ── dodatne javne adrese (više važećih linkova za istu turu) ──
LINKS_MAX = 30


@app.route(PREFIX + '/api/tours/<int:tid>/links', methods=['POST'])
@api_login_required
def api_link_create(tid):
    t = get_tour(tid)
    if not t:
        return err('Tura ne postoji.', 404)
    con = db()
    if con.execute('SELECT COUNT(*) FROM tour_links WHERE tour_id = ?', (tid,)).fetchone()[0] >= LINKS_MAX:
        return err('Najviše %d dodatnih adresa po turi.' % LINKS_MAX)
    label = clean_text(json_body().get('label'), 60)
    code = new_code()
    con.execute('INSERT INTO tour_links (tour_id, code, label, created_at, created_by) VALUES (?,?,?,?,?)',
                (tid, code, label, now(), current_admin()['id']))
    audit('tour_link_add', 'Nova adresa za turu „%s“%s' % (t['name'], (' — ' + label) if label else ''))
    con.commit()
    return jsonify(ok=True, links=tour_links_json(get_tour(tid)))


@app.route(PREFIX + '/api/tours/<int:tid>/links/<int:lid>', methods=['PUT'])
@api_login_required
def api_link_update(tid, lid):
    t = get_tour(tid)
    if not t:
        return err('Tura ne postoji.', 404)
    label = clean_text(json_body().get('label'), 60)
    con = db()
    if lid == 0:
        con.execute('UPDATE tours SET code_label = ? WHERE id = ?', (label, tid))
    elif not con.execute('UPDATE tour_links SET label = ? WHERE id = ? AND tour_id = ?', (label, lid, tid)).rowcount:
        return err('Adresa ne postoji.', 404)
    con.commit()
    return jsonify(ok=True, links=tour_links_json(get_tour(tid)))


@app.route(PREFIX + '/api/tours/<int:tid>/links/<int:lid>', methods=['DELETE'])
@api_login_required
def api_link_delete(tid, lid):
    t = get_tour(tid)
    if not t:
        return err('Tura ne postoji.', 404)
    con = db()
    r = con.execute('SELECT * FROM tour_links WHERE id = ? AND tour_id = ?', (lid, tid)).fetchone()
    if not r:
        return err('Adresa ne postoji (glavna adresa se ne briše — može se samo zamijeniti novom).', 404)
    con.execute('DELETE FROM tour_links WHERE id = ?', (lid,))
    audit('tour_link_del', 'Ugasio adresu %s za turu „%s“%s' % (r['code'], t['name'], (' — ' + r['label']) if r['label'] else ''))
    con.commit()
    return jsonify(ok=True, links=tour_links_json(get_tour(tid)))


@app.route(PREFIX + '/api/tours/<int:tid>', methods=['DELETE'])
@api_login_required
def api_tour_delete(tid):
    t = get_tour(tid)
    if not t:
        return err('Tura ne postoji.', 404)
    con = db()
    n = con.execute('SELECT COUNT(*) FROM scenes WHERE tour_id = ?', (tid,)).fetchone()[0]
    gsv_orphan([r['gsv_id'] for r in con.execute('SELECT gsv_id FROM scenes WHERE tour_id = ?', (tid,)).fetchall()])
    con.execute('DELETE FROM hotspots WHERE tour_id = ?', (tid,))
    con.execute('DELETE FROM visit_scenes WHERE tour_id = ?', (tid,))
    con.execute('DELETE FROM visits WHERE tour_id = ?', (tid,))
    con.execute('DELETE FROM tour_links WHERE tour_id = ?', (tid,))
    con.execute('DELETE FROM scenes WHERE tour_id = ?', (tid,))
    con.execute('DELETE FROM floors WHERE tour_id = ?', (tid,))
    con.execute('DELETE FROM tours WHERE id = ?', (tid,))
    audit('tour_delete', 'Obrisao turu „%s“ (%d panorama)' % (t['name'], n))
    con.commit()
    shutil.rmtree(tour_dir(tid), ignore_errors=True)
    return jsonify(ok=True)


# ─────────────────────────── API: ETAŽE ───────────────────────────
def get_floor(fid):
    return db().execute('SELECT * FROM floors WHERE id = ?', (fid,)).fetchone()


@app.route(PREFIX + '/api/tours/<int:tid>/floors', methods=['POST'])
@api_login_required
def api_floor_create(tid):
    t = get_tour(tid)
    if not t:
        return err('Tura ne postoji.', 404)
    con = db()
    n = con.execute('SELECT COUNT(*) FROM floors WHERE tour_id = ?', (tid,)).fetchone()[0]
    name = clean_text(json_body().get('name'), 60)
    if not name:
        existing = {r['name'] for r in con.execute('SELECT name FROM floors WHERE tour_id = ?', (tid,))}
        k = n + 1
        while 'Etaža %d' % k in existing:
            k += 1
        name = 'Etaža %d' % k
    cur = con.execute('INSERT INTO floors (tour_id, name, sort, created_at) VALUES (?,?,?,?)', (tid, name, n, now()))
    audit('floor_create', 'Dodao etažu „%s“ u turu „%s“' % (name, t['name']))
    touch_tour(tid)
    con.commit()
    return jsonify(ok=True, id=cur.lastrowid, name=name)


@app.route(PREFIX + '/api/floors/<int:fid>', methods=['PUT'])
@api_login_required
def api_floor_update(fid):
    f = get_floor(fid)
    if not f:
        return err('Etaža ne postoji.', 404)
    d = json_body()
    con = db()
    if 'name' in d:
        name = clean_text(d.get('name'), 60)
        if not name:
            return err('Upišite naziv etaže.')
        con.execute('UPDATE floors SET name = ? WHERE id = ?', (name, fid))
        if name != f['name']:
            audit('floor_rename', 'Preimenovao etažu „%s“ → „%s“ (tura „%s“)' % (
                f['name'], name, get_tour(f['tour_id'])['name']))
    clamped = 0
    if 'mpp' in d:                                   # razmjera tlocrta (iz mjerenja poznate dužine)
        v = d.get('mpp')
        if v is not None:
            try:
                v = float(v)
            except (TypeError, ValueError):
                return err('Neispravna razmjera.')
            if not (1e-5 <= v <= 10):
                return err('Razmjera nije realna — provjeri izmjerenu dužinu.')
        cal = d.get('cal')
        if cal is not None:
            try:
                cal = {k: round(float(cal[k]), 3) for k in ('x1', 'y1', 'x2', 'y2', 'm')}
            except (TypeError, ValueError, KeyError):
                return err('Neispravno mjerenje.')
        con.execute('UPDATE floors SET mpp = ?, cal = ? WHERE id = ?', (v, json.dumps(cal) if cal else None, fid))
        audit('floor_scale', 'Postavio razmjeru etaže „%s“%s (tura „%s“)' % (
            f['name'], (': %s m = %.0f px' % (str(cal['m']).replace('.', ','), ((cal['x2'] - cal['x1']) ** 2 + (cal['y2'] - cal['y1']) ** 2) ** .5)) if cal else '',
            get_tour(f['tour_id'])['name']))
    if 'area_w' in d or 'area_h' in d:               # radna površina (bez tlocrta) — panorame zadržavaju položaj u metrima
        ow, oh = floor_area(f)
        try:
            nw = float(d.get('area_w', ow)); nh = float(d.get('area_h', oh))
        except (TypeError, ValueError):
            return err('Neispravna veličina radne površine.')
        if not (1 <= nw <= 5000 and 1 <= nh <= 5000):
            return err('Radna površina mora biti između 1 i 5000 m.')
        nw = round(nw, 2); nh = round(nh, 2)
        if not f['plan_file']:
            for sc in con.execute('SELECT id, x, y FROM scenes WHERE floor_id = ? AND x IS NOT NULL', (fid,)).fetchall():
                nx, ny = sc['x'] * ow / nw, sc['y'] * oh / nh
                if nx > 1.0 or ny > 1.0:
                    clamped += 1
                con.execute('UPDATE scenes SET x = ?, y = ? WHERE id = ?', (min(1.0, nx), min(1.0, ny), sc['id']))
            o = _jload(f['origin'])
            if o:
                con.execute('UPDATE floors SET origin = ? WHERE id = ?',
                            (json.dumps({'x': min(1.0, o['x'] * ow / nw), 'y': min(1.0, o['y'] * oh / nh)}), fid))
        con.execute('UPDATE floors SET area_w = ?, area_h = ? WHERE id = ?', (nw, nh, fid))
    if 'north' in d:
        nv = d.get('north')
        if nv is not None:
            try:
                nv = round(((float(nv) % 360) + 360) % 360, 1)
            except (TypeError, ValueError):
                return err('Neispravan smjer sjevera.')
        con.execute('UPDATE floors SET north = ? WHERE id = ?', (nv, fid))
        audit('floor_north', 'Postavio sjever etaže „%s“%s (tura „%s“)' % (
            f['name'], (': %s°' % str(nv).replace('.', ',')) if nv is not None else ' — uklonjen', get_tour(f['tour_id'])['name']))
    if 'geo' in d:                                   # položaj na Google mapi (sredina plana)
        g = d.get('geo')
        if g is not None:
            try:
                g = {'lat': round(float(g['lat']), 8), 'lng': round(float(g['lng']), 8)}
            except (TypeError, ValueError, KeyError):
                return err('Neispravne koordinate.')
            if not (-85 <= g['lat'] <= 85 and -180 <= g['lng'] <= 180):
                return err('Koordinate su van opsega.')
        con.execute('UPDATE floors SET geo = ? WHERE id = ?', (json.dumps(g) if g else None, fid))
        audit('floor_geo', 'Postavio etažu „%s“ na mapu%s (tura „%s“)' % (
            f['name'], (': %.6f, %.6f' % (g['lat'], g['lng'])) if g else ' — uklonjeno', get_tour(f['tour_id'])['name']))
    if 'origin' in d:
        o = d.get('origin')
        if o is not None:
            try:
                o = {'x': max(0.0, min(1.0, float(o['x']))), 'y': max(0.0, min(1.0, float(o['y'])))}
            except (TypeError, ValueError, KeyError):
                return err('Neispravno ishodište.')
        con.execute('UPDATE floors SET origin = ? WHERE id = ?', (json.dumps(o) if o else None, fid))
    if d.get('move') in (-1, 1):
        rows = con.execute('SELECT id FROM floors WHERE tour_id = ? ORDER BY sort, id', (f['tour_id'],)).fetchall()
        ids = [r['id'] for r in rows]
        i = ids.index(fid)
        j = i + d['move']
        if 0 <= j < len(ids):
            ids[i], ids[j] = ids[j], ids[i]
            for k, x in enumerate(ids):
                con.execute('UPDATE floors SET sort = ? WHERE id = ?', (k, x))
    if 'area_w' in d or 'area_h' in d:               # odnos strana se promijenio → pravci između panorama takođe
        auto_headings(con, f['tour_id'])
    touch_tour(f['tour_id'])
    con.commit()
    return jsonify(ok=True, clamped=clamped)


@app.route(PREFIX + '/api/floors/<int:fid>', methods=['DELETE'])
@api_login_required
def api_floor_delete(fid):
    f = get_floor(fid)
    if not f:
        return err('Etaža ne postoji.', 404)
    tid = f['tour_id']
    con = db()
    if con.execute('SELECT COUNT(*) FROM floors WHERE tour_id = ?', (tid,)).fetchone()[0] <= 1:
        return err('Tura mora imati bar jednu etažu.')
    scenes = con.execute('SELECT id, dir, gsv_id FROM scenes WHERE floor_id = ?', (fid,)).fetchall()
    gsv_orphan([sc['gsv_id'] for sc in scenes])
    for sc in scenes:
        forget_scene_hotspots(sc['id'])
    con.execute('DELETE FROM scenes WHERE floor_id = ?', (fid,))
    con.execute('DELETE FROM floors WHERE id = ?', (fid,))
    renumber_floors(tid)
    ensure_start_scene(tid)
    auto_headings(con, tid)
    audit('floor_delete', 'Obrisao etažu „%s“ (%d panorama) iz ture „%s“' % (
        f['name'], len(scenes), get_tour(tid)['name']))
    touch_tour(tid)
    con.commit()
    for s in scenes:
        remove_scene_files(tid, s['dir'])
    remove_plan_file(tid, f['plan_file'])
    return jsonify(ok=True)


@app.route(PREFIX + '/api/floors/<int:fid>/plan', methods=['POST'])
@api_login_required
def api_floor_plan(fid):
    f = get_floor(fid)
    if not f:
        return err('Etaža ne postoji.', 404)
    tid = f['tour_id']
    folder = tour_dir(tid)
    tmp = None
    try:
        tmp, size, ext = save_upload(request.files.get('file'), folder)
        if ext not in PLAN_EXT:
            raise UserError('Tlocrt mora biti PDF, JPG ili PNG.')
        name, w, h = process_plan(tmp, ext, folder, 'plan_%d_%d' % (fid, now()))
    except UserError as e:
        return err(str(e))
    finally:
        if tmp and os.path.exists(tmp):
            os.remove(tmp)
    con = db()
    con.execute('UPDATE floors SET plan_file = ?, plan_w = ?, plan_h = ?, mpp = NULL, cal = NULL, origin = NULL WHERE id = ?',
                (name, w, h, fid))   # novi plan = nova razmjera
    auto_headings(con, tid)
    audit('plan_upload', '%s tlocrt za etažu „%s“ (tura „%s“)' % (
        'Zamijenio' if f['plan_file'] else 'Ubacio', f['name'], get_tour(tid)['name']))
    touch_tour(tid)
    con.commit()
    if f['plan_file'] and f['plan_file'] != name:
        remove_plan_file(tid, f['plan_file'])
    return jsonify(ok=True, floor=floor_json(get_floor(fid)))


@app.route(PREFIX + '/api/floors/<int:fid>/plan', methods=['DELETE'])
@api_login_required
def api_floor_plan_delete(fid):
    f = get_floor(fid)
    if not f:
        return err('Etaža ne postoji.', 404)
    con = db()
    con.execute('UPDATE floors SET plan_file = NULL, plan_w = NULL, plan_h = NULL, mpp = NULL, cal = NULL, origin = NULL WHERE id = ?', (fid,))
    auto_headings(con, f['tour_id'])
    audit('plan_delete', 'Uklonio tlocrt etaže „%s“ (tura „%s“)' % (f['name'], get_tour(f['tour_id'])['name']))
    touch_tour(f['tour_id'])
    con.commit()
    remove_plan_file(f['tour_id'], f['plan_file'])
    return jsonify(ok=True)


# ─────────────────────────── API: GRB / LOGO TURE ───────────────────────────
@app.route(PREFIX + '/api/tours/<int:tid>/logo', methods=['POST'])
@api_login_required
def api_tour_logo(tid):
    t = get_tour(tid)
    if not t:
        return err('Tura ne postoji.', 404)
    folder = tour_dir(tid)
    tmp = None
    try:
        tmp, size, ext = save_upload(request.files.get('file'), folder)
        if ext not in ('png', 'jpg', 'jpeg', 'webp'):
            raise UserError('Grb mora biti PNG, JPG ili WEBP (najbolje PNG sa providnom pozadinom).')
        with Image.open(tmp) as im:
            im = im.convert('RGBA')
            im.thumbnail((800, 800), Image.LANCZOS)
            name = 'logo_%d.png' % now()
            im.save(os.path.join(folder, name), 'PNG', optimize=True)
    except UserError as e:
        return err(str(e))
    except Exception:
        return err('Slika grba se ne može pročitati.')
    finally:
        if tmp and os.path.exists(tmp):
            os.remove(tmp)
    u = ui_get(t)
    old = u.get('logo')
    u['logo'] = name
    con = db()
    con.execute('UPDATE tours SET ui = ? WHERE id = ?', (json.dumps(u), tid))
    audit('tour_ui', 'Ubacio grb/logo u turu „%s“' % t['name'])
    touch_tour(tid)
    con.commit()
    if old and old != name and re.match(r'^logo_\d+\.png$', old):
        try:
            os.remove(os.path.join(folder, old))
        except OSError:
            pass
    return jsonify(ok=True, ui=ui_json(get_tour(tid), '%s/media/%d/' % (PREFIX, tid)))


@app.route(PREFIX + '/api/tours/<int:tid>/logo', methods=['DELETE'])
@api_login_required
def api_tour_logo_delete(tid):
    t = get_tour(tid)
    if not t:
        return err('Tura ne postoji.', 404)
    u = ui_get(t)
    old, u['logo'] = u.get('logo'), None
    con = db()
    con.execute('UPDATE tours SET ui = ? WHERE id = ?', (json.dumps(u), tid))
    touch_tour(tid)
    con.commit()
    if old and re.match(r'^logo_\d+\.png$', old):
        try:
            os.remove(os.path.join(tour_dir(tid), old))
        except OSError:
            pass
    return jsonify(ok=True, ui=ui_json(get_tour(tid), '%s/media/%d/' % (PREFIX, tid)))


# ─────────────────────────── API: PANORAME ───────────────────────────
def pano_to_scene(f, src, size, ext, fname, how='upload'):
    """Panorama iz fajla `src` → nova scena na etaži f. Fajl se PREMJESTI u folder panorame kao original
    (ako premještanje ne uspije — kopira se). Baca UserError / ostale greške; tada ne ostaje ništa napola."""
    tid = f['tour_id']
    dirname = 's' + secrets.token_hex(5)
    out_dir = os.path.join(tour_dir(tid), dirname)
    try:
        if ext not in PANO_EXT:
            raise UserError('Panorama mora biti JPG, PNG, WEBP ili TIFF.')
        os.makedirs(out_dir)
        w, h = process_pano(src, out_dir)
        try:
            full_meta = make_tiles(src, out_dir)
        except Exception:
            app.logger.exception('pločice pune rezolucije')
            full_meta = None
        orig = 'original.' + ('jpg' if ext == 'jpeg' else ('tif' if ext == 'tiff' else ext))
        try:
            os.replace(src, os.path.join(out_dir, orig))
        except OSError:
            shutil.copy2(src, os.path.join(out_dir, orig))
    except Exception:
        shutil.rmtree(out_dir, ignore_errors=True)
        raise
    con = db()
    n = con.execute('SELECT COUNT(*) FROM scenes WHERE tour_id = ?', (tid,)).fetchone()[0]
    sort = (con.execute('SELECT COALESCE(MAX(sort), -1) FROM scenes WHERE floor_id = ?', (f['id'],)).fetchone()[0]) + 1
    cur = con.execute('INSERT INTO scenes (tour_id, floor_id, name, dir, src_name, orig_file, width, height, bytes, '
                      'sort, created_at, created_by, full) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)',
                      (tid, f['id'], default_scene_name(fname, n + 1), dirname, (fname or '')[:200],
                       orig, w, h, size, sort, now(), current_admin()['id'],
                       json.dumps(full_meta) if full_meta else None))
    sid = cur.lastrowid
    ensure_start_scene(tid)
    if how == 'import':
        audit('scene_import', 'Uvezao panoramu sa servera „%s“ (%d×%d, %.0f MB) — etaža „%s“, tura „%s“' % (
            fname, w, h, size / 1048576.0, f['name'], get_tour(tid)['name']))
    else:
        audit('scene_upload', 'Dodao panoramu „%s“ (%d×%d) — etaža „%s“, tura „%s“' % (
            fname, w, h, f['name'], get_tour(tid)['name']))
    touch_tour(tid)
    con.commit()
    s = con.execute('SELECT * FROM scenes WHERE id = ?', (sid,)).fetchone()
    mr_enqueue([sid])                                  # pločice za brzo učitavanje — prave se same u pozadini
    return s


@app.route(PREFIX + '/api/floors/<int:fid>/scenes', methods=['POST'])
@api_login_required
def api_scene_upload(fid):
    f = get_floor(fid)
    if not f:
        return err('Etaža ne postoji.', 404)
    fs = request.files.get('file')
    tmp = None
    try:
        tmp, size, ext = save_upload(fs, tour_dir(f['tour_id']))
        s = pano_to_scene(f, tmp, size, ext, fs.filename, 'upload')
    except UserError as e:
        return err('%s: %s' % (fs.filename if fs else 'fajl', e))
    except Exception as e:     # neočekivano — da se ne izgubi trag
        app.logger.exception('upload panorame')
        return err('Greška pri obradi slike (%s).' % type(e).__name__, 500)
    finally:
        if tmp and os.path.exists(tmp):
            os.remove(tmp)
    return jsonify(ok=True, scene=scene_json(s), start_scene_id=get_tour(f['tour_id'])['start_scene_id'])


# ───────── UVOZ SA SERVERA (09.12.2026) ─────────
# Panorame veće od 100 MB (Cloudflare) se WinSCP-om ubace u /mnt/storage/tura-data/uvoz/,
# a u editoru ture „Uvezi sa servera“ ih prebaci u etažu — isto kao upload. Fajl se premjesti u turu.
def _import_files():
    out = []
    try:
        names = sorted(os.listdir(IMPORT_DIR), key=lambda n: n.lower())
    except OSError:
        return out
    for n in names:
        p = os.path.join(IMPORT_DIR, n)
        if n.startswith('.') or not os.path.isfile(p):
            continue
        ext = file_ext(n)
        st = os.stat(p)
        it = {'name': n, 'bytes': st.st_size, 'mtime': int(st.st_mtime), 'w': None, 'h': None, 'ok': False, 'msg': ''}
        if ext not in PANO_EXT:
            it['msg'] = 'nije slika (JPG, PNG, WEBP, TIFF)'
        elif time.time() - st.st_mtime < 5:
            it['msg'] = 'još se kopira — sačekaj pa osvježi'
        else:
            try:
                with Image.open(p) as im:
                    w, h = im.size
                it['w'], it['h'] = w, h
                if w * h > PANO_MAX_MP * 1_000_000:
                    it['msg'] = 'prevelika: %d MP (najviše %d MP)' % (w * h // 1_000_000, PANO_MAX_MP)
                elif not (1.97 <= w / float(h) <= 2.03):
                    it['msg'] = 'nije 360° panorama (odnos strana nije 2:1)'
                elif w < PANO_MIN_W:
                    it['msg'] = 'premala (najmanje %d px širine)' % PANO_MIN_W
                else:
                    it['ok'] = True
            except Exception:
                it['msg'] = 'server ne može da pročita sliku (možda se još kopira)'
        out.append(it)
    return out


@app.route(PREFIX + '/api/import', methods=['GET'])
@api_login_required
def api_import_list():
    return jsonify(ok=True, files=_import_files(), folder=IMPORT_DIR, max_mp=PANO_MAX_MP)


@app.route(PREFIX + '/api/floors/<int:fid>/import', methods=['POST'])
@api_login_required
def api_scene_import(fid):
    """Jedan fajl po pozivu (da odgovor stigne prije Cloudflare-ovih 100 s)."""
    f = get_floor(fid)
    if not f:
        return err('Etaža ne postoji.', 404)
    name = str(json_body().get('name') or '')
    if not name or name != os.path.basename(name) or name.startswith('.') or '\\' in name or '\x00' in name:
        return err('Neispravan naziv fajla.')
    src = os.path.join(IMPORT_DIR, name)
    if not os.path.isfile(src):
        return err('Fajla „%s“ više nema u folderu za uvoz.' % name, 404)
    if time.time() - os.path.getmtime(src) < 5:
        return err('„%s“ se još kopira — sačekaj da WinSCP završi.' % name)
    size = os.path.getsize(src)
    try:
        s = pano_to_scene(f, src, size, file_ext(name), name, 'import')
    except UserError as e:
        return err('%s: %s' % (name, e))
    except MemoryError:
        app.logger.exception('uvoz panorame')
        return err('%s: serveru je ponestalo memorije — probaj manju verziju slike.' % name, 500)
    except Exception as e:
        app.logger.exception('uvoz panorame')
        return err('Greška pri obradi slike (%s).' % type(e).__name__, 500)
    left = os.path.exists(src)
    if left:                                           # kopirano umjesto premješteno — probaj ukloniti iz uvoza
        try:
            os.remove(src)
            left = False
        except OSError:
            pass
    return jsonify(ok=True, scene=scene_json(s), start_scene_id=get_tour(f['tour_id'])['start_scene_id'], left=left)


@app.route(PREFIX + '/api/scenes/<int:sid>', methods=['PUT'])
@api_login_required
def api_scene_update(sid):
    con = db()
    s = con.execute('SELECT * FROM scenes WHERE id = ?', (sid,)).fetchone()
    if not s:
        return err('Panorama ne postoji.', 404)
    d = json_body()
    if 'name' in d:
        name = clean_text(d.get('name'), 80)
        if not name:
            return err('Upišite naziv panorame.')
        con.execute('UPDATE scenes SET name = ? WHERE id = ?', (name, sid))
    if 'x' in d or 'y' in d:
        x, y = d.get('x'), d.get('y')
        if x is None or y is None:
            con.execute('UPDATE scenes SET x = NULL, y = NULL WHERE id = ?', (sid,))
        else:
            try:
                x = min(1.0, max(0.0, float(x)))
                y = min(1.0, max(0.0, float(y)))
            except (TypeError, ValueError):
                return err('Neispravna pozicija.')
            con.execute('UPDATE scenes SET x = ?, y = ? WHERE id = ?', (x, y, sid))
    def fnum(key, lo, hi, allow_none=False):
        v = d.get(key)
        if v is None:
            if allow_none:
                return None
            raise ValueError(key)
        v = float(v)
        if v != v or v < lo or v > hi:
            raise ValueError(key)
        return round(v, 3)
    try:
        if 'view_yaw' in d or 'view_pitch' in d or 'view_fov' in d:
            con.execute('UPDATE scenes SET view_yaw = ?, view_pitch = ?, view_fov = ? WHERE id = ?',
                        (fnum('view_yaw', -360, 360), fnum('view_pitch', -90, 90), fnum('view_fov', 1, 150), sid))
        if 'view_lock' in d:
            con.execute('UPDATE scenes SET view_lock = ? WHERE id = ?', (1 if d.get('view_lock') else 0, sid))
        if 'turn' in d:                                      # brzina okretanja za ovu sliku ('' / null = kao tura)
            tn = d.get('turn') or None
            if tn is not None and tn not in TURN_SPEEDS:
                return err('Nepoznata brzina okretanja.')
            con.execute('UPDATE scenes SET turn = ? WHERE id = ?', (tn, sid))
        if 'view2_yaw' in d:                                 # pogled 2; view2_yaw = null → ukloni
            if d.get('view2_yaw') is None:
                con.execute('UPDATE scenes SET view2_yaw = NULL, view2_pitch = NULL, view2_fov = NULL WHERE id = ?', (sid,))
            else:
                con.execute('UPDATE scenes SET view2_yaw = ?, view2_pitch = ?, view2_fov = ? WHERE id = ?',
                            (fnum('view2_yaw', -360, 360), fnum('view2_pitch', -90, 90), fnum('view2_fov', 1, 150), sid))
        if 'tilt' in d or 'roll' in d:
            con.execute('UPDATE scenes SET tilt = ?, roll = ? WHERE id = ?',
                        (fnum('tilt', -180, 180), fnum('roll', -180, 180), sid))
        if 'plan_offset' in d:
            po = fnum('plan_offset', -720, 720, allow_none=True)
            if po is not None:                     # klik na plan = ručno postavljen smjer
                po = ((po + 180) % 360) - 180
                con.execute("UPDATE scenes SET plan_offset = ?, plan_src = 'manual' WHERE id = ?", (po, sid))
            else:                                  # „Vrati na automatski“ — smjer se računa iz strelica
                con.execute("UPDATE scenes SET plan_offset = NULL, plan_src = 'auto', plan_auto = NULL WHERE id = ?", (sid,))
    except (TypeError, ValueError):
        return err('Neispravna vrijednost.')
    if 'floor_id' in d and d['floor_id'] != s['floor_id']:
        nf = get_floor(d['floor_id'])
        if not nf or nf['tour_id'] != s['tour_id']:
            return err('Etaža ne postoji u ovoj turi.')
        sort = (con.execute('SELECT COALESCE(MAX(sort), -1) FROM scenes WHERE floor_id = ?',
                            (nf['id'],)).fetchone()[0]) + 1
        con.execute('UPDATE scenes SET floor_id = ?, x = NULL, y = NULL, sort = ? WHERE id = ?', (nf['id'], sort, sid))
        audit('scene_move', 'Prebacio panoramu „%s“ na etažu „%s“ (tura „%s“)' % (
            s['name'], nf['name'], get_tour(s['tour_id'])['name']))
    if 'x' in d or 'y' in d or 'floor_id' in d or 'plan_offset' in d:
        auto_headings(con, s['tour_id'])           # pomjerena panorama → pravci strelica ka njoj su drugi
    touch_tour(s['tour_id'])
    con.commit()
    return jsonify(ok=True, scene=scene_json(con.execute('SELECT * FROM scenes WHERE id = ?', (sid,)).fetchone()),
                   po=plan_offsets(con, s['tour_id']))


@app.route(PREFIX + '/api/scenes/<int:sid>', methods=['DELETE'])
@api_login_required
def api_scene_delete(sid):
    con = db()
    s = con.execute('SELECT * FROM scenes WHERE id = ?', (sid,)).fetchone()
    if not s:
        return err('Panorama ne postoji.', 404)
    tid = s['tour_id']
    gsv_orphan([s['gsv_id']])
    forget_scene_hotspots(sid)
    con.execute('DELETE FROM scenes WHERE id = ?', (sid,))
    ensure_start_scene(tid)
    auto_headings(con, tid)
    audit('scene_delete', 'Obrisao panoramu „%s“ (tura „%s“)' % (s['name'], get_tour(tid)['name']))
    touch_tour(tid)
    con.commit()
    remove_scene_files(tid, s['dir'])
    return jsonify(ok=True, start_scene_id=get_tour(tid)['start_scene_id'])


# ─────────────────────────── API: VRATA (hotspots) ───────────────────────────
# Vrste: door = vrata (poligon, 3–40 tačaka) · icon = oznaka (ikona u jednoj tački) · floor = strelica na podu
HS_KINDS = ('door', 'icon', 'floor')
HS_ACTIONS = ('scene', 'info', 'url', 'none')
HS_ICONS = ('arrow-up', 'arrow-right', 'arrow-left', 'arrow-down', 'arrow-ur', 'arrow-ul', 'chevron-up', 'chevrons-up',
            'stairs-up', 'stairs-down', 'circle', 'target', 'enter', 'info', 'dot', 'plus', 'question', 'star', 'warning',
            'camera', 'pin', 'play', 'link', 'eye', 'home', 'bed', 'sofa', 'kitchen', 'bath', 'car', 'tree',
            # animirane ikone (hotel / stan) — imaju animaciju „u sebi“
            'a-house', 'a-hotel', 'a-bed', 'a-shower', 'a-kitchen', 'a-bath', 'a-food', 'a-coffee', 'a-wifi', 'a-elevator',
            'a-pool', 'a-parking', 'a-tv', 'a-bell', 'a-gym', 'a-sun', 'a-sofa', 'a-door', 'a-info', 'a-star',
            # premium ikone za restorane / ugostiteljstvo (01.12.2026)
            'r-restoran', 'r-vino', 'r-bar', 'r-kafa', 'r-terasa', 'r-kuhinja', 'r-vip', 'r-wc', 'r-recepcija', 'r-meni',
            'r-djeca', 'r-parking', 'r-ulaz', 'r-izlaz', 'r-lift', 'r-stepenice', 'r-info', 'r-muzika', 'r-proslava',
            'r-rostilj', 'r-desert', 'r-pogled', 'r-wifi', 'r-dron', 'r-wc-m', 'r-wc-z')
HS_COLORS = ('orange', 'white', 'dark', 'blue', 'green', 'red', 'yellow', 'purple',
             # premium boje (01.12.2026); 'brand' = boja brenda ture (tours.ui.brand)
             'gold', 'graphite', 'voli', 'bordo', 'copper', 'rose', 'emerald', 'navy', 'sage', 'brand')
HS_SIZES = ('s', 'm', 'l')
# puni oblici (vrsta 'floor' = „puna oznaka“, kao strelica Street View) — crtaju se u perspektivi
HS_SHAPES = ('arrow', 'nav', 'chevron', 'chev2', 'chev3', 'turn-l', 'turn-r', 'uturn', 'stairs-s', 'steps',
             'disc', 'ring', 'target-s', 'dot-s', 'diamond', 'hex', 'plus-s', 'star-s',
             'info-s', 'pin-s', 'play-s', 'warn-s', 'home-s', 'door-s',
             # premium animirane strelice na podu (01.12.2026)
             'p-aura', 'p-komet', 'p-kaskada', 'p-orbita', 'p-staza', 'p-linija', 'p-krug', 'p-skret', 'p-skret-l')
HS_MOUNTS = ('float', 'floor', 'wall')
HS_ANIMS = ('none', 'pulse', 'ripple', 'breathe', 'bounce', 'flow', 'glow', 'blink', 'hop', 'wobble', 'float', 'heartbeat', 'swing',
            'still')                                    # still = premium oznaka bez animacije
# premium natpisi: medaljon, staklena kapsula, tabla, tačka sa karticom
HS_STYLES = ('badge', 'ring', 'bare', 'p-med', 'p-pill', 'p-plq', 'p-dot',
             # drugi premium set natpisa (08.12.2026)
             'p-post', 'p-arch', 'p-label', 'p-neon', 'p-flag', 'p-chalk', 'p-line', 'p-ribbon',
             'p-num', 'p-stamp', 'p-totem', 'p-card', 'p-dist', 'p-oval', 'p-text', 'p-deco')
DOOR_ANIMS = ('none', 'pulse', 'glow', 'blink', 'dash')
DOOR_EDGES = ('none', 'hover', 'always')
COLOR_HEX_RE = re.compile(r'^#[0-9a-fA-F]{6}$')


def _num(d, key, lo, hi, name):
    v = d.get(key)
    if v is None or v == '':
        return None
    try:
        v = float(v)
    except (TypeError, ValueError):
        raise UserError('Neispravna vrijednost: %s.' % name)
    if v != v:
        raise UserError('Neispravna vrijednost: %s.' % name)
    return round(max(lo, min(hi, v)), 3)
KIND_NAME = {'door': 'prolaz', 'icon': 'oznaku', 'floor': 'strelicu'}


def parse_points(v, kind='door'):
    lo, hi = (3, 40) if kind == 'door' else (1, 1)
    if not isinstance(v, list) or not (lo <= len(v) <= hi):
        raise UserError('Prolaz mora imati od 3 do 40 tačaka.' if kind == 'door' else 'Oznaka mora imati tačno jednu tačku.')
    out = []
    for p in v:
        if not isinstance(p, (list, tuple)) or len(p) != 2:
            raise UserError('Neispravne tačke.')
        lon, lat = float(p[0]), float(p[1])
        if lon != lon or lat != lat:
            raise UserError('Neispravne tačke.')
        lon = ((lon + 180) % 360) - 180
        lat = max(-90.0, min(90.0, lat))
        out.append([round(lon, 4), round(lat, 4)])
    return out


def _scene_name(sid):
    r = db().execute('SELECT name FROM scenes WHERE id = ?', (sid,)).fetchone()
    return r['name'] if r else '?'


def _hotspot_fields(d, tour_id, kind, partial=False):
    f = {}
    if not partial or 'points' in d:
        f['points'] = json.dumps(parse_points(d.get('points'), kind))
    if not partial or 'label' in d:
        f['label'] = clean_text(d.get('label'), 60)
    if not partial or 'target_id' in d:
        t = d.get('target_id')
        if t is not None:
            if not db().execute('SELECT 1 FROM scenes WHERE id = ? AND tour_id = ?', (t, tour_id)).fetchone():
                raise UserError('Ciljna panorama ne postoji u ovoj turi.')
        f['target_id'] = t
    if not partial or 'arrive' in d:
        f['arrive'] = d.get('arrive') if d.get('arrive') in ('auto', 'start') else 'auto'
    if not partial or 'gsv' in d:                    # strelica i na Google mapi (podrazumijevano da)
        f['gsv'] = 0 if d.get('gsv', True) in (False, 0, '0') else 1
    if not partial or 'trans' in d:                  # prelaz za ovu strelicu / prolaz (NULL = kao tura)
        f['trans'] = d.get('trans') if d.get('trans') in TRANSITIONS else None
    if kind == 'door':
        if not partial:
            f['action'] = 'scene'
        # izgled vrata
        if not partial or 'color' in d:
            c = d.get('color') or 'white'
            if c not in HS_COLORS and not COLOR_HEX_RE.match(str(c)):
                raise UserError('Nepoznata boja.')
            f['color'] = c
        if not partial or 'anim' in d:
            a = d.get('anim') or 'none'
            if a not in DOOR_ANIMS:
                raise UserError('Nepoznata animacija vrata.')
            f['anim'] = a
        if not partial or 'opacity' in d:
            v = _num(d, 'opacity', 0, 1, 'providnost')
            f['opacity'] = 0.0 if v is None else v
        if not partial or 'opacity_h' in d:
            v = _num(d, 'opacity_h', 0, 1, 'providnost na hover')
            f['opacity_h'] = 0.22 if v is None else v
        if not partial or 'edge' in d:
            e = d.get('edge') or 'hover'
            if e not in DOOR_EDGES:
                raise UserError('Nepoznata ivica.')
            f['edge'] = e
        return f
    # oznake
    if not partial or 'action' in d:
        a = d.get('action') or 'scene'
        if a not in HS_ACTIONS:
            raise UserError('Nepoznata radnja oznake.')
        f['action'] = a
    if not partial or 'icon' in d:
        ic = d.get('icon') or ('arrow' if kind == 'floor' else 'info')
        if kind == 'floor' and ic == 'arrow-up':        # stare strelice na podu
            ic = 'arrow'
        if ic not in (HS_SHAPES if kind == 'floor' else HS_ICONS):
            raise UserError('Nepoznata ikona.')
        f['icon'] = ic
    if not partial or 'color' in d:
        c = d.get('color') or ('white' if kind == 'floor' else 'orange')
        if c not in HS_COLORS and not COLOR_HEX_RE.match(str(c)):
            raise UserError('Nepoznata boja.')
        f['color'] = c
    if not partial or 'size' in d:
        sz = d.get('size') or 'm'
        if sz not in HS_SIZES:
            raise UserError('Nepoznata veličina.')
        f['size'] = sz
    if not partial or 'url' in d:
        u = str(d.get('url') or '').strip()[:500]
        if u and not re.match(r'^https?://[^\s]+$', u):
            raise UserError('Link mora počinjati sa http:// ili https://')
        f['url'] = u
    if not partial or 'info' in d:
        f['info'] = str(d.get('info') or '').strip()[:2000]
    if not partial or 'label_always' in d:
        f['label_always'] = 1 if d.get('label_always') else 0
    if not partial or 'rot' in d:
        try:
            r = float(d.get('rot') or 0)
        except (TypeError, ValueError):
            raise UserError('Neispravna rotacija.')
        f['rot'] = round(((r + 180) % 360) - 180, 1)
    if not partial or 'mount' in d:
        m = d.get('mount') or ('floor' if kind == 'floor' else 'float')
        if m not in HS_MOUNTS:
            raise UserError('Nepoznat položaj oznake.')
        f['mount'] = m
    if not partial or 'scale' in d:
        f['scale'] = _num(d, 'scale', 0.4, 3.0, 'veličina')
    if not partial or 'wall' in d:
        f['wall'] = _num(d, 'wall', -85, 85, 'ugao zida') or 0
    if not partial or 'anim' in d:
        a = d.get('anim') or 'none'
        if a not in HS_ANIMS:
            raise UserError('Nepoznata animacija.')
        f['anim'] = a
    if not partial or 'style' in d:
        st = d.get('style') or ('bare' if kind == 'floor' else 'badge')
        if st not in HS_STYLES:
            raise UserError('Nepoznat izgled oznake.')
        f['style'] = st
    if not partial or 'opacity' in d:
        f['opacity'] = _num(d, 'opacity', 0.3, 1.0, 'providnost')
    if not partial or 'sub' in d:
        f['sub'] = clean_text(d.get('sub'), 40)
    if not partial or 'flip' in d:
        fv = d.get('flip')                          # 0 = desno, 1 = lijevo (ogledalo), 2 = pravo (09.12.2026)
        f['flip'] = 2 if fv in (2, '2') else (1 if fv else 0)
    if not partial or 'num' in d:
        f['num'] = clean_text(d.get('num'), 6)
    return f


@app.route(PREFIX + '/api/scenes/<int:sid>/hotspots', methods=['POST'])
@api_login_required
def api_hotspot_create(sid):
    con = db()
    s = con.execute('SELECT * FROM scenes WHERE id = ?', (sid,)).fetchone()
    if not s:
        return err('Panorama ne postoji.', 404)
    d = json_body()
    kind = d.get('kind') or 'door'
    if kind not in HS_KINDS:
        return err('Nepoznata vrsta.')
    try:
        f = _hotspot_fields(d, s['tour_id'], kind)
    except UserError as e:
        return err(str(e))
    if f['target_id'] == sid:
        return err('Ne može voditi u istu panoramu.')
    t = now()
    f.update({'tour_id': s['tour_id'], 'scene_id': sid, 'kind': kind, 'created_at': t,
              'created_by': current_admin()['id'], 'updated_at': t})
    cols = list(f.keys())
    cur = con.execute('INSERT INTO hotspots (%s) VALUES (%s)' % (', '.join(cols), ','.join('?' * len(cols))),
                      [f[c] for c in cols])
    what = KIND_NAME[kind]
    dest = (' → ' + _scene_name(f['target_id'])) if f.get('target_id') else ''
    audit('door_create', 'Dodao %s „%s“ u panorami „%s“%s (tura „%s“)' % (
        what, f['label'] or 'bez natpisa', s['name'], dest, get_tour(s['tour_id'])['name']))
    auto_headings(con, s['tour_id'])
    touch_tour(s['tour_id'])
    con.commit()
    return jsonify(ok=True, hotspot=hotspot_json(con.execute('SELECT * FROM hotspots WHERE id = ?',
                                                             (cur.lastrowid,)).fetchone()),
                   po=plan_offsets(con, s['tour_id']))


# Kopiranje svih oznaka iz druge panorame (09.12.2026): kopije na istom mjestu na slici, Nikola ih posle posloži.
HS_COPY_SKIP = ('id', 'scene_id', 'created_at', 'created_by', 'updated_at')


def _hs_print(r):
    try:
        pts = json.loads(r['points'] or '[]')
    except Exception:
        pts = []
    c = pts[0] if pts else [0, 0]
    return (r['kind'] or 'door', r['label'] or '', r['style'] or '', r['icon'] or '', r['action'] or '', len(pts), float(c[0]), float(c[1]))


def _hs_same(a, b):
    """Ista oznaka: ista vrsta/natpis/izgled/radnja i (prva) tačka na manje od 1,5°."""
    if a[:6] != b[:6]:
        return False
    dl = abs((a[6] - b[6] + 180) % 360 - 180)
    return dl < 1.5 and abs(a[7] - b[7]) < 1.5


@app.route(PREFIX + '/api/scenes/<int:sid>/hotspots/copy', methods=['POST'])
@api_login_required
def api_hotspot_copy(sid):
    con = db()
    s = con.execute('SELECT * FROM scenes WHERE id = ?', (sid,)).fetchone()
    if not s:
        return err('Panorama ne postoji.', 404)
    d = json_body()
    try:
        fid = int(d.get('from_id'))
    except (TypeError, ValueError):
        return err('Izaberi panoramu iz koje se kopira.')
    src = con.execute('SELECT * FROM scenes WHERE id = ? AND tour_id = ?', (fid, s['tour_id'])).fetchone()
    if not src or fid == sid:
        return err('Izaberi drugu panoramu iz iste ture.')
    kinds = [k for k in (d.get('kinds') or HS_KINDS) if k in HS_KINDS]
    if not kinds:
        return err('Označi bar jednu vrstu oznaka.')
    skip_dup = d.get('skip_dup', True) is not False
    # šta ova panorama ima PRIJE kopiranja: ciljeve strelica i „otiske“ ostalih oznaka (isti natpis/izgled na istom mjestu)
    have, prints = set(), []
    for r in con.execute('SELECT * FROM hotspots WHERE scene_id = ?', (sid,)).fetchall():
        if r['target_id'] and (r['action'] or 'scene') == 'scene':
            have.add(r['target_id'])
        prints.append(_hs_print(r))
    t, me = now(), current_admin()['id']
    new_ids, n_self, n_dup = [], 0, 0
    for r in con.execute('SELECT * FROM hotspots WHERE scene_id = ? ORDER BY id', (fid,)).fetchall():
        if (r['kind'] or 'door') not in kinds:
            continue
        nav = (r['action'] or 'scene') == 'scene' and r['target_id']
        if nav and r['target_id'] == sid:
            n_self += 1                              # vodila bi sama u sebe
            continue
        if skip_dup and ((nav and r['target_id'] in have) or (not nav and any(_hs_same(_hs_print(r), q) for q in prints))):
            n_dup += 1
            continue
        row = {k: r[k] for k in r.keys() if k not in HS_COPY_SKIP}
        row.update({'scene_id': sid, 'created_at': t, 'created_by': me, 'updated_at': t})
        cols = list(row.keys())
        cur = con.execute('INSERT INTO hotspots (%s) VALUES (%s)' % (', '.join(cols), ','.join('?' * len(cols))),
                          [row[c] for c in cols])
        new_ids.append(cur.lastrowid)
    if new_ids:
        audit('door_copy', 'Kopirao %d oznaka iz panorame „%s“ u „%s“ (tura „%s“)' % (
            len(new_ids), src['name'], s['name'], get_tour(s['tour_id'])['name']))
        auto_headings(con, s['tour_id'])
        touch_tour(s['tour_id'])
    con.commit()
    hs = [hotspot_json(con.execute('SELECT * FROM hotspots WHERE id = ?', (i,)).fetchone()) for i in new_ids]
    return jsonify(ok=True, hotspots=hs, skipped_self=n_self, skipped_dup=n_dup, po=plan_offsets(con, s['tour_id']))


@app.route(PREFIX + '/api/hotspots/<int:hid>', methods=['PUT'])
@api_login_required
def api_hotspot_update(hid):
    con = db()
    h = con.execute('SELECT * FROM hotspots WHERE id = ?', (hid,)).fetchone()
    if not h:
        return err('Ne postoji (možda je već obrisano).', 404)
    d = json_body()
    kind = h['kind'] or 'door'
    nk = d.get('kind')
    if nk and nk != kind:                          # strelica na podu ↔ natpis (09.12.2026); prolaz se ne pretvara
        if kind not in ('floor', 'icon') or nk not in ('floor', 'icon'):
            return err('Ova oznaka se ne može pretvoriti.')
        kind = nk
        d.setdefault('icon', 'arrow' if kind == 'floor' else 'info')
        d.setdefault('style', 'bare' if kind == 'floor' else 'badge')
        d.setdefault('mount', 'floor' if kind == 'floor' else 'float')
    try:
        f = _hotspot_fields(d, h['tour_id'], kind, partial=True)
    except UserError as e:
        return err(str(e))
    if kind != (h['kind'] or 'door'):
        f['kind'] = kind
    if f.get('target_id') == h['scene_id']:
        return err('Ne može voditi u istu panoramu.')
    if f:
        sets = ', '.join('%s = ?' % k for k in f)
        con.execute('UPDATE hotspots SET %s, updated_at = ? WHERE id = ?' % sets, list(f.values()) + [now(), hid])
        if 'points' in f or 'target_id' in f or 'action' in f:
            auto_headings(con, h['tour_id'])       # strelica pomjerena / vodi drugdje → smjer panorame se preračuna
        touch_tour(h['tour_id'])
        con.commit()
    return jsonify(ok=True, hotspot=hotspot_json(con.execute('SELECT * FROM hotspots WHERE id = ?', (hid,)).fetchone()),
                   po=plan_offsets(con, h['tour_id']))


@app.route(PREFIX + '/api/hotspots/<int:hid>', methods=['DELETE'])
@api_login_required
def api_hotspot_delete(hid):
    con = db()
    h = con.execute('SELECT * FROM hotspots WHERE id = ?', (hid,)).fetchone()
    if not h:
        return err('Ne postoji (možda je već obrisano).', 404)
    con.execute('DELETE FROM hotspots WHERE id = ?', (hid,))
    audit('door_delete', 'Obrisao %s „%s“ u panorami „%s“ (tura „%s“)' % (
        KIND_NAME.get(h['kind'] or 'door', 'prolaz'), h['label'] or 'bez natpisa', _scene_name(h['scene_id']),
        get_tour(h['tour_id'])['name']))
    auto_headings(con, h['tour_id'])
    touch_tour(h['tour_id'])
    con.commit()
    return jsonify(ok=True, po=plan_offsets(con, h['tour_id']))


# ═══════════════════════ GOOGLE STREET VIEW — objava ture na Google mapi (faza C) ═══════════════════════
# Tok: admin poveže Google nalog (OAuth, jednom) → „Objavi na Google“ pošalje originale (sa GPS iz rasporeda,
# smjerom i etažom), pa ih poveže strelicama po vratima/oznakama. Google ih pregleda (sati–dani).
GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth'
GOOGLE_TOKEN_URL = os.environ.get('TURA_GTOKEN', 'https://oauth2.googleapis.com/token')
GOOGLE_REVOKE_URL = os.environ.get('TURA_GREVOKE', 'https://oauth2.googleapis.com/revoke')
GSV_API = os.environ.get('TURA_GSV', 'https://streetviewpublish.googleapis.com/v1')
GSV_SCOPE = 'https://www.googleapis.com/auth/streetviewpublish'
GSV_MAX_BYTES = 75 * 1024 * 1024
GSV_MAX_PIX = 100_000_000
GSV_MASK = 'pose.latLngPair,pose.heading,pose.level,connections,places'
GSV_CROWD_DEG = 15                           # dvije strelice bliže od ovoliko stepeni = na Google-u se preklapaju
GJOBS = {}                                   # tura_id → stanje slanja (u memoriji)
G_TOKEN_LOCK = threading.Lock()


class GError(Exception):
    def __init__(self, msg, status=0):
        Exception.__init__(self, msg)
        self.status = status


def _http(method, url, body=None, form=None, raw=None, headers=None, timeout=120):
    h = dict(headers or {})
    data = None
    if form is not None:
        data = urllib.parse.urlencode(form).encode()
        h['Content-Type'] = 'application/x-www-form-urlencoded'
    elif body is not None:
        data = json.dumps(body).encode()
        h['Content-Type'] = 'application/json'
    elif raw is not None:
        data = raw
    req = urllib.request.Request(url, data=data, headers=h, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, r.read()
    except urllib.error.HTTPError as e:
        return e.code, e.read()
    except (urllib.error.URLError, OSError) as e:
        raise GError('Server ne može da dođe do Google-a (%s). Provjeri internet na serveru.' % getattr(e, 'reason', e))


def _gjson(b):
    try:
        d = json.loads((b or b'{}').decode('utf-8', 'replace') or '{}')
        return d if isinstance(d, (dict, list)) else {}
    except ValueError:
        return {}


def g_conf():
    return kv_get('google_client_id', ''), kv_get('google_client_secret', '')


def g_tokens():
    t = kv_get('google_tokens')
    try:
        return json.loads(t) if t else None
    except ValueError:
        return None


def g_store_tokens(t):
    kv_set('google_tokens', json.dumps(t) if t else '')
    db().commit()


def g_access(force=False):
    """Važeći access token (osvježi ga refresh tokenom kad istekne)."""
    with G_TOKEN_LOCK:
        t = g_tokens()
        if not t or not t.get('refresh'):
            raise GError('Google nalog nije povezan — klikni „Poveži Google nalog“.')
        if not force and t.get('access') and t.get('exp', 0) > time.time() + 90:
            return t['access']
        cid, sec = g_conf()
        st, b = _http('POST', GOOGLE_TOKEN_URL, form={'grant_type': 'refresh_token', 'refresh_token': t['refresh'],
                                                      'client_id': cid, 'client_secret': sec}, timeout=30)
        d = _gjson(b)
        if st != 200 or not d.get('access_token'):
            if d.get('error') in ('invalid_grant', 'unauthorized_client', 'invalid_client'):
                g_store_tokens(None)
                raise GError('Veza sa Google nalogom je istekla (u probnom režimu traje 7 dana) — klikni „Poveži Google nalog“ ponovo.')
            raise GError('Google nije dao pristup: %s' % (d.get('error_description') or d.get('error') or st))
        t['access'] = d['access_token']
        t['exp'] = time.time() + int(d.get('expires_in') or 3600)
        g_store_tokens(t)
        return t['access']


def gsv_call(method, path, body=None, query=None):
    url = GSV_API + path + ('?' + urllib.parse.urlencode(query, doseq=True) if query else '')
    st, b, force = 0, b'', False
    for attempt in range(4):
        tok = g_access(force)
        st, b = _http(method, url, body=(body if body is not None else ({} if method == 'POST' else None)),
                      headers={'Authorization': 'Bearer ' + tok}, timeout=60)
        if st == 401 and not force:
            force = True
            continue
        if st in (429, 500, 502, 503, 504) and attempt < 3:
            time.sleep(3 * (attempt + 1))
            continue
        break
    d = _gjson(b)
    if st >= 300:
        e = d.get('error') if isinstance(d, dict) else None
        msg = e.get('message') if isinstance(e, dict) else None
        if st == 403 and msg and 'has not been used' in msg:
            msg = 'Street View Publish API nije uključen u Google Cloud projektu (Library → Street View Publish API → Enable).'
        raise GError('Google: ' + (msg or 'greška %d' % st), st)
    return d


def gsv_upload_bytes(data):
    """startUpload → pošalji bajtove → vrati uploadUrl (za photo.create)."""
    up = gsv_call('POST', '/photo:startUpload').get('uploadUrl')
    if not up:
        raise GError('Google nije dao adresu za slanje slike.')
    for attempt in range(3):
        tok = g_access(attempt > 0)
        try:
            st, b = _http('POST', up, raw=data, headers={'Authorization': 'Bearer ' + tok, 'Content-Type': 'image/jpeg'}, timeout=900)
        except GError:
            if attempt == 2:
                raise
            time.sleep(5)
            continue
        if st < 300:
            return up
        if st not in (401, 429, 500, 502, 503, 504) or attempt == 2:
            raise GError('Google nije primio sliku (greška %d).' % st, st)
        time.sleep(5 * (attempt + 1))
    raise GError('Google nije primio sliku.')


def gsv_orphan(ids):
    """Panorame obrisane kod nas, a poslate na Google — brišu se sa Google-a pri sljedećoj objavi."""
    ids = [i for i in ids if i]
    if not ids:
        return
    cur = _jload(kv_get('gsv_orphans')) if kv_get('gsv_orphans') else []
    kv_set('gsv_orphans', json.dumps(list(dict.fromkeys((cur or []) + ids))))


XMP_HDR = b'http://ns.adobe.com/xap/1.0/\x00'
XMP_EXT_HDR = b'http://ns.adobe.com/xmp/extension/\x00'


def _ensure_gpano(b, w, h):
    """Google traži ispravnu oznaku da je slika 360° (XMP GPano). Stara XMP oznaka se UVIJEK izbaci i upiše se nova,
    tačna za ovu sliku — stara može biti pogrešna (npr. posle izvoza iz drugog programa ili promjene veličine),
    a tada Google odbija sliku sa „The image is not a 360 photo“. Ostali dijelovi fajla (EXIF, ICC…) ostaju."""
    if b[:2] != b'\xff\xd8':
        return b
    xmp = ('<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">'
           '<rdf:Description rdf:about="" xmlns:GPano="http://ns.google.com/photos/1.0/panorama/" '
           'GPano:ProjectionType="equirectangular" GPano:UsePanoramaViewer="True" '
           'GPano:FullPanoWidthPixels="%d" GPano:FullPanoHeightPixels="%d" '
           'GPano:CroppedAreaImageWidthPixels="%d" GPano:CroppedAreaImageHeightPixels="%d" '
           'GPano:CroppedAreaLeftPixels="0" GPano:CroppedAreaTopPixels="0"/></rdf:RDF></x:xmpmeta>') % (w, h, w, h)
    payload = XMP_HDR + xmp.encode()
    seg = b'\xff\xe1' + (len(payload) + 2).to_bytes(2, 'big') + payload
    out, ins, i, n = [b'\xff\xd8'], None, 2, len(b)
    while i + 4 <= n and b[i] == 0xFF:
        m = b[i + 1]
        if m == 0xFF:                                   # bajt za popunu
            i += 1
            continue
        if m in (0xDA, 0xD9):                           # početak slike (SOS) — dalje su podaci
            break
        if 0xD0 <= m <= 0xD7 or m == 0x01:              # oznake bez dužine
            out.append(b[i:i + 2])
            i += 2
            continue
        ln = int.from_bytes(b[i + 2:i + 4], 'big')
        part = b[i:i + 2 + ln]
        i += 2 + ln
        if m == 0xE1 and (part[4:4 + len(XMP_HDR)] == XMP_HDR or part[4:4 + len(XMP_EXT_HDR)] == XMP_EXT_HDR):
            continue                                    # stara XMP oznaka — izbaci
        if ins is None and m not in (0xE0, 0xE1):
            ins = len(out)                              # nova oznaka ide odmah posle JFIF/EXIF
        out.append(part)
    out.insert(len(out) if ins is None else ins, seg)
    return b''.join(out) + b[i:]


def gsv_prepare(tid, s):
    """JPEG za Google: original (do 75 MB / 100 MP), inače preračunat; uvijek sa GPano oznakom. → (bajtovi, napomena)"""
    d = os.path.join(tour_dir(tid), s['dir'])
    src = os.path.join(d, s['orig_file']) if s['orig_file'] else None
    note = ''
    if not src or not os.path.exists(src):
        src, note = os.path.join(d, 'web.jpg'), 'original ne postoji — poslata je manja verzija'
    with Image.open(src) as im:
        w, h = im.size
        fmt = im.format
        exact = w == 2 * h                               # Google prihvata samo tačno 2:1
        ok_raw = fmt == 'JPEG' and exact and os.path.getsize(src) <= GSV_MAX_BYTES - 64 * 1024 and w * h <= GSV_MAX_PIX
        if ok_raw:
            with open(src, 'rb') as f:
                data = f.read()
        else:
            exif = im.info.get('exif')
            nw = w
            if nw * (nw // 2) > GSV_MAX_PIX:
                nw = int((GSV_MAX_PIX * 2) ** 0.5)
            nw = nw // 2 * 2
            w, h = nw, nw // 2
            if not exact:
                note = note or 'slika nije bila tačno 2:1 — za Google je preračunata na %d×%d' % (w, h)
            if fmt == 'JPEG' and im.size[0] >= 2 * w:
                im.draft('RGB', (w, h))                  # ogromni originali (npr. 1280 MP) — čitaj odmah umanjeno
            im2 = im.convert('RGB')
            if im2.size != (w, h):
                im2 = im2.resize((w, h), Image.LANCZOS)
            q, data = 92, b''
            while q >= 70:
                buf = io.BytesIO()
                kw = {'quality': q}
                if exif:
                    kw['exif'] = exif
                im2.save(buf, 'JPEG', **kw)
                data = buf.getvalue()
                if len(data) <= GSV_MAX_BYTES - 64 * 1024:
                    break
                q -= 8
            note = note or 'slika je preračunata za Google'
    return _ensure_gpano(data, w, h), note


def _nav_hs(h):
    """Strelica / oznaka (ili vrata) koja vodi u DRUGU panoramu."""
    return (h['target_id'] is not None and h['scene_id'] != h['target_id'] and
            (not h['kind'] or h['kind'] == 'door' or (h['action'] or 'scene') == 'scene'))


def _gsv_link_sets(con, tid):
    """→ (pairs, have): pairs = veze (A, B) koje idu na Google; have = sve veze koje postoje u turi.
    Na Google ide svaka strelica sa kvačicom „Strelica na Google mapi“. Povratni smjer (B → A) se doda sam
    samo ako u B ne postoji nijedna strelica ka A — inače o njemu odlučuje kvačica te strelice u B."""
    on, have = set(), set()
    for h in con.execute('SELECT scene_id, target_id, kind, action, gsv FROM hotspots WHERE tour_id = ? AND target_id IS NOT NULL',
                         (tid,)).fetchall():
        if not _nav_hs(h):
            continue
        k = (h['scene_id'], h['target_id'])
        have.add(k)
        if h['gsv'] is None or h['gsv']:
            on.add(k)
    pairs = set(on)
    for a, b in on:
        if (b, a) not in have:
            pairs.add((b, a))
    return pairs, have


def gsv_links(con, tid):
    """Veze (strelice) na Google-u: {panorama: {panorame u koje vodi strelica}}."""
    pairs, _ = _gsv_link_sets(con, tid)
    out = {}
    for a, b in pairs:
        out.setdefault(a, set()).add(b)
    return out


def _bearing(a, b):
    """Pravac (stepeni od sjevera) od GPS tačke a do b."""
    dlat = b[0] - a[0]
    dlng = (b[1] - a[1]) * math.cos(math.radians(a[0]))
    return math.degrees(math.atan2(dlng, dlat)) % 360


def pan_word(n):
    """1 panorama, 2–4 panorame, 5+ panorama (i 11–14 panorama)."""
    d, dd = n % 10, n % 100
    return 'panorame' if 2 <= d <= 4 and not 12 <= dd <= 14 else 'panorama'


def gsv_level(f, idx):
    lv = _jload(f['gsv_level']) if f['gsv_level'] else None
    if isinstance(lv, dict) and lv.get('name'):
        return {'num': lv.get('num', idx), 'name': str(lv['name'])[:3]}
    return {'num': idx, 'name': 'P' if idx == 0 else str(idx)}


def gsv_state(tid):
    """Sve što prozor „Google mapa“ treba: provjere, etaže, panorame sa statusom, posao u toku."""
    con = db()
    t = get_tour(tid)
    floors = con.execute('SELECT * FROM floors WHERE tour_id = ? ORDER BY sort, id', (tid,)).fetchall()
    fmap = {f['id']: f for f in floors}
    fidx = {f['id']: i for i, f in enumerate(floors)}
    scenes = con.execute('SELECT * FROM scenes WHERE tour_id = ? ORDER BY sort, id', (tid,)).fetchall()
    pairs, have = _gsv_link_sets(con, tid)
    links = {}
    for a, b in pairs:
        links.setdefault(a, set()).add(b)
    cid, sec = g_conf()
    tok = g_tokens()
    rows, no_geo, no_head, no_link, no_orig = [], 0, 0, 0, 0
    lls = {}
    for sc in scenes:
        f = fmap.get(sc['floor_id'])
        ll = scene_latlng(f, sc['x'], sc['y']) if f is not None else None
        if ll:
            lls[sc['id']] = ll
        head = None
        if sc['plan_offset'] is not None and f is not None and f['north'] is not None:
            head = round(((sc['plan_offset'] - f['north']) % 360 + 360) % 360, 1)
        lk = sorted(links.get(sc['id'], ()))
        off = len([1 for (a, b) in have if a == sc['id'] and (a, b) not in pairs])
        orig = bool(sc['orig_file']) and os.path.exists(os.path.join(tour_dir(tid), sc['dir'], sc['orig_file'] or ''))
        if not ll:
            no_geo += 1
        else:
            no_head += head is None
            no_link += not lk
            no_orig += not orig
        rows.append({'id': sc['id'], 'name': sc['name'], 'floor_id': sc['floor_id'], 'thumb': media_url(tid, sc['dir'] + '/thumb.jpg'),
                     'lat': ll[0] if ll else None, 'lng': ll[1] if ll else None, 'heading': head, 'links': lk,
                     'links_off': off, 'head_src': plan_src(sc), 'crowd': [],
                     'orig': orig, 'mb': round((sc['bytes'] or 0) / 1048576, 1),
                     'gsv_id': sc['gsv_id'], 'gsv_status': sc['gsv_status'], 'gsv_share': sc['gsv_share'],
                     'gsv_err': sc['gsv_err'], 'gsv_at': sc['gsv_at'], 'gsv_sync': sc['gsv_sync'],
                     'gsv_conn': sc['gsv_conn'], 'gsv_pose': _jload(sc['gsv_pose']) if sc['gsv_pose'] else None})
    # strelice koje na Google-u idu skoro u istom pravcu — Google ih crta jednu preko druge
    names = {sc['id']: sc['name'] for sc in scenes}
    crowded = []
    for r in rows:
        a = lls.get(r['id'])
        tg = [(b, _bearing(a, lls[b])) for b in r['links'] if a and b in lls and lls[b] != a]
        for i in range(len(tg)):
            for j in range(i + 1, len(tg)):
                dd = abs((tg[i][1] - tg[j][1] + 180) % 360 - 180)
                if dd < GSV_CROWD_DEG:
                    r['crowd'].append([names.get(tg[i][0], '?'), names.get(tg[j][0], '?'), round(dd)])
        if r['crowd']:
            crowded.append(r['name'])
    ready = len(rows) - no_geo
    checks = []
    if not (cid and sec):
        checks.append(['err', 'Google ključevi nisu upisani — Panel → Google (Client ID i Client secret).'])
    elif not (tok and tok.get('refresh')):
        checks.append(['err', 'Google nalog nije povezan — klikni „Poveži Google nalog“.'])
    else:
        checks.append(['ok', 'Povezan Google nalog: %s' % (tok.get('email') or '?')])
    if not ready:
        checks.append(['err', 'Nijedna panorama nema GPS koordinate — na Rasporedu upali „Mapa“, poravnaj i klikni „Sačuvaj mapu“.'])
    else:
        checks.append(['ok', '%d %s sa GPS koordinatama — spremno za slanje.' % (ready, pan_word(ready))])
    if no_geo and ready:
        checks.append(['warn', '%d %s bez GPS koordinata (etaža nije na mapi ili panorama nije na rasporedu) — neće biti poslate.' % (no_geo, pan_word(no_geo))])
    if no_head:
        checks.append(['warn', '%d %s bez smjera (nema strelice ka drugoj panorami na istoj etaži, pa se smjer ne može izračunati). '
                               'Dodaj strelicu ili podesi smjer ručno u editoru panorame.' % (no_head, pan_word(no_head))])
    if no_link:
        checks.append(['warn', '%d %s bez strelice na Google-u (nema strelice ka drugoj panorami ili su sve isključene) — na Google mapi biće same za sebe.' % (no_link, pan_word(no_link))])
    if crowded:
        lst = ', '.join(crowded[:8]) + (' …' if len(crowded) > 8 else '')
        checks.append(['warn', 'Strelice u skoro istom pravcu (Google ih crta jednu preko druge): %s. U editoru panorame kod jedne od njih '
                               'isključi „Strelica na Google mapi“.' % lst])
    if no_orig:
        checks.append(['warn', '%d %s bez sačuvanog originala — šalje se manja verzija (do 8192 px).' % (no_orig, pan_word(no_orig))])
    pl = _jload(t['gsv_place']) if t['gsv_place'] else None
    job = GJOBS.get(tid)
    return {
        'configured': bool(cid and sec), 'connected': bool(tok and tok.get('refresh')), 'email': (tok or {}).get('email'),
        'connect_url': PREFIX + '/google/connect', 'place': pl, 'multi': len(floors) > 1,
        'floors': [{'id': f['id'], 'name': f['name'], 'on_map': bool(f['geo']), 'level': gsv_level(f, fidx[f['id']])} for f in floors],
        'scenes': rows, 'checks': checks, 'ready': ready,
        'can_publish': bool(cid and sec and tok and tok.get('refresh') and ready) and not (job and job.get('state') == 'run'),
        'job': job,
    }


def _gsv_pose(sc, f, fidx, multi):
    ll = scene_latlng(f, sc['x'], sc['y'])
    if not ll:
        return None
    pose = {'latLngPair': {'latitude': ll[0], 'longitude': ll[1]}}
    if sc['plan_offset'] is not None and f['north'] is not None:
        pose['heading'] = round(((sc['plan_offset'] - f['north']) % 360 + 360) % 360, 2)
    if multi:
        lv = gsv_level(f, fidx[f['id']])
        pose['level'] = {'number': lv['num'], 'name': lv['name']}
    return pose


def gsv_status_refresh(con, ids):
    """Pročitaj sa Google-a status (na pregledu / objavljena / odbijena) i link za date photoId-jeve."""
    ids = [i for i in ids if i]
    for k in range(0, len(ids), 20):
        part = ids[k:k + 20]
        d = gsv_call('GET', '/photos:batchGet', query={'photoIds': part, 'view': 'BASIC'})
        for i, r in enumerate(d.get('results') or []):
            pid = part[i] if i < len(part) else None
            ph = r.get('photo') or {}
            st = r.get('status') or {}
            if ph:
                pid = (ph.get('photoId') or {}).get('id') or pid
                ms = ph.get('mapsPublishStatus') or ''
                val = 'PUBLISHED' if ms == 'PUBLISHED' else ('REJECTED' if ms.startswith('REJECTED') else 'PENDING')
                pose = ph.get('pose') or {}
                ll = pose.get('latLngPair') or {}
                gp = {'lat': ll.get('latitude'), 'lng': ll.get('longitude'), 'heading': pose.get('heading')}
                con.execute('UPDATE scenes SET gsv_status = ?, gsv_share = ?, gsv_conn = ?, gsv_pose = ? WHERE gsv_id = ?',
                            (val, ph.get('shareLink'), len(ph.get('connections') or []), json.dumps(gp), pid))
            elif st.get('code') == 5:                      # Google je još ne vidi: obrađuje je (do par dana) ili je obrisana
                con.execute("UPDATE scenes SET gsv_status = CASE WHEN COALESCE(gsv_at, 0) > ? THEN 'PENDING' ELSE 'MISSING' END "
                            "WHERE gsv_id = ?", (now() - 7 * 86400, pid))
    con.commit()


def _not_ready(msg):
    m = (msg or '').lower()
    return 'does not exist' in m or 'not found' in m or 'not yet' in m or 'processing' in m


def gsv_sync(con, tid, only_pending=False):
    """Postavi položaj, smjer, etažu, firmu i strelice (connections) poslatim panoramama.
    Slike koje Google još obrađuje vraćaju „does not exist“ — to nije greška, ostaju 'need' i pokušava se kasnije.
    → (ažurirano, čeka, greške)"""
    t = get_tour(tid)
    floors = con.execute('SELECT * FROM floors WHERE tour_id = ? ORDER BY sort, id', (tid,)).fetchall()
    fmap = {f['id']: f for f in floors}
    fidx = {f['id']: i for i, f in enumerate(floors)}
    multi = len(floors) > 1
    place = _jload(t['gsv_place']) if t['gsv_place'] else None
    rows = con.execute('SELECT * FROM scenes WHERE tour_id = ? AND gsv_id IS NOT NULL', (tid,)).fetchall()
    gid = {r['id']: r['gsv_id'] for r in rows}
    links = gsv_links(con, tid)
    reqs = []
    for r in rows:
        if only_pending and r['gsv_sync'] != 'need':
            continue
        f = fmap.get(r['floor_id'])
        pose = _gsv_pose(r, f, fidx, multi) if f is not None else None
        if not pose:
            continue
        ph = {'photoId': {'id': r['gsv_id']}, 'pose': pose,
              'connections': [{'target': {'id': gid[x]}} for x in sorted(links.get(r['id'], ())) if x in gid]}
        ph['places'] = [{'placeId': place['id']}] if place and place.get('id') else []
        reqs.append((r, {'photo': ph, 'updateMask': GSV_MASK}))
    updated, waiting, errs = 0, 0, []
    for k in range(0, len(reqs), 20):
        part = reqs[k:k + 20]
        try:
            d = gsv_call('POST', '/photos:batchUpdate', body={'updatePhotoRequests': [x[1] for x in part]})
            results = d.get('results') or []
        except GError as e:
            if not _not_ready(str(e)) and getattr(e, 'status', 0) != 404:
                raise
            results = [{'status': {'code': 5, 'message': str(e)}}] * len(part)
        for i, (r, _) in enumerate(part):
            st = (results[i].get('status') or {}) if i < len(results) else {'code': 5}
            if st.get('code'):
                if st.get('code') == 5 or _not_ready(st.get('message')):
                    waiting += 1
                    con.execute("UPDATE scenes SET gsv_sync = 'need', gsv_err = NULL WHERE id = ?", (r['id'],))
                else:
                    errs.append('%s: %s' % (r['name'], st.get('message') or 'greška'))
                    con.execute("UPDATE scenes SET gsv_sync = 'need', gsv_err = ? WHERE id = ?", ((st.get('message') or 'greška')[:300], r['id']))
            else:
                updated += 1
                con.execute('UPDATE scenes SET gsv_sync = NULL, gsv_err = NULL, gsv_at = ? WHERE id = ?', (now(), r['id']))
        con.commit()
    return updated, waiting, errs


def gsv_watch():
    """Pozadina: svakih 30 min — za ture koje Google još obrađuje: postavi strelice čim slike budu spremne, osvježi status."""
    time.sleep(120)
    while True:
        try:
            with app.app_context():
                t = g_tokens()
                if t and t.get('refresh'):
                    con = db()
                    tids = [r[0] for r in con.execute(
                        "SELECT DISTINCT tour_id FROM scenes WHERE gsv_id IS NOT NULL AND "
                        "(gsv_sync = 'need' OR gsv_status IS NULL OR gsv_status = 'PENDING')").fetchall()]
                    for tid in tids:
                        job = GJOBS.get(tid)
                        if job and job.get('state') == 'run':
                            continue
                        try:
                            gsv_sync(con, tid, only_pending=True)
                            gsv_status_refresh(con, [r[0] for r in con.execute(
                                'SELECT gsv_id FROM scenes WHERE tour_id = ? AND gsv_id IS NOT NULL', (tid,)).fetchall()])
                        except GError:
                            pass
                    kv_set('gsv_watch_at', str(now()))
                    con.commit()
        except Exception:                                        # noqa — nikad ne ruši server
            pass
        time.sleep(1800)


def gsv_job(tid, admin_id, admin_name, upload):
    """Pozadinsko slanje: 1) briše zaostale, 2) šalje nove panorame, 3) postavlja položaj/veze svima, 4) status."""
    job = GJOBS[tid]
    with app.app_context():
        con = db()
        sent, updated, errs = 0, 0, []
        try:
            # 1) panorame obrisane kod nas → obriši i sa Google-a
            orph = _jload(kv_get('gsv_orphans')) if kv_get('gsv_orphans') else []
            if orph:
                job['msg'] = 'Brišem sa Google-a panorame koje su obrisane iz ture…'
                for k in range(0, len(orph), 20):
                    try:
                        gsv_call('POST', '/photos:batchDelete', body={'photoIds': orph[k:k + 20]})
                    except GError:
                        pass
                kv_set('gsv_orphans', '')
                con.commit()
            t = get_tour(tid)
            floors = con.execute('SELECT * FROM floors WHERE tour_id = ? ORDER BY sort, id', (tid,)).fetchall()
            fmap = {f['id']: f for f in floors}
            fidx = {f['id']: i for i, f in enumerate(floors)}
            multi = len(floors) > 1
            place = _jload(t['gsv_place']) if t['gsv_place'] else None
            scenes = [sc for sc in con.execute('SELECT * FROM scenes WHERE tour_id = ? ORDER BY sort, id', (tid,)).fetchall()
                      if fmap.get(sc['floor_id']) is not None and scene_latlng(fmap[sc['floor_id']], sc['x'], sc['y'])]
            todo = [sc for sc in scenes if upload and not sc['gsv_id']]
            job['total'] = len(todo)
            # 2) slanje novih
            for n, sc in enumerate(todo):
                job['msg'] = 'Šaljem „%s“ (%d od %d)…' % (sc['name'], n + 1, len(todo))
                job['cur'] = sc['id']
                try:
                    data, note = gsv_prepare(tid, sc)
                    job['msg'] = 'Šaljem „%s“ (%d od %d, %.0f MB)…' % (sc['name'], n + 1, len(todo), len(data) / 1048576)
                    up = gsv_upload_bytes(data)
                    f = fmap[sc['floor_id']]
                    photo = {'uploadReference': {'uploadUrl': up}, 'pose': _gsv_pose(sc, f, fidx, multi)}
                    if place and place.get('id'):
                        photo['places'] = [{'placeId': place['id']}]
                    if sc['created_at']:
                        photo['captureTime'] = time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime(sc['created_at']))
                    r = gsv_call('POST', '/photo', body=photo)
                    pid = (r.get('photoId') or {}).get('id')
                    if not pid:
                        raise GError('Google nije vratio broj slike.')
                    con.execute("UPDATE scenes SET gsv_id = ?, gsv_status = 'PENDING', gsv_share = ?, gsv_err = ?, gsv_at = ?, gsv_sync = 'need' "
                                "WHERE id = ?", (pid, r.get('shareLink'), note or None, now(), sc['id']))
                    con.commit()
                    sent += 1
                except GError as e:
                    if 'nije povezan' in str(e) or 'istekla' in str(e) or getattr(e, 'status', 0) in (401, 403):
                        raise
                    con.execute('UPDATE scenes SET gsv_err = ? WHERE id = ?', (str(e)[:300], sc['id']))
                    con.commit()
                    errs.append('%s: %s' % (sc['name'], e))
                except (OSError, ValueError) as e:
                    con.execute('UPDATE scenes SET gsv_err = ? WHERE id = ?', ('Ne mogu da pripremim sliku: %s' % e, sc['id']))
                    con.commit()
                    errs.append('%s: ne mogu da pripremim sliku' % sc['name'])
                job['done'] = n + 1
            job['cur'] = None
            # 3) položaj, smjer, etaža, firma i veze — svim poslatim (nove Google možda još obrađuje → kasnije)
            job['msg'] = 'Povezujem panorame strelicama i postavljam položaj…'
            updated, waiting, e3 = gsv_sync(con, tid)
            errs += e3
            rows = con.execute('SELECT gsv_id FROM scenes WHERE tour_id = ? AND gsv_id IS NOT NULL', (tid,)).fetchall()
            # 4) status
            job['msg'] = 'Čitam status sa Google-a…'
            gsv_status_refresh(con, [r['gsv_id'] for r in rows])
            job['state'] = 'done'
            job['msg'] = ('Poslato novih: %d · ažurirano: %d' % (sent, updated)) + \
                (' · %d čeka da Google obradi slike — strelice se postave same (server provjerava svakih 30 min)' % waiting if waiting else '') + \
                (' · grešaka: %d' % len(errs) if errs else '')
        except GError as e:
            job['state'] = 'error'
            job['msg'] = str(e)
        except Exception as e:                                   # noqa — ne smije srušiti server
            job['state'] = 'error'
            job['msg'] = 'Neočekivana greška: %s' % e
        finally:
            job['errors'] = errs[:30]
            job['end'] = now()
            try:
                con.execute('INSERT INTO audit (ts, admin_id, admin_name, action, detail, ip) VALUES (?,?,?,?,?,?)',
                            (now(), admin_id, admin_name, 'gsv_publish',
                             ('Google mapa — tura „%s“: ' % get_tour(tid)['name'] + job['msg'])[:500], None))
                con.commit()
            except Exception:                                    # noqa
                pass


@app.route(PREFIX + '/google/connect')
@page_login_required
def google_connect():
    cid, sec = g_conf()
    if not (cid and sec):
        return redirect(PREFIX + '/panel#google')
    nxt = request.args.get('next') or (PREFIX + '/panel')
    if not nxt.startswith(PREFIX + '/') or '//' in nxt:
        nxt = PREFIX + '/panel'
    state = secrets.token_urlsafe(24)
    kv_set('goauth:' + state, json.dumps({'admin': current_admin()['id'], 'next': nxt, 'ts': now()}))
    con = db()
    for r in con.execute("SELECT k, v FROM kv WHERE k LIKE 'goauth:%'").fetchall():
        o = _jload(r['v']) or {}
        if now() - int(o.get('ts', 0) or 0) > 1800:
            con.execute('DELETE FROM kv WHERE k = ?', (r['k'],))
    con.commit()
    q = {'client_id': cid, 'redirect_uri': public_base() + GOOGLE_REDIRECT_PATH, 'response_type': 'code',
         'scope': 'openid email ' + GSV_SCOPE, 'access_type': 'offline', 'prompt': 'consent',
         'include_granted_scopes': 'true', 'state': state}
    return redirect(GOOGLE_AUTH_URL + '?' + urllib.parse.urlencode(q))


def _back(nxt, ok, msg):
    sep = '&' if '?' in nxt.split('#')[0] else '?'
    base, _, frag = nxt.partition('#')
    return redirect(base + sep + urllib.parse.urlencode({'google': 'ok' if ok else 'err', 'gmsg': msg}) + ('#' + frag if frag else ''))


@app.route(PREFIX + GOOGLE_REDIRECT_PATH)
@page_login_required
def google_callback():
    state = request.args.get('state') or ''
    st = _jload(kv_get('goauth:' + state)) if state and kv_get('goauth:' + state) else None
    if st:
        db().execute('DELETE FROM kv WHERE k = ?', ('goauth:' + state,))
        db().commit()
    if not st or now() - int(st.get('ts', 0)) > 1800:
        return _back(PREFIX + '/panel', False, 'Prijava na Google je istekla ili nije počela ovdje — pokušaj ponovo.')
    nxt = st.get('next') or (PREFIX + '/panel')
    if request.args.get('error'):
        return _back(nxt, False, 'Google prijava je otkazana (%s).' % request.args.get('error'))
    cid, sec = g_conf()
    try:
        code_st, b = _http('POST', GOOGLE_TOKEN_URL, form={'code': request.args.get('code', ''), 'client_id': cid, 'client_secret': sec,
                                                           'redirect_uri': public_base() + GOOGLE_REDIRECT_PATH,
                                                           'grant_type': 'authorization_code'}, timeout=30)
    except GError as e:
        return _back(nxt, False, str(e))
    d = _gjson(b)
    if code_st != 200 or not d.get('access_token'):
        return _back(nxt, False, 'Google nije prihvatio prijavu: %s' % (d.get('error_description') or d.get('error') or code_st))
    if GSV_SCOPE not in (d.get('scope') or ''):
        return _back(nxt, False, 'Nisi dozvolio pristup za Street View — poveži ponovo i štikliraj dozvolu za objavu fotografija.')
    if not d.get('refresh_token'):
        return _back(nxt, False, 'Google nije dao trajni pristup — na myaccount.google.com/permissions ukloni „3D Tour“ pa poveži ponovo.')
    email = ''
    try:
        part = (d.get('id_token') or '').split('.')[1]
        email = json.loads(base64.urlsafe_b64decode(part + '=' * (-len(part) % 4))).get('email', '')
    except (IndexError, ValueError, TypeError):
        pass
    g_store_tokens({'refresh': d['refresh_token'], 'access': d['access_token'], 'exp': time.time() + int(d.get('expires_in') or 3600),
                    'email': email, 'at': now(), 'by': current_admin()['id']})
    audit('google_connect', 'Povezao Google nalog %s' % email)
    db().commit()
    return _back(nxt, True, 'Google nalog je povezan: %s' % email)


@app.route(PREFIX + '/api/google/disconnect', methods=['POST'])
@api_login_required
def api_google_disconnect():
    t = g_tokens()
    if t and t.get('refresh'):
        try:
            _http('POST', GOOGLE_REVOKE_URL, form={'token': t['refresh']}, timeout=15)
        except GError:
            pass
    g_store_tokens(None)
    audit('google_disconnect', 'Prekinuo vezu sa Google nalogom %s' % ((t or {}).get('email') or ''))
    db().commit()
    return jsonify(ok=True)


@app.route(PREFIX + '/api/tours/<int:tid>/google')
@api_login_required
def api_gsv_get(tid):
    if not get_tour(tid):
        return err('Tura ne postoji.', 404)
    return jsonify(ok=True, **gsv_state(tid))


@app.route(PREFIX + '/api/tours/<int:tid>/google', methods=['PUT'])
@api_login_required
def api_gsv_put(tid):
    t = get_tour(tid)
    if not t:
        return err('Tura ne postoji.', 404)
    d = json_body()
    con = db()
    if 'place' in d:
        p = d.get('place')
        if p:
            pid, name = str(p.get('id') or '').strip(), clean_text(p.get('name'), 160)
            if not re.match(r'^[A-Za-z0-9_\-]{10,300}$', pid):
                return err('Neispravno mjesto sa Google mape.')
            p = {'id': pid, 'name': name}
        con.execute('UPDATE tours SET gsv_place = ? WHERE id = ?', (json.dumps(p) if p else None, tid))
    if isinstance(d.get('levels'), dict):
        for k, v in d['levels'].items():
            try:
                fid = int(k)
                name = str(v.get('name') or '').strip()[:3]
                num = float(str(v.get('num')).replace(',', '.'))
            except (TypeError, ValueError, AttributeError):
                return err('Neispravna oznaka etaže.')
            if not name:
                return err('Oznaka etaže ne smije biti prazna (npr. P, 1, -1).')
            if not (-50 <= num <= 200):
                return err('Broj etaže nije realan.')
            con.execute('UPDATE floors SET gsv_level = ? WHERE id = ? AND tour_id = ?',
                        (json.dumps({'num': int(num) if num == int(num) else num, 'name': name}), fid, tid))
    con.commit()
    return jsonify(ok=True, **gsv_state(tid))


@app.route(PREFIX + '/api/tours/<int:tid>/google/publish', methods=['POST'])
@api_login_required
def api_gsv_publish(tid):
    t = get_tour(tid)
    if not t:
        return err('Tura ne postoji.', 404)
    auto_headings(db(), tid)                      # smjer svih panorama — svjež prije slanja
    db().commit()
    stt = gsv_state(tid)
    if not stt['can_publish']:
        bad = [c[1] for c in stt['checks'] if c[0] == 'err']
        return err(bad[0] if bad else 'Slanje je već u toku.')
    upload = bool(json_body().get('upload', True))
    me = current_admin()
    GJOBS[tid] = {'state': 'run', 'msg': 'Počinjem…', 'done': 0, 'total': 0, 'cur': None, 'errors': [], 'start': now(),
                  'by': me['name'] or me['username'], 'upload': upload}
    audit('gsv_start', ('Pokrenuo objavu na Google mapi' if upload else 'Pokrenuo ažuriranje na Google mapi') + ' — tura „%s“' % t['name'])
    db().commit()
    threading.Thread(target=gsv_job, args=(tid, me['id'], me['name'] or me['username'], upload), daemon=True).start()
    return jsonify(ok=True, **gsv_state(tid))


def _circ_mean(angles):
    sx = sum(math.sin(math.radians(a)) for a in angles)
    cy = sum(math.cos(math.radians(a)) for a in angles)
    return math.degrees(math.atan2(sx, cy))


AUTO_ROUGH_DEG = 30                          # strelice se razilaze više od ovoga → upozorenje „provjeri“


def auto_headings(con, tid, overwrite=False):
    """AUTOMATSKI „smjer na tlocrtu“ (plan_offset) iz strelica: strelica u panorami A vodi u panoramu B na istoj etaži →
    pravac A→B na planu je poznat (raspored), a i gdje strelica stoji na slici → razlika = kako je slika okrenuta na planu.
    Više strelica → kružni prosjek. Sa sjeverom etaže (mapa) iz toga izlazi i smjer za Google.
    Poziva se sam posle svake promjene strelica, rasporeda ili plana. Ručno postavljen smjer (plan_src='manual')
    se ne dira, osim kad je overwrite=True („Preračunaj svima automatski“). Ne radi commit — to radi pozivalac.
    → (izračunate, bez strelica, nesigurne) — nazivi panorama"""
    floors = {f['id']: f for f in con.execute('SELECT * FROM floors WHERE tour_id = ?', (tid,)).fetchall()}
    sc = {r['id']: r for r in con.execute('SELECT * FROM scenes WHERE tour_id = ?', (tid,)).fetchall()}
    hs = con.execute('SELECT scene_id, target_id, kind, action, points FROM hotspots WHERE tour_id = ? AND target_id IS NOT NULL',
                     (tid,)).fetchall()
    done, skipped, rough = [], [], []
    for a in sc.values():
        if a['x'] is None:
            continue
        if plan_src(a) == 'manual' and not overwrite:
            continue
        f = floors.get(a['floor_id'])
        if f is None:
            continue
        if f['plan_file'] and f['plan_w']:
            w, h = float(f['plan_w']), float(f['plan_h'])
        else:
            aw, ah = floor_area(f)
            w, h = float(GRID_UNITS_W), float(int(GRID_UNITS_W * ah / aw + 0.5))
        cands = []
        for hh in hs:
            if hh['scene_id'] != a['id'] or not _nav_hs(hh):
                continue
            b = sc.get(hh['target_id'])
            if not b or b['floor_id'] != a['floor_id'] or b['x'] is None:
                continue
            dx, dy = (b['x'] - a['x']) * w, (b['y'] - a['y']) * h
            if math.hypot(dx, dy) < 2:
                continue
            pts = _jload(hh['points']) or []
            lons = [float(p[0]) for p in pts if isinstance(p, (list, tuple)) and len(p) >= 2]
            if not lons:
                continue
            lon = _circ_mean(lons)
            cands.append(math.degrees(math.atan2(dx, -dy)) - lon)
        if not cands:
            skipped.append(a['name'])
            if plan_src(a) == 'auto' and a['plan_auto'] != '{"n": 0}':
                # nema strelica — zadnji izračunati smjer ostaje (kamera se nije okrenula), samo se zapiše da nema osnova
                con.execute('UPDATE scenes SET plan_auto = ? WHERE id = ?', ('{"n": 0}', a['id']))
            continue
        off = _circ_mean(cands)
        spread = max(abs(((c - off + 180) % 360) - 180) for c in cands)
        off = round(((off + 180) % 360 + 360) % 360 - 180, 1)
        info = json.dumps({'n': len(cands), 'spread': int(round(spread))})
        if a['plan_offset'] != off or a['plan_src'] != 'auto' or a['plan_auto'] != info:
            con.execute("UPDATE scenes SET plan_offset = ?, plan_src = 'auto', plan_auto = ? WHERE id = ?", (off, info, a['id']))
        done.append(a['name'])
        if spread > AUTO_ROUGH_DEG:
            rough.append(a['name'])
    return done, skipped, rough


def plan_offsets(con, tid):
    """Smjer svih panorama ture — editor ga odmah osvježi posle promjene strelice ili rasporeda."""
    return {str(r['id']): {'plan_offset': r['plan_offset'], 'plan_src': plan_src(r), 'plan_auto': _jload(r['plan_auto'])}
            for r in con.execute('SELECT id, plan_offset, plan_src, plan_auto FROM scenes WHERE tour_id = ?', (tid,)).fetchall()}


@app.route(PREFIX + '/api/tours/<int:tid>/google/headings', methods=['POST'])
@api_login_required
def api_gsv_headings(tid):
    t = get_tour(tid)
    if not t:
        return err('Tura ne postoji.', 404)
    con = db()
    done, skipped, rough = auto_headings(con, tid, bool(json_body().get('overwrite')))
    if done:
        audit('scene_heading_auto', 'Automatski smjer na tlocrtu za %d %s (tura „%s“)' % (len(done), pan_word(len(done)), t['name']))
    con.commit()
    return jsonify(ok=True, done=done, skipped=skipped, rough=rough, **gsv_state(tid))


@app.route(PREFIX + '/api/tours/<int:tid>/google/refresh', methods=['POST'])
@api_login_required
def api_gsv_refresh(tid):
    if not get_tour(tid):
        return err('Tura ne postoji.', 404)
    con = db()
    ids = [r['gsv_id'] for r in con.execute('SELECT gsv_id FROM scenes WHERE tour_id = ? AND gsv_id IS NOT NULL', (tid,)).fetchall()]
    try:
        gsv_sync(con, tid, only_pending=True)
        gsv_status_refresh(con, ids)
    except GError as e:
        return err(str(e))
    return jsonify(ok=True, **gsv_state(tid))


@app.route(PREFIX + '/api/tours/<int:tid>/google/remove', methods=['POST'])
@api_login_required
def api_gsv_remove(tid):
    t = get_tour(tid)
    if not t:
        return err('Tura ne postoji.', 404)
    job = GJOBS.get(tid)
    if job and job.get('state') == 'run':
        return err('Slanje je u toku — sačekaj da završi.')
    con = db()
    ids = [r['gsv_id'] for r in con.execute('SELECT gsv_id FROM scenes WHERE tour_id = ? AND gsv_id IS NOT NULL', (tid,)).fetchall()]
    try:
        for k in range(0, len(ids), 20):
            gsv_call('POST', '/photos:batchDelete', body={'photoIds': ids[k:k + 20]})
    except GError as e:
        return err(str(e))
    con.execute('UPDATE scenes SET gsv_id = NULL, gsv_status = NULL, gsv_share = NULL, gsv_err = NULL, gsv_at = NULL WHERE tour_id = ?', (tid,))
    audit('gsv_remove', 'Uklonio turu „%s“ sa Google mape (%d panorama)' % (t['name'], len(ids)))
    con.commit()
    GJOBS.pop(tid, None)
    return jsonify(ok=True, **gsv_state(tid))


# ─────────────────────────── JAVNA TURA (bez prijave) ───────────────────────────
PUBLIC_FILE_RE = re.compile(r'^(s[0-9a-f]{6,}/(mob|web|thumb|card|linkimg_\d+|full_\d_\d|mr/p|mr/\d{1,2}/\d{1,3}_\d{1,3})\.jpg|plan_\d+_\d+\.(png|jpg)|logo_\d+\.png)$')
BOT_RE = re.compile(r'bot|spider|crawl|slurp|curl|wget|python|httpclient|headless|preview|facebookexternalhit|whatsapp', re.I)


def public_tour(code):
    """Tura po javnom kodu: objavljena, ili neobjavljena ako je gleda prijavljeni admin. (tura, je_li_admin_pregled)"""
    if not code or not re.match(r'^[a-z0-9]{4,16}$', code):
        return None, False
    con = db()
    t = con.execute('SELECT * FROM tours WHERE code = ?', (code,)).fetchone()
    if not t:
        t = con.execute('SELECT t.* FROM tour_links l JOIN tours t ON t.id = l.tour_id WHERE l.code = ?', (code,)).fetchone()
    if not t:
        return None, False
    if t['published']:
        return t, False
    if current_admin():
        return t, True
    return None, False


# ───────── SLIKA ZA LINK (og:image) — 14.12.2026 ─────────
# U editoru panorame: „Postavi trenutni pogled kao sliku za link“ → server iz panorame napravi 1200×630 u tačno tom
# pogledu (pravolinijska projekcija, ista matematika kao pano-viewer.js, sa ispravkom horizonta). Jedna po turi.
SHARE_W, SHARE_H = 1200, 630


def share_json(t):
    sh = _jload(t['share']) if t['share'] else None
    if not isinstance(sh, dict) or not sh.get('file'):
        return None
    return sh


def _rot(axis, a):
    c, s = math.cos(math.radians(a)), math.sin(math.radians(a))
    if axis == 'x':
        return [[1, 0, 0], [0, c, -s], [0, s, c]]
    if axis == 'y':
        return [[c, 0, s], [0, 1, 0], [-s, 0, c]]
    return [[c, -s, 0], [s, c, 0], [0, 0, 1]]


def _mm(A, B):
    return [[sum(A[i][k] * B[k][j] for k in range(3)) for j in range(3)] for i in range(3)]


def _view_mesh(yaw, pitch, fov, tilt, roll, out_w, out_h, GX=64, GY=34):
    """Mreža tačaka pogleda → normalizovane koordinate panorame (u = 0…1 po širini, bez skoka preko šava; v = 0…1)."""
    D = math.radians
    ty = math.tan(D(fov) / 2)
    tx = ty * out_w / out_h
    R = _mm(_rot('x', tilt), _rot('z', roll))
    ly, lp = D(yaw), D(pitch)
    f = (math.sin(ly) * math.cos(lp), math.sin(lp), -math.cos(ly) * math.cos(lp))
    r = (math.cos(ly), 0.0, math.sin(ly))
    u = (r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0])

    def uv(vx, vy):
        d = [f[i] + vx * tx * r[i] + vy * ty * u[i] for i in range(3)]
        n = math.sqrt(sum(c * c for c in d)) or 1
        d = [c / n for c in d]
        p = [R[0][i] * d[0] + R[1][i] * d[1] + R[2][i] * d[2] for i in range(3)]      # Rᵀ·d (kao uRt u šejderu)
        return math.atan2(p[0], -p[2]) / (2 * math.pi) + 0.5, 0.5 - math.asin(max(-1.0, min(1.0, p[1]))) / math.pi

    cu = uv(0, 0)[0]
    pts = {}
    for j in range(GY + 1):
        for i in range(GX + 1):
            x, y = uv(2.0 * i / GX - 1, 1 - 2.0 * j / GY)
            pts[i, j] = (cu + ((x - cu + 0.5) % 1.0) - 0.5, min(max(y, 0.0), 1.0))
    return pts, math.degrees(2 * math.atan(tx))


def _mesh_draw(src_img, pts, ox, oy, W, H, out_w, out_h, GX=64, GY=34):
    mesh = []
    for j in range(GY):
        for i in range(GX):
            box = (round(i * out_w / GX), round(j * out_h / GY), round((i + 1) * out_w / GX), round((j + 1) * out_h / GY))
            q = []
            for k in ((i, j), (i, j + 1), (i + 1, j + 1), (i + 1, j)):               # NW, SW, SE, NE
                q += [pts[k][0] * W - ox, min(pts[k][1] * H, H - 1.0) - oy]
            mesh.append((box, q))
    return src_img.transform((out_w, out_h), Image.MESH, mesh, Image.BICUBIC)


def render_view(sdir, s, yaw, pitch, fov, out_w=SHARE_W, out_h=SHARE_H):
    """Pogled iz panorame (fov = vertikalni, kao u prikazivaču) → PIL slika out_w×out_h.
    Ako panorama ima pločice: uzima samo pločice koje se vide, sa nivoa dovoljne oštrine (brzo i za 1000+ MP).
    Inače: web.jpg ili original (JPG se čita odmah umanjen)."""
    pts, hfov = _view_mesh(yaw, pitch, fov, s['tilt'] or 0, s['roll'] or 0, out_w, out_h)
    need = 1.4 * out_w * 360.0 / max(hfov, 1)                 # potrebna širina panorame (px)
    us = [p[0] for p in pts.values()]
    vs = [p[1] for p in pts.values()]
    m = _jload(s['mr']) if s['mr'] else None
    mdir = os.path.join(sdir, 'mr')
    if m and m.get('v') == MR_VER and os.path.isdir(mdir):
        lv = m['levels']
        li = next((i for i, w in enumerate(lv) if w >= need), len(lv) - 1)
        W, T, P = lv[li], m['tile'], m['pad']
        H, cols, rows = W // 2, lv[li] // m['tile'], (lv[li] // 2) // m['tile']
        x0, x1 = int(math.floor(min(us) * W)) - 2, int(math.ceil(max(us) * W)) + 2
        y0, y1 = max(0, int(math.floor(min(vs) * H)) - 2), min(H, int(math.ceil(max(vs) * H)) + 2)
        x1 = min(x1, x0 + W)
        c0, c1, r0, r1 = x0 // T, (x1 - 1) // T, y0 // T, min(rows - 1, (y1 - 1) // T)
        canvas = Image.new('RGB', ((c1 - c0 + 1) * T, (r1 - r0 + 1) * T))
        for rr in range(r0, r1 + 1):
            for cc in range(c0, c1 + 1):
                fn = os.path.join(mdir, str(li + 1), '%d_%d.jpg' % (rr, cc % cols))
                with Image.open(fn) as t:
                    canvas.paste(t.crop((P, P, P + T, P + T)), ((cc - c0) * T, (rr - r0) * T))
        return _mesh_draw(canvas, pts, c0 * T, r0 * T, W, H, out_w, out_h)
    src = os.path.join(sdir, s['orig_file']) if s['orig_file'] and os.path.isfile(os.path.join(sdir, s['orig_file'])) else os.path.join(sdir, 'web.jpg')
    with Image.open(src) as im0:
        nw = int(min(im0.size[0], max(4096, need)))
        if im0.format == 'JPEG':
            im0.draft('RGB', (nw, nw // 2))
        im = im0.convert('RGB')
    if im.size[0] > nw * 1.25:
        im = im.resize((nw, nw // 2), Image.LANCZOS)
    W, H = im.size
    x0, x1 = int(math.floor(min(us) * W)) - 4, int(math.ceil(max(us) * W)) + 4
    x1 = min(x1, x0 + 2 * W)
    strip = _crop_wrap(im, x0, 0, x1, H)
    del im
    return _mesh_draw(strip, pts, x0, 0, W, H, out_w, out_h)


@app.route(PREFIX + '/api/tours/<int:tid>/linkimg', methods=['POST', 'DELETE'])
@api_login_required
def api_tour_share(tid):
    t = get_tour(tid)
    if not t:
        return err('Tura ne postoji.', 404)
    con = db()
    old = share_json(t)
    if request.method == 'DELETE':
        con.execute('UPDATE tours SET share = NULL WHERE id = ?', (tid,))
        audit('tour_share', 'Vratio automatsku sliku za link — tura „%s“' % t['name'])
        con.commit()
        if old:
            try:
                os.remove(os.path.join(tour_dir(tid), old['dir'], old['file']))
            except OSError:
                pass
        return jsonify(ok=True, share=None)
    d = json_body()
    try:
        sid = int(d.get('scene_id'))
        yaw, pitch, fov = float(d.get('yaw')), float(d.get('pitch')), float(d.get('fov'))
    except (TypeError, ValueError):
        return err('Neispravan pogled.')
    s = con.execute('SELECT * FROM scenes WHERE id = ? AND tour_id = ?', (sid, tid)).fetchone()
    if not s:
        return err('Panorama ne postoji.', 404)
    if not all(map(math.isfinite, (yaw, pitch, fov))):
        return err('Neispravan pogled.')
    pitch, fov = max(-80.0, min(80.0, pitch)), max(1.0, min(120.0, fov))
    yaw = (yaw + 180.0) % 360.0 - 180.0
    sd = os.path.join(tour_dir(tid), s['dir'])
    if not os.path.isfile(os.path.join(sd, 'web.jpg')):
        return err('Za ovu panoramu nema slike na serveru.', 404)
    try:
        img = render_view(sd, s, yaw, pitch, fov)
    except Exception as e:
        app.logger.exception('slika za link')
        return err('Slika se nije mogla napraviti (%s).' % type(e).__name__, 500)
    at = int(time.time())
    fn = 'linkimg_%d.jpg' % at                           # novo ime svaki put — Viber/WhatsApp/Facebook pamte sliku po adresi
    img.save(os.path.join(sd, fn), 'JPEG', quality=86, optimize=True, progressive=True)
    sh = {'scene_id': sid, 'dir': s['dir'], 'file': fn, 'yaw': round(yaw, 2), 'pitch': round(pitch, 2), 'fov': round(fov, 2), 'at': at}
    con.execute('UPDATE tours SET share = ? WHERE id = ?', (json.dumps(sh), tid))
    audit('tour_share', 'Postavio sliku za link iz panorame „%s“ — tura „%s“' % (s['name'], t['name']))
    con.commit()
    if old and (old.get('dir'), old.get('file')) != (sh['dir'], fn):
        try:
            os.remove(os.path.join(tour_dir(tid), old['dir'], old['file']))
        except OSError:
            pass
    return jsonify(ok=True, share=sh)


def site_base():
    """https://3dtour.me — za linkove u pregledu (og:image) i kod za ugradnju."""
    return 'https://' + PUBLIC_HOST


@app.route(PREFIX + '/t/<code>')
def public_page(code):
    t, admin_preview = public_tour(code)
    if not t:
        return render_template('javna-nema.html', **page_ctx()), 404
    con = db()
    cover, cover_wh = None, None
    sh = share_json(t)
    if sh:                                             # slika za link izabrana u editoru (14.12.2026)
        cover, cover_wh = '%s%s/t/%s/m/%s/%s' % (site_base(), PREFIX, code, sh['dir'], sh['file']), (SHARE_W, SHARE_H)
    elif t['start_scene_id']:
        s = con.execute('SELECT dir FROM scenes WHERE id = ?', (t['start_scene_id'],)).fetchone()
        if s:
            cover = '%s%s/t/%s/m/%s/card.jpg' % (site_base(), PREFIX, code, s['dir'])
    return render_template('javna.html', **page_ctx(code=code, tour_name=t['name'], client=t['client'],
                                                    admin_preview=admin_preview, cover=cover, cover_wh=cover_wh,
                                                    page_url=site_base() + PREFIX + '/t/' + code))


@app.route(PREFIX + '/t/<code>/ugradnja')
def public_embed_page(code):
    """Javna stranica za klijenta: primjeri ugradnje ture u ~30 veličina, svaki sa kodom za kopiranje."""
    t, admin_preview = public_tour(code)
    if not t:
        return render_template('javna-nema.html', **page_ctx()), 404
    con = db()
    s = None
    if t['start_scene_id']:
        s = con.execute('SELECT dir, view_yaw, view_pitch FROM scenes WHERE id = ?', (t['start_scene_id'],)).fetchone()
    if not s:
        s = con.execute('SELECT dir, view_yaw, view_pitch FROM scenes WHERE tour_id = ? ORDER BY sort, id LIMIT 1',
                        (t['id'],)).fetchone()
    base = site_base() + PREFIX + '/t/' + code
    ui = ui_get(t)
    accent = ui['menu'].get('accent') if ui['menu'].get('on') else None
    if not accent or not COLOR_HEX_RE.match(str(accent)):
        accent = '#ff7a2e'
    return render_template('ugradnja.html', **page_ctx(
        code=code, tour_name=t['name'], client=t['client'], admin_preview=admin_preview,
        tour_url=base, accent=accent,
        pano=(PREFIX + '/t/' + code + '/m/' + s['dir'] + '/mob.jpg') if s else '',
        card=(base + '/m/' + s['dir'] + '/card.jpg') if s else '',
        yaw=float(s['view_yaw'] or 0) if s else 0.0, pitch=float(s['view_pitch'] or 0) if s else 0.0))


@app.route(PREFIX + '/t/<code>/data.json')
def public_data(code):
    t, admin_preview = public_tour(code)
    if not t:
        return err('Tura nije dostupna.', 404)
    full = tour_full(t['id'])
    base = '%s/t/%s/m/' % (PREFIX, code)
    pub_scenes = []
    for s in full['scenes']:
        d = s['web'].split('/')[-2]
        pub_scenes.append({
            'id': s['id'], 'floor_id': s['floor_id'], 'name': s['name'], 'x': s['x'], 'y': s['y'],
            'view_yaw': s['view_yaw'], 'view_pitch': s['view_pitch'], 'view_fov': s['view_fov'],
            'view2_yaw': s['view2_yaw'], 'view2_pitch': s['view2_pitch'], 'view2_fov': s['view2_fov'],
            'view_lock': s['view_lock'], 'turn': s['turn'],
            'tilt': s['tilt'], 'roll': s['roll'], 'plan_offset': s['plan_offset'],
            'mob': base + d + '/mob.jpg', 'web': base + d + '/web.jpg', 'thumb': base + d + '/thumb.jpg',
            'full': ({k: v for k, v in s['full'].items() if k != 'urls'} if s['full'] else None),
            'mr': (dict(s['mr'], base=base + d + '/mr/') if s['mr'] else None),
        })
        if s['full']:
            pub_scenes[-1]['full']['urls'] = [base + d + '/' + u.split('/')[-1] for u in s['full']['urls']]
    floors = []
    for f in full['floors']:
        x = {'id': f['id'], 'name': f['name'], 'plan_w': f['plan_w'], 'plan_h': f['plan_h'], 'plan_url': None,
             'area_w': f['area_w'], 'area_h': f['area_h'], 'north': f['north']}
        if f['plan_url']:
            x['plan_url'] = base + f['plan_url'].split('/')[-1]
        floors.append(x)
    hs = []
    for h in full['hotspots']:
        if h['action'] == 'scene' and not h['target_id']:
            continue                                       # ne vodi nigdje — posjetilac je ne vidi
        if h['action'] == 'url' and not h.get('url'):
            continue
        hs.append(h)
    return jsonify(ok=True, tour={'name': full['name'], 'client': full['client'], 'start_scene_id': full['start_scene_id'],
                                  'transition': full['transition'], 'turn': full['turn'],
                                  'ui': ui_json(t, base),
                                  'floors': floors, 'scenes': pub_scenes, 'hotspots': hs,
                                  'admin_preview': admin_preview})


@app.route(PREFIX + '/t/<code>/m/<path:rel>')
def public_media(code, rel):
    t, _ = public_tour(code)
    if not t or not PUBLIC_FILE_RE.match(rel):
        abort(404)
    if rel.startswith('plan_'):
        if not db().execute('SELECT 1 FROM floors WHERE tour_id = ? AND plan_file = ?', (t['id'], rel)).fetchone():
            abort(404)
    elif rel.startswith('logo_'):
        if ui_get(t).get('logo') != rel:
            abort(404)
    elif not db().execute('SELECT 1 FROM scenes WHERE tour_id = ? AND dir = ?', (t['id'], rel.split('/')[0])).fetchone():
        abort(404)
    if '/mr/' in rel:                                  # pločice: URL ima ?v=…, pa se smiju dugo keširati
        return _long_cache(send_from_directory(tour_dir(t['id']), rel))
    return send_from_directory(tour_dir(t['id']), rel)


# ── brojanje posjeta (bez kolačića, bez čuvanja IP adrese) ──
def _day_salt():
    day = time.strftime('%Y%m%d', time.gmtime())
    con = db()
    r = con.execute('SELECT v FROM kv WHERE k = ?', ('salt:' + day,)).fetchone()
    if r:
        return r['v']
    salt = secrets.token_hex(16)
    con.execute('INSERT OR IGNORE INTO kv (k, v) VALUES (?, ?)', ('salt:' + day, salt))
    con.execute("DELETE FROM kv WHERE k LIKE 'salt:%' AND k < ?", ('salt:' + time.strftime('%Y%m%d', time.gmtime(time.time() - 3 * 86400)),))
    con.commit()
    return con.execute('SELECT v FROM kv WHERE k = ?', ('salt:' + day,)).fetchone()['v']


@app.route(PREFIX + '/t/<code>/v', methods=['POST'])
def public_visit(code):
    t, admin_preview = public_tour(code)
    if not t:
        return err('Tura nije dostupna.', 404)
    ua = request.headers.get('User-Agent') or ''
    if admin_preview or current_admin() or BOT_RE.search(ua):
        return jsonify(ok=True, skip=True)                 # admini i botovi se ne broje
    try:
        d = json.loads(request.get_data(as_text=True) or '{}')
    except ValueError:
        d = {}
    if not isinstance(d, dict):
        d = {}
    a = d.get('a')
    con = db()
    nowt = now()
    sid = d.get('sid')
    if sid is not None and not con.execute('SELECT 1 FROM scenes WHERE id = ? AND tour_id = ?', (sid, t['id'])).fetchone():
        sid = None
    if a == 'start':
        ref = str(d.get('ref') or '')[:300]
        m = re.match(r'^https?://([^/:?#]+)', ref)
        ref_host = m.group(1).lower() if m else ''
        if ref_host and ref_host.endswith(request.host.split(':')[0]):
            ref_host = ''                                  # sa našeg sajta = direktno
        visitor = sha256(_day_salt() + client_ip() + ua + str(t['id']))[:20]
        key = secrets.token_urlsafe(12)
        cur = con.execute('INSERT INTO visits (tour_id, ts, last_ts, visitor, vkey, ref_host, embedded, device, country, '
                          'n_scenes, last_scene, via) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
                          (t['id'], nowt, nowt, visitor, key, ref_host[:120], 1 if d.get('emb') else 0,
                           ua_short(ua), client_country(), 1 if sid else 0, sid, code))
        vid = cur.lastrowid
        if sid:
            con.execute('INSERT INTO visit_scenes (visit_id, tour_id, scene_id, ts) VALUES (?,?,?,?)', (vid, t['id'], sid, nowt))
        con.commit()
        return jsonify(ok=True, vid=vid, key=key)
    try:
        vid = int(d.get('vid'))
    except (TypeError, ValueError):
        return err('Neispravno.', 400)
    v = con.execute('SELECT * FROM visits WHERE id = ? AND tour_id = ?', (vid, t['id'])).fetchone()
    if not v or not secrets.compare_digest(str(v['vkey'] or ''), str(d.get('key') or '')):
        return err('Neispravno.', 400)
    if nowt - v['ts'] > 6 * 3600:
        return jsonify(ok=True, stale=True)
    sec = 0
    try:
        sec = max(0, min(60, int(d.get('sec') or 0)))
    except (TypeError, ValueError):
        sec = 0
    if sec:
        last = con.execute('SELECT id FROM visit_scenes WHERE visit_id = ? ORDER BY id DESC LIMIT 1', (vid,)).fetchone()
        if last:
            con.execute('UPDATE visit_scenes SET seconds = seconds + ? WHERE id = ?', (sec, last['id']))
        con.execute('UPDATE visits SET duration = MIN(duration + ?, 14400), last_ts = ? WHERE id = ?', (sec, nowt, vid))
    if a == 'scene' and sid and sid != v['last_scene']:
        con.execute('INSERT INTO visit_scenes (visit_id, tour_id, scene_id, ts) VALUES (?,?,?,?)', (vid, t['id'], sid, nowt))
        con.execute('UPDATE visits SET n_scenes = n_scenes + 1, last_scene = ?, last_ts = ? WHERE id = ?', (sid, nowt, vid))
    con.commit()
    return jsonify(ok=True)


# ─────────────────────────── API: STATISTIKA POSJETA ───────────────────────────
def _device_kind(dev):
    return (dev or '').split(' · ')[0] or 'Nepoznato'


@app.route(PREFIX + '/api/stats/visits')
@api_login_required
def api_stats_visits():
    try:
        tz = max(-840, min(840, int(request.args.get('tz', 0))))
        days = max(1, min(366, int(request.args.get('days', 30))))
    except (TypeError, ValueError):
        tz, days = 0, 30
    tour = request.args.get('tour', 'all')
    t = now(); off = tz * 60
    today0 = ((t + off) // 86400) * 86400 - off
    start = today0 - (days - 1) * 86400
    con = db()
    where, args = 'v.ts >= ?', [start]
    if tour != 'all':
        try:
            where += ' AND v.tour_id = ?'; args.append(int(tour))
        except ValueError:
            pass
    rows = con.execute('SELECT v.*, t.name AS tour_name FROM visits v LEFT JOIN tours t ON t.id = v.tour_id WHERE ' + where,
                       args).fetchall()
    n = len(rows)
    # po danu
    daily = []
    buckets = {}
    for r in rows:
        k = (r['ts'] - start) // 86400
        b = buckets.setdefault(k, {'views': 0, 'vis': set()})
        b['views'] += 1; b['vis'].add(r['visitor'])
    for i in range(days):
        b = buckets.get(i, {'views': 0, 'vis': set()})
        daily.append({'date': time.strftime('%Y-%m-%d', time.gmtime(start + i * 86400 + off)), 'views': b['views'],
                      'visitors': len(b['vis'])})
    visitors = sum(d_['visitors'] for d_ in daily)
    dur = [r['duration'] for r in rows if r['duration'] > 0]
    def top(keyf, limit=10):
        c = {}
        for r in rows:
            k = keyf(r); c[k] = c.get(k, 0) + 1
        return [{'name': k, 'views': v_} for k, v_ in sorted(c.items(), key=lambda x: -x[1])[:limit]]
    # sobe
    vids = [r['id'] for r in rows]
    scenes = []
    exits = []
    if vids:
        q = ','.join('?' * len(vids))
        names = {r['id']: (r['name'], r['tour_id']) for r in con.execute('SELECT id, name, tour_id FROM scenes').fetchall()}
        tnames = {r['id']: r['name'] for r in con.execute('SELECT id, name FROM tours').fetchall()}
        agg = {}
        for r in con.execute('SELECT scene_id, COUNT(*) AS c, SUM(seconds) AS s FROM visit_scenes WHERE visit_id IN (%s) '
                             'GROUP BY scene_id' % q, vids).fetchall():
            agg[r['scene_id']] = (r['c'], r['s'] or 0)
        for sid_, (c, sec) in sorted(agg.items(), key=lambda x: -x[1][0])[:15]:
            nm = names.get(sid_, ('(obrisana panorama)', None))
            scenes.append({'name': nm[0], 'tour': tnames.get(nm[1], ''), 'views': c, 'seconds': sec,
                           'avg': round(sec / c) if c else 0})
        ex = {}
        for r in rows:
            if r['last_scene']:
                ex[r['last_scene']] = ex.get(r['last_scene'], 0) + 1
        for sid_, c in sorted(ex.items(), key=lambda x: -x[1])[:8]:
            exits.append({'name': names.get(sid_, ('(obrisana panorama)', None))[0], 'views': c})
    per_tour = top(lambda r: r['tour_name'] or '(obrisana tura)', 20)
    return jsonify(ok=True, days=days, summary={
        'views': n, 'visitors': visitors,
        'avg_duration': round(sum(dur) / len(dur)) if dur else 0,
        'avg_scenes': round(sum(r['n_scenes'] for r in rows) / n, 1) if n else 0,
        'embedded': sum(1 for r in rows if r['embedded']),
    }, daily=daily, scenes=scenes, exits=exits,
        refs=top(lambda r: r['ref_host'] or ('ugrađena (sajt nepoznat)' if r['embedded'] else 'direktan link')),
        devices=top(lambda r: _device_kind(r['device'])),
        countries=top(lambda r: r['country'] or '??'),
        tours=per_tour,
        tour_list=[{'id': r['id'], 'name': r['name'], 'published': bool(r['published'])}
                   for r in con.execute('SELECT id, name, published FROM tours ORDER BY name').fetchall()])


# ─────────────────────────── MEDIA (slike) ───────────────────────────
@app.route(PREFIX + '/media/<int:tid>/<path:rel>')
def media(tid, rel):
    # Faza 2: samo admini. Faza 4 dodaje javni pristup objavljenim turama.
    if not current_admin():
        abort(404)
    if rel.startswith('.') or '/.' in rel or rel.endswith('.db'):
        abort(404)
    if '/mr/' in rel:
        return _long_cache(send_from_directory(tour_dir(tid), rel))
    return send_from_directory(tour_dir(tid), rel)


# ─────────────────────────── API: STATISTIKA ───────────────────────────
@app.route(PREFIX + '/api/stats/summary')
@api_login_required
def api_stats_summary():
    con = db()
    t30 = now() - 30 * 86400
    return jsonify(ok=True, summary={
        'tours': con.execute('SELECT COUNT(*) FROM tours').fetchone()[0],
        'scenes': con.execute('SELECT COUNT(*) FROM scenes').fetchone()[0],
        'admins': con.execute('SELECT COUNT(*) FROM admins').fetchone()[0],
        'logins_30': con.execute('SELECT COUNT(*) FROM login_log WHERE ok = 1 AND ts > ?', (t30,)).fetchone()[0],
        'fails_30': con.execute('SELECT COUNT(*) FROM login_log WHERE ok = 0 AND ts > ?', (t30,)).fetchone()[0],
        'disk_mb': round(_dir_size(TOURS_DIR) / 1048576.0, 1),
    })


def _dir_size(path):
    total = 0
    for root, _dirs, files in os.walk(path):
        for f in files:
            try:
                total += os.path.getsize(os.path.join(root, f))
            except OSError:
                pass
    return total


@app.route(PREFIX + '/api/stats/logins')
@api_login_required
def api_stats_logins():
    only_fail = request.args.get('fail') == '1'
    q = ('SELECT l.*, a.name AS a_name FROM login_log l LEFT JOIN admins a ON a.id = l.admin_id '
         + ('WHERE l.ok = 0 ' if only_fail else '') + 'ORDER BY l.ts DESC LIMIT 300')
    out = []
    for r in db().execute(q).fetchall():
        out.append({
            'ts': r['ts'], 'ok': bool(r['ok']), 'username': r['username'], 'name': r['a_name'],
            'ip': r['ip'], 'country': r['country'], 'device': ua_short(r['ua']) if r['ua'] else '',
        })
    return jsonify(ok=True, logins=out)


@app.route(PREFIX + '/api/stats/audit')
@api_login_required
def api_stats_audit():
    out = []
    for r in db().execute('SELECT * FROM audit ORDER BY ts DESC, id DESC LIMIT 300').fetchall():
        out.append({'ts': r['ts'], 'admin': r['admin_name'], 'action': r['action'], 'detail': r['detail']})
    return jsonify(ok=True, audit=out)


# ─────────────────────────── API: PANEL AKTIVNOST (desno) ───────────────────────────
ONLINE_SEC = 15 * 60


@app.route(PREFIX + '/api/activity')
@api_login_required
def api_activity():
    """Sve za desni panel „Aktivnost“. ?tz = pomak lokalnog vremena od UTC u minutama (CG ljeti 120)."""
    try:
        tz = max(-840, min(840, int(request.args.get('tz', 0))))
    except (TypeError, ValueError):
        tz = 0
    t = now()
    off = tz * 60
    today0 = ((t + off) // 86400) * 86400 - off           # lokalna ponoć danas (unix)
    first_day = today0 - 13 * 86400
    con = db()
    one = lambda sql, a=(): (con.execute(sql, a).fetchone() or [0])[0] or 0

    admins = {r['id']: r for r in con.execute('SELECT * FROM admins').fetchall()}
    names = {r['username']: (r['name'] or r['username']) for r in admins.values()}

    stats = {
        'logins_today': one('SELECT COUNT(*) FROM login_log WHERE ok = 1 AND ts >= ?', (today0,)),
        'admins_7d': one('SELECT COUNT(DISTINCT admin_id) FROM login_log WHERE ok = 1 AND ts >= ?', (t - 7 * 86400,)),
        'admins_total': len(admins),
        'failed_24h': one('SELECT COUNT(*) FROM login_log WHERE ok = 0 AND ts >= ?', (t - 86400,)),
        'views_today': one('SELECT COUNT(*) FROM visits WHERE ts >= ?', (today0,)),
        'views_7d': one('SELECT COUNT(*) FROM visits WHERE ts >= ?', (t - 7 * 86400,)),
    }

    # Aktivni sada: važeće sesije, po adminu
    tours = {r['id']: r['name'] for r in con.execute('SELECT id, name FROM tours').fetchall()}
    active = {}
    for s in con.execute('SELECT * FROM sessions WHERE expires_at > ? ORDER BY COALESCE(last_seen, created_at) DESC',
                         (t,)).fetchall():
        a = admins.get(s['admin_id'])
        if not a:
            continue
        seen = s['last_seen'] or s['created_at']
        x = active.get(a['id'])
        if not x:
            active[a['id']] = {
                'name': a['name'] or a['username'], 'username': a['username'],
                'last_seen': seen, 'login_at': s['created_at'], 'expires_at': s['expires_at'],
                'device': ua_short(s['user_agent']) if s['user_agent'] else '',
                'tour': tours.get(s['last_tour_id']) if s['last_tour_id'] else None,
                'sessions': 1, 'online': (t - seen) < ONLINE_SEC,
                'is_me': a['id'] == current_admin()['id'],
            }
        else:
            x['sessions'] += 1
    active = sorted(active.values(), key=lambda x: -x['last_seen'])

    # 14 dana (lokalni dani)
    daily = []
    for i in range(14):
        d0 = first_day + i * 86400
        daily.append({
            'date': time.strftime('%Y-%m-%d', time.gmtime(d0 + off)),
            'ok': one('SELECT COUNT(*) FROM login_log WHERE ok = 1 AND ts >= ? AND ts < ?', (d0, d0 + 86400)),
            'fail': one('SELECT COUNT(*) FROM login_log WHERE ok = 0 AND ts >= ? AND ts < ?', (d0, d0 + 86400)),
            'views': one('SELECT COUNT(*) FROM visits WHERE ts >= ? AND ts < ?', (d0, d0 + 86400)),
        })

    recent = []
    for r in con.execute('SELECT * FROM login_log ORDER BY ts DESC, id DESC LIMIT 40').fetchall():
        recent.append({
            'ts': r['ts'], 'ok': bool(r['ok']), 'username': r['username'],
            'name': names.get(r['username']), 'known_user': r['username'] in names,
            'ip': r['ip'], 'country': r['country'], 'device': ua_short(r['ua']) if r['ua'] else '',
        })

    audit_rows = [{'ts': r['ts'], 'admin': r['admin_name'], 'action': r['action'], 'detail': r['detail']}
                  for r in con.execute('SELECT * FROM audit ORDER BY ts DESC, id DESC LIMIT 15').fetchall()]

    per_admin = []
    for a in admins.values():
        per_admin.append({
            'name': a['name'] or a['username'], 'username': a['username'], 'last_login': a['last_login'],
            'logins_30d': one('SELECT COUNT(*) FROM login_log WHERE ok = 1 AND admin_id = ? AND ts >= ?',
                              (a['id'], t - 30 * 86400)),
        })
    per_admin.sort(key=lambda x: -(x['last_login'] or 0))

    return jsonify(ok=True, now=t, stats=stats, active=active, daily=daily, recent=recent,
                   audit=audit_rows, per_admin=per_admin,
                   top_tours=[{'name': r['name'], 'views': r['v'], 'visitors': r['u']} for r in con.execute(
                       'SELECT t.name, COUNT(*) AS v, COUNT(DISTINCT v.visitor) AS u FROM visits v JOIN tours t '
                       'ON t.id = v.tour_id WHERE v.ts >= ? GROUP BY v.tour_id ORDER BY v DESC LIMIT 6',
                       (t - 7 * 86400,)).fetchall()],
                   tracking_since=one('SELECT MIN(ts) FROM login_log') or None, views_enabled=True)


# ─────────────────────────── SAJT 3dtour.me (prezentacija) ───────────────────────────
# Sajt živi u svom folderu sajt/ (sajt.py, templates/, static/, media/). Ako folder ne postoji ili sajt ima
# grešku — ture i panel rade normalno, samo 3dtour.me/ ne radi (greška ide u journalctl).
SAJT_DIR = os.path.join(BASE_DIR, 'sajt')
SAJT_OK = False


def _load_sajt():
    global SAJT_OK
    path = os.path.join(SAJT_DIR, 'sajt.py')
    if not os.path.isfile(path):
        app.logger.warning('Sajt: nema %s — 3dtour.me/ ne radi, ture rade normalno.', path)
        return
    try:
        import importlib.util
        spec = importlib.util.spec_from_file_location('sajt_3dtour', path)
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        mod.register(app, globals())
        SAJT_OK = True
    except Exception:                                            # noqa — sajt ne smije srušiti ture
        app.logger.exception('Sajt se nije učitao — ture rade normalno.')


_load_sajt()


# ─────────────────────────── KOMANDE (terminal) ───────────────────────────
def _ask_password():
    while True:
        p1 = getpass.getpass('Šifra (min %d znakova, ne vidi se dok kucaš): ' % MIN_PASSWORD)
        e = check_new_password(p1)
        if e:
            print('  ✗', e)
            continue
        p2 = getpass.getpass('Ponovi šifru: ')
        if p1 != p2:
            print('  ✗ Šifre se ne poklapaju, probaj ponovo.')
            continue
        return p1


def cli_create_admin():
    print('── Novi admin za %s %s ──' % (APP_NAME, BRAND))
    while True:
        name = input('Ime i prezime: ').strip()
        if name:
            break
    con = connect()
    try:
        while True:
            u = norm_username(input('Korisničko ime (mala slova, brojevi, . _ -): '))
            if not USERNAME_RE.match(u):
                print('  ✗ 3–32 znaka, samo mala slova, brojevi i . _ -')
                continue
            if con.execute('SELECT 1 FROM admins WHERE username = ?', (u,)).fetchone():
                print('  ✗ To korisničko ime već postoji.')
                continue
            break
        pw = _ask_password()
        con.execute('INSERT INTO admins (username, name, password_hash, created_at) VALUES (?,?,?,?)',
                    (u, name[:80], generate_password_hash(pw), now()))
        con.commit()
    finally:
        con.close()
    print('✓ Admin "%s" napravljen. Prijava: https://%s%s' % (u, PUBLIC_HOST, PREFIX))


def cli_reset_password(username):
    u = norm_username(username)
    con = connect()
    try:
        row = con.execute('SELECT id FROM admins WHERE username = ?', (u,)).fetchone()
        if not row:
            print('✗ Nema admina "%s". Spisak: python3 tura.py list-admins' % u)
            return 1
        pw = _ask_password()
        con.execute('UPDATE admins SET password_hash = ? WHERE id = ?', (generate_password_hash(pw), row['id']))
        con.execute('DELETE FROM sessions WHERE admin_id = ?', (row['id'],))
        con.commit()
    finally:
        con.close()
    print('✓ Šifra za "%s" promijenjena (odjavljen sa svih uređaja).' % u)
    return 0


def cli_list_admins():
    con = connect()
    try:
        rows = con.execute('SELECT * FROM admins ORDER BY id').fetchall()
    finally:
        con.close()
    if not rows:
        print('(nema admina — napravi prvog: python3 tura.py create-admin)')
        return
    for r in rows:
        ll = time.strftime('%d.%m.%Y %H:%M', time.localtime(r['last_login'])) if r['last_login'] else 'nikad'
        print('%3d  %-20s %-30s zadnja prijava: %s' % (r['id'], r['username'], r['name'], ll))


def cli_tiles(force=False):
    """Napravi punu rezoluciju (pločice) za panorame koje je još nemaju. Bezbjedno pokretati više puta."""
    init_db()
    con = connect()
    rows = con.execute('SELECT * FROM scenes ORDER BY id').fetchall()
    todo = [r for r in rows if (force or not r['full']) and (r['width'] or 0) > PANO_WEB and r['orig_file']]
    if not todo:
        print('  ✓ puna rezolucija: sve panorame su spremne')
        con.close()
        return 0
    print('Puna rezolucija — %d panorama za obradu:' % len(todo))
    bad = 0
    for i, r in enumerate(todo, 1):
        d = os.path.join(tour_dir(r['tour_id']), r['dir'])
        src = os.path.join(d, r['orig_file'])
        t0 = time.time()
        try:
            if not os.path.isfile(src):
                raise IOError('nema originala')
            m = make_tiles(src, d)
            con.execute('UPDATE scenes SET full = ? WHERE id = ?', (json.dumps(m) if m else None, r['id']))
            con.commit()
            print('  ✓ [%d/%d] %s — %s (%.1f s)' % (i, len(todo), r['name'],
                  ('%d×%d, %d pločica' % (m['w'], m['h'], m['cols'] * m['rows'])) if m else 'nije potrebno', time.time() - t0))
        except Exception as e:
            bad += 1
            print('  ✗ [%d/%d] %s — %s' % (i, len(todo), r['name'], e))
    con.close()
    return 1 if bad else 0


def cli_check():
    """Provjera da server ima sve za fazu 2 (ne mijenja ništa osim privremenog test-fajla)."""
    ok_all = True

    def line(ok, txt):
        nonlocal ok_all
        ok_all = ok_all and ok
        print(('  ✓ ' if ok else '  ✗ ') + txt)

    import PIL
    line(True, 'Pillow %s' % PIL.__version__)
    for d in ('templates', 'static', 'ture'):
        p = os.path.join(BASE_DIR, d)
        line(os.path.isdir(p) and os.access(p, os.W_OK), 'folder %s/ postoji i može se pisati' % d)
    for f in ('templates/login.html', 'templates/panel.html', 'templates/tura.html', 'templates/scena.html',
              'templates/javna.html', 'templates/javna-nema.html', 'templates/ugradnja.html',
              'static/tura.css', 'static/panel.js', 'static/tura-edit.js', 'static/pano-viewer.js',
              'static/scena-edit.js', 'static/javna.js', 'static/javna.css', 'static/jbar.js', 'static/ugradnja.js', 'static/ugradnja.css'):
        line(os.path.isfile(os.path.join(BASE_DIR, f)), f)
    # sajt 3dtour.me — svoj folder
    for f in ('sajt/sajt.py', 'sajt/templates/sajt.html', 'sajt/static/sajt.css', 'sajt/static/sajt.js',
              'sajt/static/sajt-panel.js', 'sajt/static/sajt-hero-4k.jpg', 'sajt/static/sajt-logo-a.svg'):
        line(os.path.isfile(os.path.join(BASE_DIR, f)), f)
    p = os.path.join(BASE_DIR, 'sajt', 'media')
    line(os.path.isdir(p) and os.access(p, os.W_OK), 'folder sajt/media/ postoji i može se pisati')
    line(SAJT_OK, 'sajt 3dtour.me se učitao')
    # GDAL / PDF: napravimo mali PDF Pillow-om i pretvorimo ga
    work = tempfile.mkdtemp(prefix='.check-', dir=BASE_DIR)
    try:
        src = os.path.join(work, 't.pdf')
        im = Image.new('RGB', (600, 400), 'white')
        im.paste((40, 40, 40), (50, 50, 550, 60))
        im.save(src, 'PDF', resolution=72)
        try:
            from osgeo import gdal
            line(True, 'GDAL python %s' % gdal.__version__)
        except ImportError:
            line(shutil.which('gdal_translate') is not None, 'GDAL (komanda gdal_translate)')
        name, w, h = process_plan(src, 'pdf', work, 'plan_0_0')
        line(w > 1000, 'PDF → slika radi (%d×%d)' % (w, h))
    except Exception as e:
        line(False, 'PDF → slika NE radi: %s' % e)
    finally:
        shutil.rmtree(work, ignore_errors=True)
    print('SVE OK' if ok_all else 'IMA PROBLEMA — pošalji ovaj ispis Claude-u')
    return 0 if ok_all else 1


def run_cli(argv):
    cmd = argv[1]
    if hasattr(os, 'geteuid') and os.geteuid() == 0:
        print('✗ Ne pokreći sa sudo — fajlovi bi postali vlasništvo root-a i servis ne bi mogao pisati.')
        print('  Pokreni bez sudo:  cd %s && python3 tura.py %s' % (BASE_DIR, ' '.join(argv[1:])))
        return 1
    init_db()
    if cmd == 'create-admin':
        cli_create_admin()
        return 0
    if cmd == 'reset-password':
        if len(argv) < 3:
            print('Upotreba: python3 tura.py reset-password KORISNICKO_IME')
            return 1
        return cli_reset_password(argv[2])
    if cmd == 'list-admins':
        cli_list_admins()
        return 0
    if cmd == 'check':
        return cli_check()
    if cmd == 'tiles':
        return cli_tiles(force='--sve' in argv)
    print('Nepoznata komanda. Postoje: create-admin, reset-password KORISNIK, list-admins, check, tiles')
    return 1


# ─────────────────────────── START ───────────────────────────
if __name__ == '__main__':
    if len(sys.argv) > 1:
        try:
            sys.exit(run_cli(sys.argv))
        except (KeyboardInterrupt, EOFError):
            print('\nPrekinuto.')
            sys.exit(1)
    init_db()
    threading.Thread(target=gsv_watch, daemon=True).start()
    app.run(host='0.0.0.0', port=PORT, debug=False, threaded=True)
