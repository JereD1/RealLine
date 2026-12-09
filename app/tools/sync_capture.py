"""Copy Social Stream's chat capture scripts into this app.

Usage:  python tools/sync_capture.py <path-to-social_stream-checkout>

Reads the upstream manifest.json, keeps every content-script entry that
targets a real website (not socialstream.ninja / localhost / file:// pages),
copies the referenced .js files into app/capture/, and writes
app/capture/manifest-lite.json, which the Rust side embeds and the UI uses
to pick the right capture script for a chat URL.
"""
import json
import shutil
import sys
from pathlib import Path

APP = Path(__file__).resolve().parent.parent
CURATED_ICONS = [
    "twitch", "youtube", "kick", "tiktok", "facebook", "instagram", "instagramlive",
    "rumble", "x", "discord", "unknown",
]


def main(upstream: Path) -> None:
    manifest = json.loads((upstream / "manifest.json").read_text(encoding="utf-8"))
    out_dir = APP / "capture"
    if out_dir.exists():
        shutil.rmtree(out_dir)
    out_dir.mkdir(parents=True)

    entries = []
    files = set()
    for cs in manifest.get("content_scripts", []):
        matches = [
            m for m in cs.get("matches", [])
            if m.startswith("https://")
            and "socialstream.ninja" not in m
            and "localhost" not in m
        ]
        if not matches:
            continue
        js = [p[2:] if p.startswith("./") else p for p in cs.get("js", [])]
        if not js:
            continue
        missing = [p for p in js if not (upstream / p).is_file()]
        if missing:
            print("skip (missing files):", missing)
            continue
        entries.append({
            "matches": matches,
            "exclude": cs.get("exclude_matches", []),
            "js": js,
            "runAt": cs.get("run_at", "document_idle"),
            "allFrames": bool(cs.get("all_frames", False)),
        })
        files.update(js)

    for rel in sorted(files):
        dst = out_dir / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(upstream / rel, dst)

    (out_dir / "manifest-lite.json").write_text(json.dumps(entries, indent=0), encoding="utf-8")

    icon_dir = APP / "overlay" / "icons"
    icon_dir.mkdir(parents=True, exist_ok=True)
    for name in CURATED_ICONS:
        src = upstream / "sources" / "images" / f"{name}.png"
        if src.is_file():
            shutil.copy2(src, icon_dir / f"{name}.png")

    print(f"{len(entries)} capture entries, {len(files)} script files copied")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(Path(sys.argv[1]).resolve())
