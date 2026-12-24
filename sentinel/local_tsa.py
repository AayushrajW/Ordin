"""A time-stamping authority made on the spot with `openssl ts`, for tests and Sentinel only (ADR 0061).

A throwaway CA and a TSA certificate with the timeStamping extended key usage, and a tiny HTTP
server that answers RFC 3161 requests by running `openssl ts -reply`. No test calls the internet.
"""
from __future__ import annotations

import os
import shutil
import subprocess
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

CONFIG = """
[ req ]
distinguished_name = dn
prompt = no
[ dn ]
CN = Ordin test
[ tsa_ext ]
basicConstraints = critical, CA:false
keyUsage = critical, digitalSignature
extendedKeyUsage = critical, timeStamping
[ ca_ext ]
basicConstraints = critical, CA:true
keyUsage = critical, keyCertSign, cRLSign
[ tsa ]
default_tsa = tsa_config
[ tsa_config ]
dir = {dir}
serial = {dir}/serial
signer_cert = {dir}/tsa.crt
certs = {dir}/ca.crt
signer_key = {dir}/tsa.key
signer_digest = sha256
default_policy = 1.2.3.4.1
digests = sha256
accuracy = secs:1
ordering = no
tsa_name = no
ess_cert_id_chain = no
ess_cert_id_alg = sha256
"""


def openssl_available() -> bool:
    return shutil.which("openssl") is not None


def _run(*args: str, cwd: Path) -> None:
    subprocess.run(["openssl", *args], cwd=cwd, check=True, capture_output=True)


class LocalTSA:
    """`url` answers requests; `ca_file` checks its stamps; `requests` counts what arrived."""

    def __init__(self, folder: Path) -> None:
        self.dir = folder
        self.requests = 0
        folder.mkdir(parents=True, exist_ok=True)
        conf = folder / "tsa.cnf"
        conf.write_text(CONFIG.format(dir=folder.as_posix()), encoding="utf-8")
        (folder / "serial").write_text("01\n", encoding="utf-8")
        _run("req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", "ca.key", "-out", "ca.crt", "-days", "2",
             "-config", "tsa.cnf", "-extensions", "ca_ext", "-subj", "/CN=Ordin test CA", cwd=folder)
        _run("req", "-newkey", "rsa:2048", "-nodes", "-keyout", "tsa.key", "-out", "tsa.csr", "-config", "tsa.cnf",
             "-subj", "/CN=Ordin test TSA", cwd=folder)
        _run("x509", "-req", "-in", "tsa.csr", "-CA", "ca.crt", "-CAkey", "ca.key", "-CAcreateserial",
             "-out", "tsa.crt", "-days", "2", "-extfile", "tsa.cnf", "-extensions", "tsa_ext", cwd=folder)
        self.ca_file = str(folder / "ca.crt")
        self.down = False
        tsa = self

        class Handler(BaseHTTPRequestHandler):
            def do_POST(self):  # noqa: N802
                tsa.requests += 1
                body = self.rfile.read(int(self.headers["Content-Length"]))
                if tsa.down:
                    self.send_response(503)
                    self.end_headers()
                    return
                query = folder / f"q{tsa.requests}.tsq"
                query.write_bytes(body)
                out = folder / f"r{tsa.requests}.tsr"
                subprocess.run(["openssl", "ts", "-reply", "-config", str(conf), "-queryfile", str(query),
                                "-out", str(out)], check=True, capture_output=True, cwd=folder)
                reply = out.read_bytes()
                self.send_response(200)
                self.send_header("Content-Type", "application/timestamp-reply")
                self.send_header("Content-Length", str(len(reply)))
                self.end_headers()
                self.wfile.write(reply)

            def log_message(self, *_):
                return

        self.server = HTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{self.server.server_port}/"
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def close(self) -> None:
        self.server.shutdown()
        os.environ.pop("ORDIN_TSA_URL", None)
