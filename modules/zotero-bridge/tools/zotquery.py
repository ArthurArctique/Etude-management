#!/usr/bin/env python3
"""zotquery — secours hors ligne EN LECTURE SEULE pour Zotero.

Utiliser normalement ``zot.py search_items`` et ``zot.py get_items``. Ce programme
reste disponible lorsque Zotero ou le bridge n'est pas lancé. Il crée un instantané
cohérent avec l'API de sauvegarde SQLite, puis ouvre cet instantané en lecture seule.

Détection des chemins (surchargeable par variables d'environnement) :
  ZOTERO_DIR       dossier contenant zotero.sqlite   (défaut : ~/Zotero)
  ZOTERO_BASE_DIR  base des fichiers LIÉS             (auto-détecté)

Commandes :
  list                     liste les références + chemins PDF (100 max par défaut)
  search <termes...>       recherche (titre, auteurs, résumé, tags, collections)
  path <clé|bout de titre> chemin(s) absolu(s) du/des PDF d'une référence
  collections              liste des collections et nb d'items
  pages <PDF> [texte]      pages du PDF, ou seulement celles qui contiennent ce texte
  page <PDF> <N> [zone]    image PNG de la page N ; zone = gauche,haut,droite,bas en %
                           <PDF> : clé d'élément, clé de pièce jointe ou chemin du fichier
Options : --json · --pdf-only · --limit N · --all
"""
import argparse
import json
import os
import re
import shutil
import sqlite3
import sys
import tempfile
import time
from pathlib import Path

FULL_PAGE = "0,0,100,100"

# --------------------------------------------------------------------------- #
# Détection des chemins (multi-plateforme : macOS / Windows / Linux)
# --------------------------------------------------------------------------- #
def find_zotero_dir() -> Path:
    env = os.environ.get("ZOTERO_DIR")
    if env:
        return Path(env).expanduser()
    return Path.home() / "Zotero"  # même défaut sur macOS et Windows


def find_base_dir() -> Path:
    env = os.environ.get("ZOTERO_BASE_DIR")
    if env:
        return Path(env).expanduser()
    home = Path.home()
    candidates = [
        home / "Library" / "Mobile Documents" / "com~apple~CloudDocs" / "Zotero",  # macOS iCloud
        home / "iCloudDrive" / "Zotero",   # Windows iCloud (défaut)
        home / "iCloud Drive" / "Zotero",
    ]
    for c in candidates:
        if c.exists():
            return c
    return candidates[0]  # macOS par défaut, à surcharger via ZOTERO_BASE_DIR


# --------------------------------------------------------------------------- #
# Ouverture sûre (copie -> read-only)
# --------------------------------------------------------------------------- #
def open_db(zdir: Path):
    src = zdir / "zotero.sqlite"
    if not src.exists():
        sys.exit(f"[zotquery] zotero.sqlite introuvable dans {zdir}\n"
                 f"           -> définis la variable ZOTERO_DIR.")
    tmp = Path(tempfile.mkdtemp(prefix="zotquery_"))
    snapshot = tmp / src.name
    source = None
    destination = None
    snapshot_error = None
    deadline = time.monotonic() + 5

    def stop_if_busy(status, remaining, total):
        if time.monotonic() > deadline:
            raise TimeoutError("Zotero maintient la base active")

    try:
        source = sqlite3.connect(f"file:{src}?mode=ro", uri=True, timeout=2)
        destination = sqlite3.connect(snapshot)
        source.backup(destination, pages=256, progress=stop_if_busy, sleep=0.05)
    except (sqlite3.Error, TimeoutError) as exc:
        snapshot_error = exc
    finally:
        if destination is not None:
            destination.close()
        if source is not None:
            source.close()
    if snapshot_error is not None:
        shutil.rmtree(tmp, ignore_errors=True)
        sys.exit(
            f"[zotquery] instantané indisponible : {snapshot_error}. "
            "Utilise zot.py pendant que Zotero est ouvert, ou ferme Zotero avant le secours hors ligne."
        )
    con = sqlite3.connect(f"file:{snapshot}?mode=ro", uri=True)
    con.row_factory = sqlite3.Row
    return con, tmp


