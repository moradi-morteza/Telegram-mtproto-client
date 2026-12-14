"""Local session management and Telegram RPC adapter."""
import base64
import collections
from contextlib import contextmanager
from concurrent.futures import Future, TimeoutError as FutureTimeout
import datetime
import json
import os
import re
import secrets
import shutil
import socket
import subprocess
import threading
import time
from pathlib import Path

from proxy import ProxyRelay
from tl import Reader, Schema
from srp import password_proof

ROOT = Path(__file__).resolve().parent
DATA = ROOT / ".state"
SCHEMA = Schema()

class RpcError(ValueError):
    def __init__(self, code, message):
        super().__init__(message)
        self.code = code

def put_json(path, value):
    pending = path.with_suffix(".tmp")
    pending.write_text(json.dumps(value, ensure_ascii=False))
    pending.replace(path)

def object_(constructor, **fields):
    return {"_": constructor, **fields}

def integer(value, low, high):
    converted = int(value)
    if not low <= converted <= high:
        raise ValueError(f"Value must be between {low} and {high}")
    return converted

def peer(data):
    kind = data["peer_type"]
    names = {"user": "inputPeerUser", "chat": "inputPeerChat", "channel": "inputPeerChannel"}
    if kind not in names:
        raise ValueError("Invalid peer type")
    fields = {kind + "_id": data["peer_id"]}
    if kind != "chat":
        fields["access_hash"] = data["access_hash"]
    return object_(names[kind], **fields)

class Session:
    def __init__(self, directory, metadata, api_id, on_update):
        self.directory = directory
        self.metadata = metadata
        self.pending = None
        self.on_update = on_update
        self.started = time.monotonic()
        self.lock = threading.Lock()
        self.write_lock = threading.Lock()
        self.command_lock = threading.Lock()
        self.requests = {}
        self.next_request = 1
        self.reader = None
        profile = metadata["connection"]
        user = metadata["authorization"].get("user_id", 0)
        host = profile["host"]
        if host:
            host = socket.getaddrinfo(host, profile["port"], socket.AF_INET, socket.SOCK_STREAM)[0][4][0]
        self.relay = ProxyRelay.from_environment()
        proxy_port = str(self.relay.server_address[1]) if self.relay else ""
        try:
            self.process = subprocess.Popen(
                [ROOT / "build/tgnet-bridge", directory, str(api_id), profile["device_model"],
                 profile["system_version"], profile["app_version"], profile["language_code"], str(user),
                 host, str(profile["port"]), str(profile["dc"]), proxy_port],
                stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, bufsize=1,
            )
        except OSError:
            if self.relay:
                self.relay.close()
            raise
        try:
            self.read_line("ready")
        except RuntimeError:
            self.close()
            raise
        self.reader = threading.Thread(target=self.read_replies, daemon=True)
        self.reader.start()

    def read_line(self, *prefixes):
        while line := self.process.stdout.readline():
            line = line.rstrip("\n")
            if line.split(" ", 1)[0] in prefixes:
                return line
        raise RuntimeError("Telegram tgnet exited")

    def read_replies(self):
        try:
            for line in self.process.stdout:
                prefix, _, result = line.rstrip("\n").partition(" ")
                if prefix == "update":
                    message_id, _, body = result.partition(" ")
                    self.on_update(self, message_id, body)
                    continue
                if prefix != "reply":
                    continue
                request_id, _, response = result.partition(" ")
                if not request_id.isdecimal():
                    continue
                with self.lock:
                    future = self.requests.pop(int(request_id), None)
                    if future is not None:
                        future.set_result(response)
        finally:
            with self.lock:
                for future in self.requests.values():
                    future.set_exception(RuntimeError("Telegram tgnet exited"))
                self.requests.clear()

    def write(self, line):
        with self.write_lock:
            self.process.stdin.write(line + "\n")
            self.process.stdin.flush()

    def exchange(self, line, timeout=15):
        action, _, args = line.partition(" ")
        future = Future()
        with self.lock:
            request_id = self.next_request
            self.next_request += 1
            self.requests[request_id] = future
        try:
            self.write(f"{action} {request_id} {args}")
        except (OSError, ValueError):
            with self.lock:
                self.requests.pop(request_id, None)
            raise RuntimeError("Telegram tgnet exited") from None
        try:
            return future.result(timeout)
        except FutureTimeout:
            with self.lock:
                if self.requests.pop(request_id, None) is None:
                    return future.result()
            try:
                self.write(f"cancel {request_id}")
            except (OSError, ValueError):
                pass
            raise RpcError(504, "Telegram request timed out") from None

    def close(self):
        with self.write_lock:
            self.process.stdin.close()
        try:
            self.process.wait(timeout=2)
        except subprocess.TimeoutExpired:
            self.process.kill()
            self.process.wait()
        finally:
            if self.reader:
                self.reader.join(timeout=2)
            self.process.stdout.close()
            if self.relay:
                self.relay.close()

