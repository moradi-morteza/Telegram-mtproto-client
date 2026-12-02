"""Adapt an HTTP CONNECT proxy to tgnet's SOCKS5 transport."""
import base64
import http.client
import os
import selectors
import socket
import socketserver
import threading
from urllib.parse import unquote, urlsplit

class ProxyHandler(socketserver.StreamRequestHandler):
    def handle(self):
        try:
            self.request.settimeout(10)
            self.request.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
            greeting = self.rfile.read(2)
            if len(greeting) != 2 or greeting[0] != 5:
                return
            if 0 not in self.rfile.read(greeting[1]):
                self.wfile.write(b"\x05\xff")
                return
            self.wfile.write(b"\x05\x00")
            command = self.rfile.read(4)
            if command == b"\x05\x01\x00\x01":
                host = socket.inet_ntop(socket.AF_INET, self.rfile.read(4))
            elif command == b"\x05\x01\x00\x04":
                host = "[" + socket.inet_ntop(socket.AF_INET6, self.rfile.read(16)) + "]"
            else:
                self.reply(8)
                return
            port_bytes = self.rfile.read(2)
            if len(port_bytes) != 2:
                return
            self.tunnel(host, int.from_bytes(port_bytes, "big"))
        except (OSError, ValueError):
            return

    def reply(self, status):
        self.wfile.write(bytes((5, status, 0, 1, 0, 0, 0, 0, 0, 0)))

    def tunnel(self, host, port):
        proxy = self.server.proxy
        tunnel = http.client.HTTPConnection(proxy.hostname, proxy.port or 80, timeout=10)
        headers = {}
        if proxy.username is not None:
            auth = unquote(proxy.username) + ":" + unquote(proxy.password or "")
            headers["Proxy-Authorization"] = "Basic " + base64.b64encode(auth.encode()).decode()
        try:
            tunnel.set_tunnel(host, port, headers)
            try:
                tunnel.connect()
            except OSError:
                self.reply(5)
                return
            upstream = tunnel.sock
            upstream.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
            self.reply(0)
            with selectors.DefaultSelector() as selector:
                selector.register(self.request, selectors.EVENT_READ, upstream)
                selector.register(upstream, selectors.EVENT_READ, self.request)
                while events := selector.select(timeout=120):
                    for key, _ in events:
                        chunk = key.fileobj.recv(65536)
                        if not chunk:
                            return
                        key.data.sendall(chunk)
        finally:
            tunnel.close()

class ProxyRelay(socketserver.ThreadingTCPServer):
    daemon_threads = True

    @classmethod
    def from_environment(cls):
        url = os.getenv("TELEGRAM_HTTP_PROXY", "").strip()
        if not url:
            return None
        proxy = urlsplit(url)
        if proxy.scheme != "http" or not proxy.hostname:
            raise ValueError("TELEGRAM_HTTP_PROXY must be an http:// proxy URL")
        relay = cls(("127.0.0.1", 0), ProxyHandler)
        relay.proxy = proxy
        threading.Thread(target=relay.serve_forever, kwargs={"poll_interval": 0.1}, daemon=True).start()
        return relay

    def close(self):
        self.shutdown()
        self.server_close()
