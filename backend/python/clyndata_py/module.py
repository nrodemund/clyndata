"""Minimal clyndata remote-module server using only the standard library.

Implements the HTTP side of the module contract:
  GET  /health                      -> {"status": "ok"}
  POST /rpc/<service>/<method>      -> {"result": ...}   (body: {"args": [...]})
"""

from __future__ import annotations

import argparse
import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any, Callable

SERVICE = "example"


def echo(*args: Any) -> list[Any]:
    """Example method, replace with real work (scores, analytics, ...)."""
    return list(args)


METHODS: dict[str, Callable[..., Any]] = {"echo": echo}


class Handler(BaseHTTPRequestHandler):
    def _send(self, status: int, payload: Any) -> None:
        body = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:  # noqa: N802
        if self.path == "/health":
            self._send(200, {"status": "ok", "service": SERVICE})
        else:
            self._send(404, {"error": "not_found"})

    def do_POST(self) -> None:  # noqa: N802
        parts = self.path.strip("/").split("/")
        if len(parts) != 3 or parts[0] != "rpc" or parts[1] != SERVICE or parts[2] not in METHODS:
            self._send(404, {"error": "unknown_method"})
            return
        length = int(self.headers.get("content-length") or 0)
        data = json.loads(self.rfile.read(length) or b"{}")
        self._send(200, {"result": METHODS[parts[2]](*data.get("args", []))})


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--host", default="0.0.0.0")
    parser.add_argument("--port", type=int, default=8090)
    args = parser.parse_args()
    ThreadingHTTPServer((args.host, args.port), Handler).serve_forever()


if __name__ == "__main__":
    main()