# --------------------------------------------------------------------------- #
# Briques de requête
# --------------------------------------------------------------------------- #
def field(con, item_id, name):
    r = con.execute(
        "SELECT idv.value FROM itemData id "
        "JOIN itemDataValues idv ON idv.valueID = id.valueID "
        "JOIN fields f ON f.fieldID = id.fieldID "
        "WHERE id.itemID = ? AND f.fieldName = ?", (item_id, name)).fetchone()
    return r[0] if r else None


def creators(con, item_id):
    rows = con.execute(
        "SELECT c.lastName, c.firstName FROM itemCreators ic "
        "JOIN creators c ON c.creatorID = ic.creatorID "
        "WHERE ic.itemID = ? ORDER BY ic.orderIndex", (item_id,)).fetchall()
    out = []
    for last, first in rows:
        name = (last or "").strip()
        if first:
            name = f"{name}, {first}".strip(", ")
        if name:
            out.append(name)
    return out


def collections_of(con, item_id):
    rows = con.execute(
        "SELECT col.collectionName FROM collectionItems ci "
        "JOIN collections col ON col.collectionID = ci.collectionID "
        "WHERE ci.itemID = ?", (item_id,)).fetchall()
    return [r[0] for r in rows]


def tags_of(con, item_id):
    rows = con.execute(
        "SELECT t.name FROM itemTags it JOIN tags t ON t.tagID = it.tagID "
        "WHERE it.itemID = ?", (item_id,)).fetchall()
    return [r[0] for r in rows]


def resolve(path, key, zdir, base):
    """Résout un chemin de pièce jointe Zotero -> chemin absolu du fichier."""
    if not path:
        return None
    if path.startswith("storage:"):
        return str(zdir / "storage" / key / path[len("storage:"):])
    if path.startswith("attachments:"):
        return str(base / path[len("attachments:"):])
    return path  # fichier lié en chemin absolu (pas de base directory)


def attachments(con, parent_id, zdir, base):
    rows = con.execute(
        "SELECT att.key AS key, ia.contentType AS ct, ia.path AS path "
        "FROM itemAttachments ia JOIN items att ON att.itemID = ia.itemID "
        "WHERE ia.parentItemID = ? "
        "AND ia.itemID NOT IN (SELECT itemID FROM deletedItems)",
        (parent_id,)).fetchall()
    return [{"key": r["key"], "contentType": r["ct"],
             "abspath": resolve(r["path"], r["key"], zdir, base)} for r in rows]


def top_level_items(con):
    return con.execute(
        "SELECT i.itemID AS id, i.key AS key, it.typeName AS type "
        "FROM items i JOIN itemTypes it ON it.itemTypeID = i.itemTypeID "
        "WHERE it.typeName NOT IN ('attachment','note','annotation') "
        "AND i.itemID NOT IN (SELECT itemID FROM deletedItems) "
        "ORDER BY i.itemID").fetchall()


def build_record(con, row, zdir, base):
    iid = row["id"]
    atts = attachments(con, iid, zdir, base)
    pdfs = [a["abspath"] for a in atts if a["contentType"] == "application/pdf"]
    return {
        "key": row["key"],
        "type": row["type"],
        "title": field(con, iid, "title"),
        "date": field(con, iid, "date"),
        "creators": creators(con, iid),
        "collections": collections_of(con, iid),
        "tags": tags_of(con, iid),
        "abstract": field(con, iid, "abstractNote"),
        "pdfs": pdfs,
        "attachments": atts,
    }


# --------------------------------------------------------------------------- #
# Affichage
# --------------------------------------------------------------------------- #
def exists_mark(p):
    try:
        return "OK " if p and Path(p).exists() else "ABS"
    except OSError:
        return " ? "


def print_record(rec, pdf_only=False):
    if pdf_only:
        for p in rec["pdfs"]:
            print(p)
        return
    print(f"[{rec['key']}] {rec['title'] or '(sans titre)'}")
    if rec["creators"]:
        print(f"    Auteurs    : {'; '.join(rec['creators'])}")
    meta = [x for x in (rec["date"], rec["type"]) if x]
    if meta:
        print(f"    Infos      : {' · '.join(meta)}")
    if rec["collections"]:
        print(f"    Collections: {', '.join(rec['collections'])}")
    if rec["tags"]:
        print(f"    Tags       : {', '.join(rec['tags'])}")
    for p in rec["pdfs"]:
        print(f"    PDF [{exists_mark(p)}] : {p}")
    print()


