#!/bin/bash
# ═══════════════════════════════════════════════════════════════════════════
#  git-ogledalo.sh — KOD tura (3dtour.me) → privatni GitHub (RakyatMVP/tura-kod)   01.12.2026
#
#  Šalje SAMO kod iz /mnt/storage/tura-data:
#     *.py *.sh (glavni folder) · templates/*.html · static/*.js *.css *.svg
#     sajt/*.py · sajt/templates/*.html · sajt/static/*.js *.css *.svg
#  NIKAD: baza (tura.db), ture/ (panorame, tlocrti), sajt/media/, deploy/, slike (jpg/png), .md, skriveni fajlovi.
#  Prije slanja traži lozinke/ključeve u kodu — ako nađe nešto sumnjivo, NE šalje ništa i to upiše u log.
#
#  Pokreće ga cron svakih 15 min (commit + push samo kad ima promjena).
#  Ručno:  bash /mnt/storage/tura-data/git-ogledalo.sh
#  Log:    ~/tura-kod.log
# ═══════════════════════════════════════════════════════════════════════════
set -u
SRC="${TK_SRC:-/mnt/storage/tura-data}"
REPO="${TK_REPO:-$HOME/tura-kod}"
LOG="${TK_LOG:-$HOME/tura-kod.log}"
REMOTE="${TK_REMOTE:-git@github-tura:RakyatMVP/tura-kod.git}"

ts() { date '+%Y-%m-%d %H:%M:%S'; }
log() { echo "[$(ts)] $*" >> "$LOG"; }

# jedan po jedan (ako cron krene dok prethodni još radi)
exec 9>"$HOME/.tura-kod.lock"
flock -n 9 || exit 0

if [ ! -d "$REPO/.git" ]; then
  git clone -q "$REMOTE" "$REPO" 2>>"$LOG" || { log "✗ clone nije uspio"; exit 1; }
  cd "$REPO" || exit 1
  git config user.name "peroprojektsrv"
  git config user.email "peroprojektsrv@3dtour.local"
  git checkout -q -B main 2>/dev/null
fi
cd "$REPO" || exit 1

# ── 1) kopiraj dozvoljene fajlove (sa podfolderima templates/, static/, sajt/) ──
TMP=$(mktemp -d)
pick() {   # $1 = podfolder (prazno = glavni), ostalo = obrasci
  local sub="$1"; shift
  local from="$SRC${sub:+/$sub}"
  [ -d "$from" ] || return 0
  mkdir -p "$TMP${sub:+/$sub}"
  local pat
  for pat in "$@"; do
    find "$from" -maxdepth 1 -type f -name "$pat" ! -name '.*' ! -name '*.bak*' ! -name '*.orig' ! -name '*.old' \
      ! -name '*.min.js' -size -3M -exec cp -p -t "$TMP${sub:+/$sub}" {} +
  done
}
pick ""              '*.py' '*.sh'
pick templates       '*.html'
pick static          '*.js' '*.css' '*.svg'
pick sajt            '*.py'
pick sajt/templates  '*.html'
pick sajt/static     '*.js' '*.css' '*.svg'

if [ ! -f "$TMP/tura.py" ]; then
  log "✗ NIJE POSLANO — nema $SRC/tura.py (pogrešan folder?)"; rm -rf "$TMP"; exit 2
fi

# ── 2) zaštita: lozinke / ključevi u kodu → ne šalji ništa ──
PAT='AIza[0-9A-Za-z_-]{20,}|sk-[A-Za-z0-9]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|xox[abprs]-[A-Za-z0-9-]{10,}|GOCSPX-[A-Za-z0-9_-]{10,}|rtsp://[^ "'"'"'@/]+:[^ "'"'"'@/]+@|-----BEGIN [A-Z ]*PRIVATE KEY'
HITS=$(grep -rnIE "$PAT" "$TMP" 2>/dev/null | sed -E 's#^'"$TMP"'/##' | cut -c1-120)
if [ -n "$HITS" ]; then
  log "✗ NIJE POSLANO — u kodu ima nešto što liči na lozinku/ključ:"
  echo "$HITS" | sed -E 's/(AIza|sk-|gh[pousr]_|xox[abprs]-|GOCSPX-)[A-Za-z0-9_-]+/\1***/g; s#//[^@/]*@#//***@#g' >> "$LOG"
  rm -rf "$TMP"; exit 2
fi

# ── 3) uskladi repozitorijum sa kopijom (obrisani fajlovi se brišu i u gitu) ──
find "$REPO" -mindepth 1 -path "$REPO/.git" -prune -o -type f ! -path "$REPO/.gitignore" ! -path "$REPO/README.md" -print0 | xargs -0 -r rm -f
find "$REPO" -mindepth 1 -path "$REPO/.git" -prune -o -type d -empty -print0 | xargs -0 -r rmdir 2>/dev/null
cp -rp "$TMP"/. "$REPO"/
rm -rf "$TMP"
[ -f .gitignore ] || printf '*.db\n*.db-*\n*.log\n*.jpg\n*.png\n.*\n!.gitignore\n' > .gitignore
[ -f README.md ] || printf '# tura-kod\n\nKod platforme 3D TOUR (https://3dtour.me/virtuelna_tura) — automatska kopija sa servera peroprojektsrv\n(/mnt/storage/tura-data, svakih 15 min, skripta git-ogledalo.sh). Ovdje se ništa ne mijenja ručno.\n' > README.md

git add -A
MSG=""
if ! git diff --cached --quiet; then
  N=$(git diff --cached --name-only | wc -l)
  FILES=$(git diff --cached --name-only | head -8 | tr '\n' ' ')
  git commit -q -m "$(date '+%Y-%m-%d %H:%M') · $N fajl(a): $FILES" || { log "✗ commit nije uspio"; exit 1; }
  MSG="$N fajl(a) — $FILES"
fi
# pošalji ako ima neposlatih commitova (i onih od ranije, ako push tada nije uspio)
git rev-parse -q --verify main >/dev/null || exit 0
if git rev-parse -q --verify origin/main >/dev/null && [ -z "$(git log origin/main..main --oneline 2>/dev/null)" ]; then exit 0; fi
if git push -q -u origin main 2>>"$LOG"; then
  log "✓ poslano: ${MSG:-ranije sačuvane izmjene}"
else
  log "✗ push nije uspio (mreža/ključ?) — pokušaće ponovo za 15 min"
  exit 1
fi
