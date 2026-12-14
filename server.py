#!/usr/bin/env python3
"""Loopback HTTP server for the Telegram MTProto panel."""
import email.policy
import json
import mimetypes
import os
import re
import shutil
import struct
import threading
from email.parser import BytesParser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, unquote, urlsplit

from jobs import Jobs, safe_name
from runtime import ROOT, Runtime, integer, put_json

os.umask(0o077)
runtime = Runtime()
jobs = Jobs(runtime)
servers_file = ROOT / "config/servers.json"
public = ROOT / "public"
operation_lock = threading.RLock()
serialized_requests = frozenset({
    "/api/servers", "/api/media/download", "/api/media/upload",
    "/api/chat-exports", "/api/chat-exports/delete",
})
PORT = int(os.getenv("TELEGRAM_UI_PORT", "8089"))
LOOPBACK_HOSTS = {f"127.0.0.1:{PORT}", f"localhost:{PORT}"}

class Handler(BaseHTTPRequestHandler):
    def answer(self, data, status=200):
        reply = json.dumps(data, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(reply)))
        self.end_headers()
        self.wfile.write(reply)

    def serve_file(self, path, *, attachment=None):
        if not path.is_file():
            raise ValueError("File not found")
        self.send_response(200)
        self.send_header("Content-Type", mimetypes.guess_type(attachment or path.name)[0] or "application/octet-stream")
        self.send_header("Content-Length", str(path.stat().st_size))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; frame-ancestors 'none'")
        if attachment:
            self.send_header("Content-Disposition", f'attachment; filename="{safe_name(attachment)}"')
        self.end_headers()
        with path.open("rb") as stream:
            shutil.copyfileobj(stream, self.wfile)

    def check_origin(self):
        host = self.headers.get("Host")
        origin = self.headers.get("Origin")
        if host not in LOOPBACK_HOSTS or (origin is not None and origin != "http://" + host):
            self.answer({"ok": False, "error": "Use the local Telegram panel origin"}, 403)
            return False
        return True

    def do_GET(self):
        if not self.check_origin():
            return
        try:
            url = urlsplit(self.path)
            path = unquote(url.path)
            if path == "/":
                self.serve_file(public / "index.html")
                return
            asset = re.fullmatch(r"/assets/([\w.-]+)", path)
            if asset and asset[1] not in (".", ".."):
                self.serve_file(public / "assets" / asset[1])
                return
            result = self.get_api(path, parse_qs(url.query))
            if result is not None:
                self.answer({"ok": True, "data": result})
        except (BrokenPipeError, ConnectionResetError):
            return
        except (ValueError, KeyError) as error:
            self.answer({"ok": False, "error": str(error)}, 404)

    def get_api(self, path, query):
        if path == "/api/status":
            return runtime.status()
        if path == "/api/sessions":
            return runtime.sessions()
        if path == "/api/servers":
            return json.loads(servers_file.read_text())
        if path == "/api/traffic":
            name = query["session"][0]
            runtime.directory(name)
            after = int(query.get("after", [0])[0])
            with runtime.lock:
                return [item for item in runtime.events.get(name, ()) if item["id"] > after]
        if path == "/api/media/jobs":
            return jobs.list(False)
        if path == "/api/chat-exports":
            return jobs.list(True)
        match = re.fullmatch(r"/api/(media/jobs|downloads|chat-exports)/([a-f0-9]{32})(?:/(view|download|media)/?([\w.-]+)?)?", path)
        if match is None:
            raise ValueError("Unknown route")
        area, identity, action, media = match.groups()
        job = jobs.get(identity)
        folder = jobs.directory / identity
        if area == "media/jobs" and job["mode"] != "export" and not action:
            return job
        if area == "downloads" and job["mode"] == "single" and job["state"] == "completed":
            self.serve_file(folder / "file", attachment=job["result"]["name"])
            return None
        if area == "chat-exports" and job["mode"] == "export":
            if not action:
                return job
            if job["state"] == "completed":
                if action == "view":
                    self.serve_file(folder / "index.html")
                    return None
                if action == "download":
                    self.serve_file(folder / "chat.zip", attachment="telegram-chat.zip")
                    return None
                if action == "media" and media and media not in (".", ".."):
                    self.serve_file(folder / "media" / media, attachment=media)
                    return None
        raise ValueError("Artifact unavailable")

    def read_body(self, path):
        size = int(self.headers.get("Content-Length", 0))
        if path == "/api/media/upload":
            integer(size, 1, 128 * 1024 * 1024)
            content_type = self.headers.get("Content-Type", "")
            if not content_type.startswith("multipart/form-data;"):
                raise ValueError("Expected multipart upload")
            raw = f"Content-Type: {content_type}\r\n\r\n".encode() + self.rfile.read(size)
            parts = BytesParser(policy=email.policy.default).parsebytes(raw)
            fields, content = {}, None
            for part in parts.iter_parts():
                name = part.get_param("name", header="content-disposition")
                if name == "file":
                    fields["file_name"] = safe_name(part.get_filename() or "upload.bin")
                    content = part.get_payload(decode=True)
                elif name in ("session_name", "host", "port", "dc"):
                    fields[name] = part.get_payload(decode=True).decode()
            if not content:
                raise ValueError("Choose a nonempty file")
            fields["size"] = len(content)
            return fields, content
        integer(size, 1, 256 * 1024)
        if self.headers.get_content_type() != "application/json":
            raise ValueError("Expected JSON")
        data = json.loads(self.rfile.read(size))
        if not isinstance(data, dict):
            raise ValueError("Expected a JSON object")
        return data, None

    def do_POST(self):
        if not self.check_origin():
            return
        try:
            path = urlsplit(self.path).path
            data, upload = self.read_body(path)
            if path in serialized_requests:
                with operation_lock:
                    result = self.post_api(path, data, upload)
            else:
                result = self.post_api(path, data, upload)
            self.answer({"ok": True, "data": result})
        except (BrokenPipeError, ConnectionResetError):
            return
        except (ValueError, KeyError, TypeError, AttributeError, OSError, RuntimeError, struct.error) as error:
            self.answer({"ok": False, "error": str(error)}, 400)

    def post_api(self, path, data, upload):
        if path == "/api/connect":
            return runtime.connect(data.get("session_name") or "telegram-" + os.urandom(4).hex(), data)
        if path == "/api/disconnect":
            return runtime.disconnect(data["session"])
        if path == "/api/sessions/load":
            return runtime.connect(data["name"])
        if path == "/api/sessions/save":
            return runtime.save(runtime.require(data["session"]))
        if path == "/api/sessions/delete":
            return runtime.delete(data["name"])
        if path == "/api/auth/send-code":
            return runtime.send_code(data)
        auth_operations = {
            "/api/auth/sign-in": runtime.sign_in,
            "/api/auth/password": runtime.sign_in_password,
        }
        if path in auth_operations:
            name = data["session_name"]
            session = runtime.require(name)
            with session.command_lock:
                return auth_operations[path](data, session)
        if path == "/api/traffic/clear":
            name = data["session"]
            runtime.directory(name)
            with runtime.lock:
                runtime.events.pop(name, None)
            return []
        if path == "/api/servers":
            rows = [{"name": str(row["name"])[:80], "ip": str(row["ip"])[:128],
                     "port": integer(row["port"], 1, 65535)} for row in data["servers"]]
            put_json(servers_file, rows)
            return rows
        if path == "/api/custom/account-updates":
            return runtime.account_updates(data)
        if path == "/api/custom/channel-difference":
            return runtime.channel_difference(data)
        if path == "/api/custom/chats":
            return runtime.chats(data["kind"], data["session"])
        if path == "/api/execute":
            code = json.loads(data["code"])
            method = code["method"]
            session = runtime.require(data["session"])
            with session.command_lock:
                if method == "auth.logOut":
                    result = runtime.rpc(method, code.get("params"), session=session)
                    session.exchange("user 0")
                    session.metadata["authorization"] = {"state": "anonymous"}
                    runtime.save(session)
                    return result
                login_methods = {
                    "account.getPassword", "auth.checkPassword", "auth.requestPasswordRecovery",
                    "auth.checkRecoveryPassword", "auth.recoverPassword",
                }
                pre_login = method.startswith("help.") or method in login_methods
                result = runtime.rpc(method, code.get("params"), kind=0 if pre_login else 1, session=session)
                if method in {"auth.checkPassword", "auth.recoverPassword"} and result["response_class"] == "auth.authorization":
                    runtime.authorized(session, result["response"])
                return result
        if path == "/api/media/download":
            if int(data.get("connections", 1)) != 1:
                raise ValueError("Telegram download jobs support one transfer per request")
            size = integer(data["size"], 1, 2**31 - 1)
            return jobs.start("single", data, jobs.download, size)
        if path == "/api/media/upload":
            return jobs.start("upload", data, jobs.upload, data["size"], upload)
        if path == "/api/media/send":
            return jobs.send(data)
        if path == "/api/chat-exports":
            return jobs.start("export", data, jobs.export, integer(data["limit"], 1, 5000))
        if path == "/api/chat-exports/delete":
            return jobs.delete_export(data["id"])
        raise ValueError("Unknown route")

if __name__ == "__main__":
    with ThreadingHTTPServer((os.getenv("TELEGRAM_UI_BIND", "127.0.0.1"), PORT), Handler) as server:
        print(f"Telegram MTProto panel at http://127.0.0.1:{PORT}", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
        finally:
            runtime.shutdown()
