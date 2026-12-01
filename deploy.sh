#!/bin/bash
# ═══════════════════════════════════════════════════════════════════════════
#  Virtuelna tura IGNI — deploy (01.12.2026, v5: ostale .sh skripte, fontovi, odmah šalje kod na GitHub)
#  Sve što je ubačeno u /mnt/storage/tura-data/deploy/ stavi gdje treba:
#    sajt/ (folder)  → /mnt/storage/tura-data/sajt/  (sa podfolderima; sajt/media/ se NIKAD ne dira)
#    *.py            → glavni folder (tura.py)
#    *.html          → templates/
#    *.js, *.css, fontovi (woff/woff2) … → static/
#    deploy.sh       → zamijeni samu sebe
#    ostale *.sh     → glavni folder (npr. git-ogledalo.sh)
#    *.zip           → prvo se raspakuje
#  Prije kopiranja provjeri da Python fajlovi nemaju grešku (ako imaju — ne kopira NIŠTA).
#  Na kraju restartuje servis, provjeri da radi i isprazni deploy/.
#  Pokretanje (uvijek isto, BEZ sudo):   bash /mnt/storage/tura-data/deploy.sh
# ═══════════════════════════════════════════════════════════════════════════
set -u
BASE=${TURA_BASE:-/mnt/storage/tura-data}
DEP="$BASE/deploy"
G='\033[32m'; R='\033[31m'; Y='\033[33m'; B='\033[1m'; N='\033[0m'

if [ "$(id -u)" = "0" ]; then
  echo -e "${R}Pokreni BEZ sudo:${N}  bash $BASE/deploy.sh"; exit 1
fi
cd "$BASE" || { echo -e "${R}Nema foldera $BASE${N}"; exit 1; }
mkdir -p "$DEP" templates static
shopt -s nullglob

pycheck() {   # $1 = fajl
  python3 -c "import ast,sys; ast.parse(open(sys.argv[1], encoding='utf-8').read())" "$1"
}

