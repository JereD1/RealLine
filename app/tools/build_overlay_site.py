"""Build the online overlay page as a folder (and zip) ready to upload to a static host.

Usage:  python app/tools/build_overlay_site.py

Writes dist/overlay-site/ and dist/overlay-site.zip:
  index.html   the overlay page (app/overlay/overlay.html) with the RealLine website (app/site)
               added for people who open the address itself, without an overlay session code
  schema.js    overlay settings and defaults (app/ui/schema.js)
  logo.png     the RealLine logo
  img/         pictures and the video for the website
  fonts/       the website's font (Inter with Latin letters only, SIL Open Font License)
  icons/       platform icons

Drag the folder onto https://app.netlify.com/drop (or upload it to any https host),
then paste the site's address into RealLine: Set up OBS > Host the overlay page yourself.
"""
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent
APP = ROOT / "app"
OUT = ROOT / "dist" / "overlay-site"


def build_page():
    """The overlay page with the website's parts put in at its three <!-- site:... --> marks."""
    page = (APP / "overlay" / "overlay.html").read_text(encoding="utf-8")
    site = {name: (APP / "site" / name).read_text(encoding="utf-8")
            for name in ("head.html", "home.html", "site.css", "site.js")}
    parts = {
        "<title>Chat overlay</title>": "",
        "<!-- site:head -->": site["head.html"] + "<style>\n" + site["site.css"] + "</style>",
        "<!-- site:page -->": site["home.html"],
        "<!-- site:script -->": "<script>\n" + site["site.js"] + "</script>",
    }
    for mark, part in parts.items():
        if page.count(mark) != 1:
            raise SystemExit(f"overlay.html should have exactly one {mark!r}")
        page = page.replace(mark, part)
    return page


def main():
    if OUT.exists():
        shutil.rmtree(OUT)
    (OUT / "icons").mkdir(parents=True)
    (OUT / "index.html").write_text(build_page(), encoding="utf-8", newline="\n")
    shutil.copytree(APP / "site" / "img", OUT / "img")
    shutil.copytree(APP / "site" / "fonts", OUT / "fonts")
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
