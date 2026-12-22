from __future__ import annotations

import importlib.util
import json
import os
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


TOOLS = Path(__file__).parents[1]
SPEC = importlib.util.spec_from_file_location("zotquery", TOOLS / "zotquery.py")
zotquery = importlib.util.module_from_spec(SPEC)
assert SPEC.loader
SPEC.loader.exec_module(zotquery)

TITLE = "Épissage et ge\u0301nome – β"  # accent combinant : absent des pages de codes de Windows
CAN_RENDER = all(importlib.util.find_spec(name) for name in ("pypdfium2", "PIL"))


class ZotQueryTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.zdir, self.base = self.root / "Zotero", self.root / "Liés"
        self.zdir.mkdir()
        self.pdf = self.base / "Biologie" / "L’épissage.pdf"
        self.pdf.parent.mkdir(parents=True)
        self.pdf.write_bytes(b"%PDF-1.4")
        con = sqlite3.connect(self.zdir / "zotero.sqlite")
        con.executescript(
            "CREATE TABLE itemTypes(itemTypeID, typeName); INSERT INTO itemTypes VALUES (1,'presentation'),(2,'attachment');"
            "CREATE TABLE items(itemID, itemTypeID, key); INSERT INTO items VALUES (1,1,'ITEM2345'),(2,2,'ATTA2345');"
            "CREATE TABLE itemAttachments(itemID, parentItemID, contentType, path);"
            "INSERT INTO itemAttachments VALUES (2,1,'application/pdf','attachments:Biologie/L’épissage.pdf');"
            "CREATE TABLE deletedItems(itemID); CREATE TABLE fields(fieldID, fieldName); INSERT INTO fields VALUES (1,'title');"
            "CREATE TABLE itemDataValues(valueID, value); CREATE TABLE itemData(itemID, fieldID, valueID); INSERT INTO itemData VALUES (1,1,1);"
            "CREATE TABLE creators(creatorID, firstName, lastName); CREATE TABLE itemCreators(itemID, creatorID, orderIndex);"
            "CREATE TABLE collections(collectionID, collectionName); CREATE TABLE collectionItems(itemID, collectionID);"
            "CREATE TABLE tags(tagID, name); CREATE TABLE itemTags(itemID, tagID);")
        con.execute("INSERT INTO itemDataValues VALUES (1, ?)", (TITLE,))
        con.commit()
        con.close()

    def run_tool(self, name, *args, stdin=None):
        """Lance l'outil comme sous Windows : entrée et sorties en cp1252 par défaut."""
        env = {**os.environ, "PYTHONIOENCODING": "cp1252", "PYTHONUTF8": "0",
               "ZOTERO_DIR": str(self.zdir), "ZOTERO_BASE_DIR": str(self.base),
               **dict.fromkeys(("TMPDIR", "TEMP", "TMP"), str(self.root))}
        return subprocess.run([sys.executable, str(TOOLS / name), *args], input=stdin, env=env, capture_output=True)

    def test_accents_survive_a_windows_console(self):
        done = self.run_tool("zotquery.py", "list")
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertIn(TITLE, done.stdout.decode("utf-8"))

    def test_client_reads_utf8_payloads_from_stdin(self):
        payload = json.dumps({"title": TITLE}, ensure_ascii=False)
        for prefix in (b"", b"\xef\xbb\xbf", b"\xef\xbb\xbf" * 2):  # PowerShell : aucune, une ou deux marques
            done = self.run_tool("zot.py", "create_item", "-", "--prepare", stdin=prefix + payload.encode("utf-8"))
            self.assertEqual(done.returncode, 0, done.stderr)
            self.assertEqual(json.loads(done.stdout.decode("utf-8"))["args"]["title"], TITLE)

    def test_pdf_is_found_by_item_key_attachment_key_or_path(self):
        for target in ("ITEM2345", "atta2345", str(self.pdf)):
            self.assertEqual(Path(zotquery.find_pdf(target, self.zdir, self.base)), self.pdf)

    def test_missing_pdf_is_reported(self):
        for target in ("NOPE2345", str(self.root / "absent.pdf")):
            with self.assertRaises(SystemExit):
                zotquery.find_pdf(target, self.zdir, self.base)

    @unittest.skipUnless(CAN_RENDER, "pypdfium2 et pillow absents")
    def test_page_and_zone_are_saved_as_png(self):
        import PIL.Image
        import pypdfium2
        document = pypdfium2.PdfDocument.new()
        document.new_page(800, 400)
        document.save(self.pdf)
        document.close()
        names = set()
        for args, size in ((("ITEM2345", "1"), (1540, 770)), (("ITEM2345", "1", "50,0,100,100"), (1540, 1540)),
                           (("ITEM2345", "1", "0,0,50,100"), (1540, 1540)), ((str(self.pdf), "1"), (1540, 770))):
            done = self.run_tool("zotquery.py", "page", *args)
            self.assertEqual(done.returncode, 0, done.stderr)
            png = Path(done.stdout.decode("utf-8").split(" : ")[-1].strip())
            names.add(png.name)
            self.assertTrue(png.name.isascii(), png.name)
            with PIL.Image.open(png) as image:
                self.assertEqual(image.size, size)
        self.assertEqual(len(names), 4, "chaque page ou zone a son propre fichier")
        for bad in (("2",), ("0",), ("1", "1,2"), ("1", "50,0,20,100"), ()):
            self.assertEqual(self.run_tool("zotquery.py", "page", "ITEM2345", *bad).returncode, 1, bad)
        listed = self.run_tool("zotquery.py", "pages", "ITEM2345").stdout.decode("utf-8")
        self.assertIn("p. 1 : (pas de texte : page en image)", listed)


if __name__ == "__main__":
    unittest.main()
