"""Serve the web app locally: python serve.py  ->  http://localhost:8765
Only needed for local testing; any static host (GitHub Pages, Netlify) works too.
Sets JS/WASM MIME types explicitly because Windows' registry often maps .js to text/plain."""
import http.server, sys
from pathlib import Path

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8765


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map,
                      ".js": "text/javascript", ".mjs": "text/javascript",
                      ".wasm": "application/wasm", ".css": "text/css", ".task": "application/octet-stream"}

    def __init__(self, *a, **kw):
        super().__init__(*a, directory=str(Path(__file__).parent), **kw)


print(f"Face Ratios running at http://localhost:{PORT}  (Ctrl+C to stop)")
http.server.ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