class Runtime:
    def __init__(self):
        self.api_id = int(os.getenv("TELEGRAM_API_ID") or "0")
        self.api_hash = os.getenv("TELEGRAM_API_HASH", "")
        self.sessions_dir = DATA / "sessions"
        self.sessions_dir.mkdir(parents=True, exist_ok=True)
        self.clients = {}
        self.transitioning = set()
        self.events = {}
        self.next_event = 1
        self.lock = threading.RLock()

    def directory(self, name):
        if not isinstance(name, str) or not re.fullmatch(r"[a-zA-Z0-9_-]{1,64}", name):
            raise ValueError("Invalid session name")
        return self.sessions_dir / name

    def metadata(self, name):
        path = self.directory(name) / "session.json"
        if not path.is_file():
            raise ValueError("Session not found")
        return json.loads(path.read_text())

    def sessions(self):
        results, warnings = [], []
        for path in sorted(self.sessions_dir.iterdir()):
            if not (path / "session.json").exists():
                continue
            try:
                results.append(self.metadata(path.name))
            except (ValueError, OSError) as error:
                warnings.append({"name": path.name, "error": str(error)})
        return {"sessions": results, "warnings": warnings}

    @contextmanager
    def transition(self, name):
        self.directory(name)
        with self.lock:
            if name in self.transitioning:
                raise ValueError("Session is already changing connection state")
            self.transitioning.add(name)
        try:
            yield
        finally:
            with self.lock:
                self.transitioning.remove(name)

    def status(self, name=None):
        with self.lock:
            if name is None:
                return {"clients": {key: self.status(key) for key in self.clients}}
            session = self.clients.get(name)
            if session is None or session.process.poll() is not None:
                return {"status": "disconnected", "saved_session": name}
            info = session.metadata
            auth = info["authorization"]
            return {"status": "connected", "saved_session": name, "dc": info["connection"]["dc"],
                    "pfs_enabled": True, "initialized": True, "client_profile": info["connection"]["client_type"],
                    "endpoint": f"{info['connection']['host'] or 'Telegram'}:{info['connection']['port']}",
                    "uptime_seconds": int(time.monotonic() - session.started),
                    "authorization_state": auth["state"], "authorized_user_id": auth.get("user_id"),
                    "authorized_user_name": auth.get("display_name")}

    def connect(self, name, profile=None):
        if self.api_id <= 0:
            raise ValueError("Set TELEGRAM_API_ID before connecting")
        directory = self.directory(name)
        with self.transition(name):
            if profile is not None:
                if (directory / "session.json").exists():
                    raise ValueError("Session name already exists")
                connection = {"host": str(profile.get("host") or ""), "port": integer(profile.get("port", 443), 1, 65535),
                              "dc": integer(profile.get("dc", 2), 1, 5), "pfs": True, "initialize": True}
                for key, default in {"device_model": "Desktop", "system_version": "Linux",
                                     "app_version": "1.0", "language_code": "en", "client_type": "desktop"}.items():
                    connection[key] = str(profile.get(key) or default)[:128]
                directory.mkdir(exist_ok=True)
                put_json(directory / "session.json", {"name": name, "connection": connection,
                         "created_at": int(time.time()), "updated_at": int(time.time()),
                         "authorization": {"state": "anonymous"}, "has_state": False})
            if self.status(name)["status"] == "connected":
                return self.status(name)
            metadata = self.metadata(name)
            self.close_client(name)
            session = Session(directory, metadata, self.api_id, self.record_update)
            try:
                self.rpc("help.getConfig", kind=0, dc=metadata["connection"]["dc"] if metadata["connection"]["host"] else 0,
                         session=session)
                with self.lock:
                    self.clients[name] = session
                    session.metadata["has_state"] = True
                    self.save(session)
                    return self.status(name)
            except Exception:
                with self.lock:
                    self.clients.pop(name, None)
                session.close()
                raise

    def close_client(self, name):
        with self.lock:
            session = self.clients.pop(name, None)
        if session:
            session.close()

    def disconnect(self, name):
        with self.transition(name):
            self.close_client(name)
            return self.status(name)

    def shutdown(self):
        for name in self.status()["clients"]:
            self.disconnect(name)

    def save(self, session):
        with self.lock:
            if self.clients.get(session.metadata["name"]) is not session:
                raise ValueError("Connect the selected session first")
            session.metadata["updated_at"] = int(time.time())
            put_json(session.directory / "session.json", session.metadata)
            return session.metadata

    def delete(self, name):
        with self.transition(name):
            self.metadata(name)
            self.close_client(name)
            shutil.rmtree(self.directory(name))
            with self.lock:
                self.events.pop(name, None)
        return self.sessions()

    def require(self, name):
        self.directory(name)
        with self.lock:
            session = self.clients.get(name)
            if session is None or session.process.poll() is not None:
                raise ValueError("Connect the selected session first")
            return session

    def record(self, session, direction, name, **details):
        with self.lock:
            now = datetime.datetime.now()
            session_name = session.metadata["name"]
            events = self.events.setdefault(session_name, collections.deque(maxlen=600))
            events.append(dict(id=self.next_event, direction=direction, kind=name, message=name,
                               time=now.strftime("%H:%M:%S.%f")[:-3], timestamp=now.timestamp(),
                               session_name=session_name, **details))
            self.next_event += 1

    def record_update(self, session, message_id, body):
        try:
            raw = bytes.fromhex(body)
        except ValueError:
            return
        if len(raw) < 4:
            return
        code = int.from_bytes(raw[:4], "little")
        definition = SCHEMA.constructors.get(code)
        if definition is None or definition[3] != "Updates":
            return
        details = {"constructor": code, "message_id": message_id}
        try:
            # tgnet can pass the decrypted buffer with transport padding.
            reader = Reader(SCHEMA, raw)
            details["data"] = reader.read("Updates")
            details["bytes"] = reader.offset
        except (ValueError, RecursionError):
            pass
        self.record(session, "received", definition[0], **details)

    def rpc(self, method, params=None, *, session, dc=0, kind=1):
        request, response_type = SCHEMA.request(method, params or {})
        started = time.monotonic()
        self.record(session, "sent", method, constructor=int.from_bytes(request[:4], "little"), bytes=len(request))
        try:
            reply = session.exchange(f"rpc {int(dc)} {kind} {request.hex()}")
        except RpcError as error:
            self.record(session, "received", method, error=str(error), data={"error_code": error.code})
            raise
        if reply.startswith("error "):
            _, code, message = reply.split(" ", 2)
            decoded = bytes.fromhex(message).decode(errors="replace")
            self.record(session, "received", method, error=decoded, data={"error_code": int(code)})
            raise RpcError(int(code), decoded)
        raw = bytes.fromhex(reply[3:])
        response = SCHEMA.decode(raw, response_type)
        name = response.get("_", response_type) if isinstance(response, dict) else response_type
        result = {"request_class": method, "request_constructor": int.from_bytes(request[:4], "little"),
                  "response_class": name, "response": response,
                  "latency_ms": round((time.monotonic() - started) * 1000, 3), "response_bytes": len(raw),
                  "response_base64": base64.b64encode(raw).decode() if len(raw) <= 8 * 1024 * 1024 else None}
        loggable = not method.startswith(("auth.", "upload.")) and method != "account.getPassword"
        details = {"bytes": len(raw), "data": None}
        if loggable:
            if len(raw) <= 64 * 1024:
                details["data"] = response
            else:
                details["data_note"] = "Response too large for the event log. Use View response after executing on the selected session."
        self.record(session, "received", name, **details)
        return result

    def send_code(self, data):
        if not re.fullmatch(r"[a-fA-F0-9]{32}", self.api_hash):
            raise ValueError("Set TELEGRAM_API_HASH before signing in")
        phone = data["phone"].strip()
        if not re.fullmatch(r"\+?[0-9]{6,15}", phone):
            raise ValueError("Enter an international phone number")
        name = data["session_name"]
        if self.status(name)["status"] != "connected":
            self.connect(name)
        session = self.require(name)
        with session.command_lock:
            return self.request_code(session, phone)

    def request_code(self, session, phone):
        result = self.rpc("auth.sendCode", dict(phone_number=phone, api_id=self.api_id, api_hash=self.api_hash,
                          settings=object_("codeSettings")), kind=0, session=session)["response"]
        if result["_"] == "auth.sentCodeSuccess":
            return self.authorized(session, result["authorization"])
        if result["_"] != "auth.sentCode":
            raise ValueError(f"Telegram returned {result['_']}")
        session.pending = (phone, result["phone_code_hash"])
        return {"phone": "••••" + phone[-4:]}

    def sign_in(self, data, session):
        if session.pending is None or session.pending == ("password",):
            raise ValueError("Request a new sign-in code")
        phone, code_hash = session.pending
        try:
            response = self.rpc("auth.signIn", dict(phone_number=phone, phone_code_hash=code_hash,
                                phone_code=str(data["code"]).strip()), kind=0, session=session)["response"]
        except RpcError as error:
            if str(error) != "SESSION_PASSWORD_NEEDED":
                raise
            session.pending = ("password",)
            return {"password_required": True}
        return self.authorized(session, response)

    def sign_in_password(self, data, session):
        if session.pending != ("password",):
            raise ValueError("Submit the Telegram login code first")
        password = data["password"]
        state = self.rpc("account.getPassword", kind=0, session=session)["response"]
        response = self.rpc("auth.checkPassword", {"password": password_proof(password, state)},
                            kind=0, session=session)["response"]
        return self.authorized(session, response)

    def authorized(self, session, response):
        if response["_"] != "auth.authorization":
            raise ValueError(f"Telegram returned {response['_']}")
        user = response["user"]
        session.exchange(f"user {int(user['id'])}")
        session.metadata["authorization"] = {
            "state": "logged_in", "user_id": user["id"], "username": user.get("username"),
            "display_name": " ".join(user.get(key, "") for key in ("first_name", "last_name")).strip(),
        }
        session.pending = None
        self.save(session)
        return {"status": self.status(session.metadata["name"])}

    def account_updates(self, data):
        session = self.require(data["session"])
        if data.get("action") == "state":
            return self.rpc("updates.getState", session=session)
        if data.get("action") != "difference":
            raise ValueError("Invalid updates action")
        values = {key: integer(data[key], int(key == "date"), 2**31 - 1) for key in ("pts", "date", "qts")}
        return self.rpc("updates.getDifference", {**values, "pts_total_limit": 1000}, session=session)

    def channel_difference(self, data):
        session = self.require(data["session"])
        return self.rpc("updates.getChannelDifference", {
            "force": data.get("force") is True,
            "channel": object_("inputChannel", channel_id=data["channel_id"], access_hash=data["access_hash"]),
            "filter": object_("channelMessagesFilterEmpty"), "pts": integer(data["pts"], 1, 2**31 - 1),
            "limit": integer(data["limit"], 1, 100),
        }, session=session)

    def chats(self, kind, name):
        if kind not in ("groups", "channels", "personal"):
            raise ValueError("Invalid chat kind")
        session = self.require(name)
        rows, raw_pages, seen_offsets = {}, [], set()
        started = time.monotonic()
        for folder in (0, 1):
            offset_date, offset_id, offset_peer = 0, 0, object_("inputPeerEmpty")
            while True:
                result = self.rpc("messages.getDialogs", dict(folder_id=folder, exclude_pinned=bool(offset_id),
                    offset_date=offset_date, offset_id=offset_id, offset_peer=offset_peer, limit=100, hash=0), session=session)
                raw_pages.append({key: result[key] for key in ("response_base64", "response_bytes")})
                page = result["response"]
                chats = {chat["id"]: chat for chat in page.get("chats", [])}
                users = {user["id"]: user for user in page.get("users", [])}
                messages = {(message.get("peer_id", {}).get("_"),
                             next((value for key, value in message.get("peer_id", {}).items() if key.endswith("_id")), None),
                             message["id"]): message for message in page.get("messages", [])}
                dialogs = page.get("dialogs", [])
                for dialog in dialogs:
                    identity = dialog.get("peer", {})
                    if identity.get("_") == "peerUser":
                        if kind != "personal":
                            continue
                        user_id = identity["user_id"]
                        user = users.get(user_id, {})
                        message = messages.get(("peerUser", user_id, dialog["top_message"]), {})
                        name = " ".join(user.get(field, "") for field in ("first_name", "last_name")).strip()
                        rows.setdefault(("user", user_id), {
                            "id": user_id, "type": "user",
                            "title": name or ("Deleted account" if user.get("deleted") else f"User {user_id}"),
                            "username": user.get("username"), "access_hash": user.get("access_hash"),
                            "verified": user.get("verified", False), "unread_count": dialog.get("unread_count", 0),
                            "top_message_id": dialog["top_message"], "last_message_date": message.get("date", 0),
                        })
                        continue
                    if kind == "personal":
                        continue
                    chat_id = identity.get("channel_id") or identity.get("chat_id")
                    chat = chats.get(chat_id)
                    if not chat or chat["_"] not in ("channel", "chat") or chat.get("left"):
                        continue
                    chat_type = "channel" if chat.get("broadcast") else "supergroup" if chat["_"] == "channel" else "group"
                    if (kind == "channels") != (chat_type == "channel"):
                        continue
                    message = messages.get((identity["_"], chat_id, dialog["top_message"]), {})
                    rows[(chat_type, chat_id)] = {
                        "id": chat_id, "channel_id": chat_id if chat["_"] == "channel" else None,
                        "type": chat_type, "title": chat.get("title"), "access_hash": chat.get("access_hash"),
                        "username": chat.get("username"), "pts": dialog.get("pts"), "members": chat.get("participants_count"),
                        "last_message_date": message.get("date"), "unread_count": dialog.get("unread_count"),
                        **{field: chat.get(field, False) for field in ("creator", "verified", "left", "deactivated")},
                    }
                if page["_"] != "messages.dialogsSlice" or not dialogs:
                    break
                for dialog in reversed(dialogs):
                    identity = dialog.get("peer", {})
                    peer_type = identity.get("_", "").removeprefix("peer").lower()
                    if peer_type not in ("user", "chat", "channel"):
                        continue
                    identifier = identity[peer_type + "_id"]
                    entity = (users if peer_type == "user" else chats).get(identifier, {})
                    message = messages.get((identity["_"], identifier, dialog["top_message"]), {})
                    if not message.get("date"):
                        continue
                    if peer_type == "user" and entity.get("self"):
                        offset_peer = object_("inputPeerSelf")
                    elif peer_type != "chat" and entity.get("access_hash") is None:
                        continue
                    else:
                        offset_peer = peer(dict(peer_type=peer_type, peer_id=identifier, access_hash=entity.get("access_hash")))
                    offset_id, offset_date = dialog["top_message"], message["date"]
                    break
                else:
                    break
                cursor = (folder, offset_id, offset_date, repr(offset_peer))
                if cursor in seen_offsets:
                    break
                seen_offsets.add(cursor)
        items = list(rows.values())
        if kind == "personal":
            items.sort(key=lambda row: row["last_message_date"], reverse=True)
        return {"kind": kind, "items": items, "total": len(items), "raw_pages": raw_pages,
                "pages": len(raw_pages), "latency_ms": round((time.monotonic() - started) * 1000, 3)}
