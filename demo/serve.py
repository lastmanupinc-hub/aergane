#!/usr/bin/env python3
"""Serves the demo on port 8080: the page, the fishifry web build under /app/, and the drill. Reads fixed files only."""
import json
import mimetypes
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import drill  # noqa: E402

FILES = {}
for prefix, folder in (("/", drill.HOME / "demo/site"), ("/app/", drill.APP / "dist")):
    for path in sorted(folder.rglob("*")):
        if path.is_file():
            kind = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
            FILES[prefix + path.relative_to(folder).as_posix()] = (kind + ("; charset=utf-8" if kind.startswith("text/") or kind.endswith(("javascript", "json")) else ""), path.read_bytes())
for url in [u for u in FILES if u.endswith("/index.html")]:
    FILES[url[:-10]] = FILES[url]
SLOTS = threading.BoundedSemaphore(3)
RECENT = []
LOCK = threading.Lock()


class Handler(BaseHTTPRequestHandler):
    def send(self, status, kind, body, extra=()):
        self.send_response(status)
        self.send_header("content-type", kind)
        self.send_header("content-length", str(len(body)))
        self.send_header("x-content-type-options", "nosniff")
        self.send_header("referrer-policy", "no-referrer")
        self.send_header("cache-control", "no-cache")
        for name, value in extra:
            self.send_header(name, value)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def json(self, status, value):
        self.send(status, "application/json; charset=utf-8", json.dumps(value, ensure_ascii=False).encode())

    def do_GET(self):
        url = self.path.split("?")[0]
        if url == "/app":
            return self.send(308, "text/plain", b"", [("location", "/app/")])
        if url in FILES:
            return self.send(200, *FILES[url])
        self.send(404, "text/plain; charset=utf-8", b"not found")

    do_HEAD = do_GET

    def do_POST(self):
        name = self.path.removeprefix("/drill/")
        if name not in drill.DRILLS:
            return self.json(404, {"error": "no such drill"})
        with LOCK:
            now = time.time()
            RECENT[:] = [t for t in RECENT if now - t < 60]
            if len(RECENT) >= 90:
                return self.json(429, {"error": "The gate is busy. Try again in a minute."})
            RECENT.append(now)
        if not SLOTS.acquire(timeout=20):
            return self.json(503, {"error": "The gate is busy. Try again in a moment."})
        try:
            self.json(200, drill.run(name))
        finally:
            SLOTS.release()

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    print(f"serving {len(FILES)} files on 8080", flush=True)
    ThreadingHTTPServer(("0.0.0.0", int(sys.argv[1]) if len(sys.argv) > 1 else 8080), Handler).serve_forever()