# 1) zip → raspakuj (ako je ubačen cijeli zip)
for z in "$DEP"/*.zip; do
  if python3 -m zipfile -e "$z" "$DEP/"; then
    rm -f "$z"; echo -e "Raspakovan ${B}$(basename "$z")${N}"
  else
    echo -e "${R}Ne mogu raspakovati $(basename "$z")${N}"; exit 1
  fi
done
# zip je imao glavni folder (npr. paket-28-10b/…) → izvuci sadržaj u deploy/
for d in "$DEP"/*/; do
  n=$(basename "$d")
  [ "$n" = "sajt" ] && continue
  has=( "$d"*.py "$d"*.html "$d"deploy.sh )
  if [ -d "$d/sajt" ] || [ ${#has[@]} -gt 0 ]; then
    for f in "$d"* ; do mv -f "$f" "$DEP/"; done
    rmdir "$d" 2>/dev/null
  fi
done

# 2) provjera prije kopiranja (ako ima greška — ne kopira se ništa)
for f in "$DEP"/*.py "$DEP"/sajt/*.py; do
  if ! pycheck "$f"; then echo -e "${R}GREŠKA u $(basename "$f") — ništa nije kopirano. Javi Claude-u.${N}"; exit 1; fi
done
for f in "$DEP"/*.sh; do
  if ! bash -n "$f"; then echo -e "${R}GREŠKA u $(basename "$f") — ništa nije kopirano.${N}"; exit 1; fi
done

HAS_SAJT=0; [ -d "$DEP/sajt" ] && HAS_SAJT=1
ANY=0; for f in "$DEP"/*; do [ -f "$f" ] && ANY=1; done
if [ $HAS_SAJT -eq 0 ] && [ $ANY -eq 0 ]; then
  echo -e "${Y}U deploy/ nema fajlova — nema šta da se postavi.${N}"; exit 0
fi

# 3a) SAJT — svoj folder
if [ $HAS_SAJT -eq 1 ]; then
  echo -e "${B}Sajt → $BASE/sajt/${N}"
  mkdir -p "$BASE/sajt/templates" "$BASE/sajt/static" "$BASE/sajt/media"
  for f in "$DEP"/sajt/*; do
    n=$(basename "$f")
    if [ -f "$f" ]; then
      cp -f "$f" "$BASE/sajt/$n" && echo -e "  ${G}✓${N} sajt/$n"
    elif [ -d "$f" ] && [ "$n" != "media" ]; then
      mkdir -p "$BASE/sajt/$n"
      cnt=0
      for g in "$f"/*; do [ -f "$g" ] && cp -f "$g" "$BASE/sajt/$n/" && cnt=$((cnt+1)); done
      echo -e "  ${G}✓${N} sajt/$n/ ($cnt fajl/ova)"
    fi
  done
  rm -rf "$DEP/sajt"
  # stari raspored (paket 28-10a) — fajlovi sajta su bili među fajlovima tura → ukloni ih odatle
  if [ -f "$BASE/sajt/sajt.py" ]; then
    OLD=0
    for f in "$BASE/sajt.py" "$BASE/templates/sajt.html" "$BASE"/static/sajt.css "$BASE"/static/sajt.js "$BASE"/static/sajt-*; do
      [ -f "$f" ] && rm -f "$f" && OLD=$((OLD+1))
    done
    rm -rf "$BASE/__pycache__/sajt."* 2>/dev/null
    [ $OLD -gt 0 ] && echo -e "  ${G}✓${N} uklonjeno $OLD starih fajlova sajta iz static/ i templates/ (sad su u sajt/)"
  fi
fi

# ostali podfolderi → fajlovi u deploy/ (kao ranije)
for d in "$DEP"/*/; do
  for f in "$d"*; do [ -f "$f" ] && mv -f "$f" "$DEP/"; done
  rmdir "$d" 2>/dev/null
done

FILES=()
for f in "$DEP"/*; do [ -f "$f" ] && FILES+=("$f"); done

# 3b) kopiranje fajlova tura
if [ ${#FILES[@]} -gt 0 ]; then
  echo -e "${B}Postavljam ${#FILES[@]} fajl(ova):${N}"
fi
SKIPPED=0
for f in "${FILES[@]}"; do
  n=$(basename "$f")
  case "$n" in
    deploy.sh)
      cp -f "$f" "$BASE/.deploy.sh.new" && chmod +x "$BASE/.deploy.sh.new" && mv -f "$BASE/.deploy.sh.new" "$BASE/deploy.sh" \
        && rm -f "$f" && echo -e "  ${G}✓${N} $n → $BASE/ (nova verzija skripte)" ;;
    *.py)
      cp -f "$f" "$BASE/$n" && rm -f "$f" && echo -e "  ${G}✓${N} $n → $BASE/" ;;
    *.sh)
      cp -f "$f" "$BASE/$n" && chmod +x "$BASE/$n" && rm -f "$f" && echo -e "  ${G}✓${N} $n → $BASE/" ;;
    *.html)
      cp -f "$f" "$BASE/templates/$n" && rm -f "$f" && echo -e "  ${G}✓${N} $n → templates/" ;;
    *.js|*.css|*.png|*.svg|*.jpg|*.ico|*.woff|*.woff2|*.webp)
      cp -f "$f" "$BASE/static/$n" && rm -f "$f" && echo -e "  ${G}✓${N} $n → static/" ;;
    *)
      echo -e "  ${Y}?${N} $n — ne znam gdje ide, ostavljen u deploy/"; SKIPPED=1 ;;
  esac
done

# 4) restart + provjera
echo -e "${B}Restart servisa…${N}"
sudo systemctl restart tura || { echo -e "${R}Restart nije uspio:${N}"; sudo journalctl -u tura -n 30 --no-pager; exit 1; }
# servis se podiže 2–5 s — čekaj do 30 s
H=""
for i in $(seq 1 30); do
  sleep 1
  H=$(curl -s --max-time 3 http://localhost:8091/virtuelna_tura/health)
  echo "$H" | grep -q '"ok":true' && break
done
if echo "$H" | grep -q '"ok":true'; then
  echo -e "  ${G}✓ servis radi${N}  $H"
else
  echo -e "  ${R}✗ servis ne odgovara — zadnje poruke:${N}"; sudo journalctl -u tura -n 30 --no-pager; exit 1
fi
# sajt 3dtour.me/ (200 = radi, 404 = ugašen u Panel → Sajt)
SC=$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 -H 'Host: 3dtour.me' http://localhost:8091/)
case "$SC" in
  200) echo -e "  ${G}✓ sajt 3dtour.me/ radi${N}" ;;
  404) echo -e "  ${Y}• sajt 3dtour.me/ je ugašen (Panel → Sajt) ili se nije učitao — vidi „python3 tura.py check“ ispod${N}" ;;
  *)   echo -e "  ${R}✗ sajt 3dtour.me/ vraća $SC${N}"; sudo journalctl -u tura -n 20 --no-pager | grep -i sajt ;;
esac
python3 tura.py check
python3 tura.py tiles          # puna rezolucija za panorame koje je još nemaju (inače ne radi ništa)
# kod odmah na GitHub (inače ga cron pošalje za najviše 15 min)
if [ -f "$BASE/git-ogledalo.sh" ]; then
  if bash "$BASE/git-ogledalo.sh"; then echo -e "  ${G}✓ kod poslat na GitHub (ogledalo)${N}"
  else echo -e "  ${Y}• GitHub ogledalo nije uspjelo — vidi ~/tura-kod.log (tura radi normalno)${N}"; fi
fi
echo
if [ $SKIPPED -eq 1 ]; then echo -e "${Y}GOTOVO, ali neki fajlovi su ostali u deploy/ (vidi gore).${N}"
else echo -e "${G}${B}GOTOVO.${N} deploy/ je prazan."; fi
