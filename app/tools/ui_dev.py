"""Show the app's screens in a browser, without building the app.

Usage:  python app/tools/ui_dev.py     then open http://127.0.0.1:5179

Port 5179 serves the app's window (app/ui). app.js uses its built-in stand-in for the app's core
there, and starts without chats. Port 8789 stands in for the app's overlay server, with the
overlay page and the platform icons. Close RealLine first: it uses that port too.
Add ?platform=android or ?platform=ios to see a phone's notices.
"""
import http.server
import mimetypes
import threading
from pathlib import Path

APP = Path(__file__).resolve().parent.parent
for ext, kind in ((".js", "text/javascript"), (".woff2", "font/woff2"), (".webp", "image/webp")):
    mimetypes.add_type(kind, ext)


class Files(http.server.SimpleHTTPRequestHandler):
    """Files from one folder, always fresh, and allowed to be read by the other port's pages."""
    names = {}

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        self.send_header("Access-Control-Allow-Origin", "*")
        super().end_headers()

    def log_message(self, *args):
        pass

    def translate_path(self, path):
        name = path.split("?")[0]
        return str(self.names[name]) if name in self.names else super().translate_path(path)


class Overlay(Files):
    names = {"/overlay": APP / "overlay" / "overlay.html", "/schema.js": APP / "ui" / "schema.js"}

    def guess_type(self, path):
        return "text/html; charset=utf-8" if str(path).endswith("overlay.html") else super().guess_type(path)


def serve(port, handler, folder):
    http.server.ThreadingHTTPServer.request_queue_size = 64
    server = http.server.ThreadingHTTPServer(("127.0.0.1", port), lambda *a: handler(*a, directory=str(folder)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server


if __name__ == "__main__":
    serve(8789, Overlay, APP / "overlay")
    serve(5179, Files, APP / "ui")
    print("The app's screens: http://127.0.0.1:5179   (Ctrl+C to stop)", flush=True)
    try:
        threading.Event().wait()
    except KeyboardInterrupt:
        pass