def searchable(rec):
    parts = [rec["title"] or "", rec["abstract"] or "",
             " ".join(rec["creators"]), " ".join(rec["collections"]),
             " ".join(rec["tags"])]
    return " ".join(parts).lower()


# --------------------------------------------------------------------------- #
# Pages d'un PDF : texte et image
# --------------------------------------------------------------------------- #
def find_pdf(target, zdir, base):
    """Chemin du PDF désigné par une clé Zotero (élément ou pièce jointe) ou par son chemin."""
    if target.lower().endswith(".pdf"):
        paths = [str(Path(target).expanduser())]
    else:
        con, tmp = open_db(zdir)
        try:
            rows = con.execute(
                "SELECT att.key AS key, ia.path AS path FROM itemAttachments ia "
                "JOIN items att ON att.itemID = ia.itemID "
                "LEFT JOIN items parent ON parent.itemID = ia.parentItemID "
                "WHERE ia.contentType = 'application/pdf' AND ? IN (att.key, parent.key) "
                "AND ia.itemID NOT IN (SELECT itemID FROM deletedItems) "
                "ORDER BY ia.itemID", (target.upper(),)).fetchall()
        finally:
            con.close()
            shutil.rmtree(tmp, ignore_errors=True)
        paths = [resolve(r["path"], r["key"], zdir, base) for r in rows]
        if not paths:
            sys.exit(f"[zotquery] aucun PDF pour la clé « {target} ».")
    for p in paths:
        if p and Path(p).is_file():
            return p
    sys.exit(f"[zotquery] PDF absent de cet ordinateur : {paths[0]}")


def open_pdf(path):
    try:
        import PIL.Image  # noqa: F401  (utilisé par pypdfium2 pour créer l'image)
        import pypdfium2
    except ImportError:
        python = "python.exe" if os.name == "nt" else "bin/python3"
        codex = sorted(Path.home().glob(f".cache/codex-runtimes/*/dependencies/python/{python}"))
        sys.exit("[zotquery] ce Python n'a pas les modules pypdfium2 et pillow.\n           -> "
                 + (f"relance la même commande avec le Python de Codex : {codex[0]}" if codex
                    else "installe-les : python3 -m pip install pypdfium2 pillow"))
    try:
        return pypdfium2.PdfDocument(path)
    except Exception as exc:
        sys.exit(f"[zotquery] PDF illisible ({exc}) : {path}\n           -> s'il est seulement "
                 "en ligne (iCloud, OneDrive…), l'ouvrir une fois puis recommencer.")


def print_pages(pdf, path, words, limit):
    print(f"{Path(path).name} : {len(pdf)} pages")
    shown = 0
    for number in range(1, len(pdf) + 1):
        text = " ".join(pdf[number - 1].get_textpage().get_text_range().split())
        at = text.lower().find(words.lower())
        if at < 0:
            continue
        shown += 1
        if shown > limit:
            print(f"... (limite de {limit} pages, voir --limit)")
            break
        print(f"p. {number} : {text[max(0, at - 30):at + 110] or '(pas de texte : page en image)'}")
    if not shown:
        print("Texte absent du PDF. Les mots d'une figure peuvent manquer : regarder les pages avec « page ».")


def save_page(pdf, path, name, number, zone):
    try:
        left, top, right, bottom = (float(v) / 100 for v in zone.split(","))
        if not (0 <= left < right <= 1 and 0 <= top < bottom <= 1):
            raise ValueError
    except ValueError:
        sys.exit("[zotquery] zone attendue : gauche,haut,droite,bas en %, par exemple 0,50,100,100.")
    if not number.isdecimal() or not 1 <= int(number) <= len(pdf):
        sys.exit(f"[zotquery] page {number} absente : le document a {len(pdf)} pages.")
    page = pdf[int(number) - 1]
    width, height = page.get_size()
    # 1540 px : assez pour lire une diapositive, sans dépasser ce que les modèles regardent.
    scale = 1540 / max(width * (right - left), height * (bottom - top))
    image = page.render(scale=min(scale, 8)).to_pil()
    image = image.crop((round(left * image.width), round(top * image.height),
                        round(right * image.width), round(bottom * image.height)))
    out = Path(tempfile.gettempdir()) / "zotero-pages"
    out.mkdir(exist_ok=True)
    # Nom sans accent ni apostrophe (facile à recopier), différent pour chaque zone.
    name = f"{name}-p{number}-{'' if zone == FULL_PAGE else zone}"
    png = out / (re.sub(r"[^A-Za-z0-9.]+", "-", name).strip("-") + ".png")
    image.save(png)
    print(f"{Path(path).name}, page {number} sur {len(pdf)} ({image.width}x{image.height})")
    print(f"Image à ouvrir : {png}")


