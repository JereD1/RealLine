"""Build the online overlay page as a folder (and zip) ready to upload to a static host.

Usage:  python app/tools/build_overlay_site.py

Writes dist/overlay-site/ and dist/overlay-site.zip:
  index.html   the overlay page (app/overlay/overlay.html)
  schema.js    overlay settings and defaults (app/ui/schema.js)
  logo.png     the RealLine logo, for the page people see when they open the site itself
  icons/       platform icons

Drag the folder onto https://app.netlify.com/drop (or upload it to any https host),
then paste the site's address into RealLine: OBS help (?) > Overlay web address.
"""
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent
APP = ROOT / "app"
OUT = ROOT / "dist" / "overlay-site"


def main():
    if OUT.exists():
        shutil.rmtree(OUT)
    (OUT / "icons").mkdir(parents=True)
    shutil.copyfile(APP / "overlay" / "overlay.html", OUT / "index.html")
    shutil.copyfile(APP / "ui" / "schema.js", OUT / "schema.js")
    shutil.copyfile(APP / "ui" / "logo.png", OUT / "logo.png")
    for icon in (APP / "overlay" / "icons").glob("*.png"):
        shutil.copyfile(icon, OUT / "icons" / icon.name)
    # Netlify: let OBS and browsers fetch fresh copies after an update.
    (OUT / "_headers").write_text("/*\n  Cache-Control: no-cache\n", encoding="utf-8")
    archive = shutil.make_archive(str(OUT), "zip", OUT)
    print("Folder:", OUT)
    print("Zip:   ", archive)


if __name__ == "__main__":
    main()
