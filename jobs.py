"""Run media and history requests through the active Telegram session."""
import base64
import hashlib
import html
import json
import mimetypes
import re
import secrets
import struct
import shutil
import threading
import time
import zipfile
from pathlib import Path

from runtime import DATA, RpcError, integer, object_, peer, put_json

PART = 512 * 1024

class Jobs:
    def __init__(self, runtime):
        self.runtime = runtime
        self.directory = DATA / "jobs"
        self.directory.mkdir(exist_ok=True)
        self.lock = threading.RLock()
        self.items = {}
        for path in self.directory.glob("*/job.json"):
            job = json.loads(path.read_text())
            self.items[job["id"]] = job
            if job["state"] in ("queued", "running"):
                self.update(job, state="failed", error="Client restarted before the job finished")

    def get(self, identity):
        if identity not in self.items:
            raise ValueError("Job not found")
        return self.items[identity]

    def list(self, exports):
        with self.lock:
            return [job.copy() for job in reversed(list(self.items.values())) if (job["mode"] == "export") == exports]

    def update(self, job, **fields):
        with self.lock:
            job.update(fields)
            put_json(self.directory / job["id"] / "job.json", job)

    def start(self, mode, request, operation, total, upload=None):
        session = self.runtime.require(request["session_name"])
        if session.metadata["authorization"]["state"] != "logged_in":
            raise ValueError("Authorize this Telegram session first")
        if mode == "export" and any(item["session_name"] == request["session_name"] and
                item["state"] in ("queued", "running") for item in self.list(True)):
            raise ValueError("This session already has an active export")
        identity = secrets.token_hex(16)
        directory = self.directory / identity
        directory.mkdir()
        job = dict(id=identity, mode=mode, kind=mode if mode == "upload" else "download", state="queued", session_name=request["session_name"],
                   created_at=int(time.time()), request=request, progress=dict(total=total, phase="queued"))
        if upload:
            (directory / "upload").write_bytes(upload)
        with self.lock:
            self.items[identity] = job
            self.update(job)
            snapshot = job.copy()
        threading.Thread(target=self.worker, args=(job, session, directory, operation), daemon=True).start()
        return snapshot

    def worker(self, job, session, directory, operation):
        self.update(job, state="running")
        try:
            result = operation(job, session, directory)
            self.update(job, state="completed", result=result)
        except (ValueError, KeyError, OSError, RuntimeError, TypeError, struct.error) as error:
            self.update(job, state="failed", error=str(error))

    def download(self, job, session, directory):
        request = job["request"]
        kind = request["location_type"]
        types = {"document": "inputDocumentFileLocation", "photo": "inputPhotoFileLocation",
                 "legacy": "inputFileLocation"}
        keys = ("volume_id", "local_id", "secret") if kind == "legacy" else ("id", "access_hash")
        fields = {key: request[key] for key in keys}
        if kind != "legacy":
            fields["thumb_size"] = request.get("thumb_size", "")
        reference = request.get("file_reference", "")
        if reference.startswith("hex:"):
            reference = base64.b64encode(bytes.fromhex(reference[4:])).decode()
        if reference.startswith("base64:"):
            reference = reference[7:]
        location = object_(types[kind], **fields, file_reference=reference)
        size = self.fetch_file(session, location, int(request.get("dc") or 0), int(request["size"]),
                               directory / "file", job)
        return {"url": f"/api/downloads/{job['id']}", "name": safe_name(request["file_name"]), "size": size}

    def fetch_file(self, session, location, dc, size, path, job=None):
        count = 0
        with path.open("wb") as target:
            while not size or count < size:
                try:
                    reply = self.runtime.rpc("upload.getFile", dict(location=location, offset=count, limit=PART),
                                             dc=dc, kind=2, session=session)["response"]
                except RpcError as error:
                    migration = re.fullmatch(r"FILE_MIGRATE_(\d+)", str(error))
                    if not migration or int(migration[1]) == dc:
                        raise
                    dc = int(migration[1])
                    continue
                if reply["_"] != "upload.file":
                    raise ValueError(f"Unexpected file response {reply['_']}")
                chunk = base64.b64decode(reply["bytes"])
                target.write(chunk)
                count += len(chunk)
                if job:
                    self.update(job, progress={"total": 1, "bytes": count, "expected_bytes": size,
                                               "chunks": (count + PART - 1) // PART,
                                               "phase": "downloading", "download_ok": int(count == size)})
                if len(chunk) < PART:
                    break
        if size and count != size:
            raise ValueError(f"Expected {size} bytes but received {count}")
        return count

    def upload(self, job, session, directory):
        path = directory / "upload"
        request = job["request"]
        size = path.stat().st_size
        parts = (size + PART - 1) // PART
        file_id = secrets.randbits(63)
        big = size > 10 * 1024 * 1024
        checksum = hashlib.md5(usedforsecurity=False)
        with path.open("rb") as stream:
            for index in range(parts):
                chunk = stream.read(PART)
                checksum.update(chunk)
                fields = dict(file_id=file_id, file_part=index, bytes=chunk)
                if big:
                    fields["file_total_parts"] = parts
                method = "upload.saveBigFilePart" if big else "upload.saveFilePart"
                if not self.runtime.rpc(method, fields, kind=3, session=session)["response"]:
                    raise ValueError("Telegram rejected the upload part")
                self.update(job, progress={"total": parts, "completed": index + 1, "phase": "uploading",
                                           "bytes": min(size, (index + 1) * PART), "expected_bytes": size,
                                           "chunks": index + 1})
        name = request["file_name"]
        fields = dict(id=str(file_id), parts=parts, name=name)
        if not big:
            fields["md5_checksum"] = checksum.hexdigest()
        path.unlink()
        return {"input_file": object_("inputFileBig" if big else "inputFile", **fields),
                "name": name, "size": size, "mime_type": mimetypes.guess_type(name)[0] or "application/octet-stream"}

    def send(self, data):
        job = self.get(data["job_id"])
        if job["mode"] != "upload" or job["state"] != "completed":
            raise ValueError("Choose a completed upload")
        session = self.runtime.require(job["session_name"])
        result = job["result"]
        document = object_("inputMediaUploadedDocument", file=result["input_file"], force_file=True,
                           mime_type=data.get("mime_type") or result["mime_type"],
                           attributes=[object_("documentAttributeFilename", file_name=result["name"])])
        reply = self.runtime.rpc("messages.sendMedia", dict(peer=peer(data), media=document,
                                 message=data.get("caption", ""), random_id=secrets.randbits(63)), session=session)
        delivery = {"peer_type": data["peer_type"], "peer_id": data["peer_id"], "latency_ms": reply["latency_ms"]}
        self.update(job, result={**result, "deliveries": [*result.get("deliveries", []), delivery]})
        return {"job": job, "status": self.runtime.status(session.metadata["name"]), "delivery": delivery}

    def export(self, job, session, directory):
        request = job["request"]
        target = peer(request)
        limit = int(request["limit"])
        messages, offset = [], 0
        while len(messages) < limit:
            response = self.runtime.rpc("messages.getHistory", dict(peer=target, offset_id=offset, offset_date=0,
                add_offset=0, limit=min(100, limit - len(messages)), max_id=0, min_id=0, hash=0),
                session=session)["response"]
            batch = response.get("messages", [])
            if not batch:
                break
            messages.extend(batch)
            next_offset = min(message["id"] for message in batch)
            if offset and next_offset >= offset:
                break
            offset = next_offset
            self.update(job, progress={"total": limit, "messages": len(messages), "phase": "history"})
        attachments = directory / "media"
        attachments.mkdir()
        entries = []
        for message in reversed(messages[:limit]):
            attachment = ""
            media = message.get("media", {})
            document = media.get("document")
            photo = media.get("photo")
            if request.get("download_media") and (document or photo):
                item = document or photo
                thumb, size = "", int(item.get("size", 0))
                if photo:
                    sizes = [item for item in photo.get("sizes", []) if item["_"] in ("photoSize", "photoSizeProgressive")]
                    if sizes:
                        largest = max(sizes, key=lambda item: int(item.get("w", 0)) * int(item.get("h", 0)))
                        thumb = largest["type"]
                        size = int(largest.get("size") or max(largest.get("sizes") or [0]))
                fields = dict(id=item["id"], access_hash=item["access_hash"],
                              file_reference=item["file_reference"], thumb_size=thumb)
                attribute = next((attr["file_name"] for attr in item.get("attributes", [])
                                  if attr["_"] == "documentAttributeFilename"), "photo.jpg" if photo else "document.bin")
                stem = f"{message['id']}-{safe_name(attribute)}"
                location = object_("inputDocumentFileLocation" if document else "inputPhotoFileLocation", **fields)
                try:
                    self.fetch_file(session, location, int(item.get("dc_id") or request.get("media_dc") or 0),
                                    size, attachments / stem)
                    attachment = f'<p><a href="media/{html.escape(stem, quote=True)}">{html.escape(attribute)}</a></p>'
                except (ValueError, OSError) as error:
                    (attachments / stem).unlink(missing_ok=True)
                    attachment = f"<p>Attachment unavailable ({html.escape(str(error))})</p>"
            text = html.escape(message.get("message", ""))
            stamp = time.strftime("%Y-%m-%d %H:%M:%S UTC", time.gmtime(message.get("date", 0)))
            entries.append(f"<article><time>{stamp}</time><pre>{text}</pre>{attachment}</article>")
        (directory / "index.html").write_text('<!doctype html><meta charset="utf-8"><title>Telegram chat export</title>'
            '<style>body{max-width:60rem;margin:auto;padding:1rem;font:1rem system-ui}article{padding:1rem;border-bottom:1px solid #ccc}pre{white-space:pre-wrap}</style>'
            '<h1>Telegram chat export</h1>' + "".join(entries))
        put_json(directory / "messages.json", messages[:limit])
        with zipfile.ZipFile(directory / "chat.zip", "w", zipfile.ZIP_DEFLATED) as archive:
            for path in [directory / "index.html", directory / "messages.json", *attachments.iterdir()]:
                archive.write(path, path.relative_to(directory))
        url = f"/api/chat-exports/{job['id']}"
        return {"view_url": url + "/view", "download_url": url + "/download", "message_count": min(len(messages), limit)}

    def delete_export(self, identity):
        with self.lock:
            job = self.get(identity)
            if job["mode"] != "export" or job["state"] in ("queued", "running"):
                raise ValueError("This export cannot be deleted while active")
            shutil.rmtree(self.directory / identity)
            del self.items[identity]
            return self.list(True)

def safe_name(name):
    name = re.sub(r"[^a-zA-Z0-9._-]", "_", Path(name).name).strip(".")
    return name[:120] or "file.bin"