# --------------------------------------------------------------------------- #
# Point d'entrée
# --------------------------------------------------------------------------- #
def main():
    ap = argparse.ArgumentParser(description="Accès lecture seule à Zotero")
    ap.add_argument("command", choices=["list", "search", "path", "collections", "pages", "page"])
    ap.add_argument("terms", nargs="*")
    ap.add_argument("--json", action="store_true", help="sortie JSON")
    ap.add_argument("--pdf-only", action="store_true", help="n'affiche que les chemins PDF")
    ap.add_argument("--limit", type=int, default=100, help="nombre maximal de résultats")
    ap.add_argument("--all", action="store_true", help="désactive la limite")
    args = ap.parse_args()

    if args.limit < 1:
        ap.error("--limit doit être supérieur ou égal à 1")

    zdir, base = find_zotero_dir(), find_base_dir()

    if args.command in ("pages", "page"):
        if not args.terms or (args.command == "page" and len(args.terms) not in (2, 3)):
            sys.exit("[zotquery] usage : pages <clé|chemin.pdf> [texte]  ou  page <clé|chemin.pdf> <N> [zone].")
        target, rest = args.terms[0], args.terms[1:]
        path = find_pdf(target, zdir, base)
        pdf = open_pdf(path)
        try:
            if args.command == "pages":
                print_pages(pdf, path, " ".join(rest), sys.maxsize if args.all else args.limit)
            else:
                save_page(pdf, path, Path(target).stem, rest[0], rest[1] if len(rest) == 2 else FULL_PAGE)
        finally:
            pdf.close()
        return

    con, tmp = open_db(zdir)
    try:
        if args.command == "collections":
            rows = con.execute(
                "SELECT col.collectionName, COUNT(ci.itemID) "
                "FROM collections col "
                "LEFT JOIN collectionItems ci ON ci.collectionID = col.collectionID "
                "GROUP BY col.collectionID ORDER BY col.collectionName").fetchall()
            if args.json:
                print(json.dumps([{"name": r[0], "items": r[1]} for r in rows],
                                 ensure_ascii=False, indent=2))
            else:
                for name, n in rows:
                    print(f"  {n:>3}  {name}")
            return

        records = [build_record(con, r, zdir, base) for r in top_level_items(con)]

        if args.command == "search":
            q = " ".join(args.terms).lower().strip()
            if not q:
                sys.exit("[zotquery] search : précise un terme.")
            records = [r for r in records if all(w in searchable(r) for w in q.split())]

        if args.command == "path":
            key = " ".join(args.terms).strip()
            if not key:
                sys.exit("[zotquery] path : précise une clé ou un bout de titre.")
            match = [r for r in records if r["key"].lower() == key.lower()]
            if not match:
                match = [r for r in records if key.lower() in (r["title"] or "").lower()]
            pdf_count = 0
            for r in match:
                for p in r["pdfs"]:
                    print(p)
                    pdf_count += 1
            if not match:
                sys.exit(f"[zotquery] aucune référence pour « {key} ».")
            if not pdf_count:
                sys.exit(f"[zotquery] référence trouvée, mais aucun PDF associé pour « {key} ».")
            return

        if not args.all:
            records = records[:args.limit]

        if args.json:
            print(json.dumps(records, ensure_ascii=False, indent=2))
        else:
            if not records:
                print("(aucune référence)")
            for r in records:
                print_record(r, pdf_only=args.pdf_only)
    finally:
        con.close()
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    for stream in (sys.stdout, sys.stderr):  # Windows : sa page de codes fait planter certains accents
        stream.reconfigure(encoding="utf-8")
    main()
