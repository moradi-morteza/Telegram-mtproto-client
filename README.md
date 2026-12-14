# Telegram MTProto Client

A local research and debugging workbench for Telegram's MTProto API. It combines Telegram Android's native transport engine with a Python protocol adapter and a React panel for sending RPCs, inspecting TL responses, and observing updates across independent sessions.

I built this project to study how Telegram clients establish and reuse sessions, exchange binary Type Language (TL) messages, synchronize updates, and handle requests across data centers. The panel makes those behaviors observable and repeatable during protocol research, debugging, and client development. The [MTProto documentation](https://core.telegram.org/mtproto) describes the protocol layers explored here.

## What you can do

| Feature | Research and development use |
| --- | --- |
| **JSON RPC console** | Build a Telegram API request from its method name and parameters. Use searchable examples to prototype client features or reproduce a specific RPC error. |
| **Protocol event log** | Inspect incoming updates and outgoing RPCs for a selected session. Review constructor IDs, payload sizes, decoded JSON, and errors. Hide recurring event types to focus on the sequence under investigation. |
| **Raw TL responses** | Copy base64-encoded response bytes when available. Compare the binary response with the decoded output, check constructor selection, or build a fixture for another decoder. |
| **Independent session pool** | Create or reconnect sessions, run them simultaneously, and stop them individually or as a group. Compare behavior across your test accounts, saved device profiles, or data center settings. |
| **Multi-session RPCs** | Send the same request to one session or all connected sessions. Compare response types, round-trip times, and failures in a per-session report. Repeat a read-only request to observe changes over time. |
| **Authentication and session reuse** | Follow phone-code authorization and two-step verification with SRP. Reconnect saved sessions to reproduce authorization-dependent behavior across restarts. |
| **Update and dialog tools** | Query account state and differences, inspect channel differences, and list personal chats, groups, or channels. Trace how update cursors and peer identifiers relate to client-side state. |
| **Transfer tools and chat export** | Upload and download files, send an uploaded document, and export an authorized chat to HTML and a ZIP with JSON and optional attachments. Use transfer jobs to inspect progress and diagnose data center migration during downloads or exports. |
| **Endpoint configuration and proxy support** | Save endpoint profiles and connect directly or through an HTTP CONNECT proxy. Compare connection behavior across network paths. |

## How it works

```text
React panel → Python HTTP API → TL codec and session runtime
                             → C++ bridge over stdin/stdout
                             → Telegram Android tgnet → Telegram data center
```

- **Native transport** uses Telegram Android's `tgnet` for MTProto connections, cryptographic session handling, and RPC transport. The [C++ bridge](native/bridge.cpp) correlates replies to requests by ID and forwards incoming updates independently of RPC replies.
- **Protocol adapter** uses a [Python TL codec](tl.py) to encode JSON requests and decode binary responses from the bundled layer 232 schema. The [session runtime](runtime.py) manages one bridge process per connected session and keeps their keys, connection state, and event logs separate.
- **Developer tools** run through a [loopback HTTP API](server.py) and a [React interface](ui-src/src/App.jsx). [Transfer and export jobs](jobs.py) run in the background so the panel can report their progress.

The protocol log presents events surfaced by the client and decoded RPC payloads. PFS and `initConnection` follow tgnet's behavior.

## Run locally

You need Linux, Node.js 22, Python 3.10+, a C++17 compiler, OpenSSL development headers, and zlib development headers. The bridge builds against a compatible Telegram Android source checkout. The revision below was verified for the native build.

```bash
git clone https://github.com/moradi-morteza/Telegram-mtproto-client.git
cd Telegram-mtproto-client

git clone --filter=blob:none --sparse https://github.com/DrKLO/Telegram.git ../Telegram-android
git -C ../Telegram-android sparse-checkout set TMessagesProj/jni/tgnet
git -C ../Telegram-android checkout f32ffeec763f0bdbf4bec25b52d654f77bff733d

cp .env .env.local
```

Fill in `TELEGRAM_API_ID` and `TELEGRAM_API_HASH` in `.env.local` with your own [Telegram application credentials](https://core.telegram.org/api/obtaining_api_id). Then start the panel.

```bash
./run-ui.sh
```

Open <http://127.0.0.1:8089>. Set `TELEGRAM_UI_PORT` to change the port or `TELEGRAM_ANDROID_SOURCE` to use a different local source checkout. To test a proxied connection, set `TELEGRAM_HTTP_PROXY=http://127.0.0.1:8080` in `.env.local` and restart the panel.

<details>
<summary>Run with Docker Compose on Linux</summary>

Docker Compose requires BuildKit and the same Telegram Android source checkout. Configure `.env.local` as above, then run:

```bash
mkdir -p .state
TELEGRAM_UID="$(id -u)" TELEGRAM_GID="$(id -g)" docker compose up --build -d
```

Open `http://127.0.0.1:8089`. If another local process is on that port, set
`TELEGRAM_UI_PORT` when you run Compose. Compose publishes the panel on the host loopback address.
On Docker Desktop, use `host.docker.internal` in the proxy URL to reach a
proxy on the host that accepts connections from Docker.
The state and server profile directories are mounted from the checkout.
After editing the environment files, use `docker compose up -d` to apply
the updated values.

</details>

## Try an RPC

1. Create a session and connect it from the pool. Authorize the session with a Telegram account you control.
2. Select the session and run this read-only request in the RPC console.

   ```json
   {
     "method": "updates.getState",
     "params": {}
   }
   ```

3. Inspect the response in the protocol log. The returned `pts`, `qts`, `seq`, and `date` provide a starting point for investigating update synchronization in the account updates panel.

Use an `_` field for TL constructors, such as `{"_":"inputPeerSelf"}`. Pass 64-bit integers as decimal strings and binary fields as base64 strings.

The panel binds to loopback. Keep `.env.local`, the authorization keys under `.state/`, and any exported chats or logs containing account data out of shared repositories.

## Upstream sources and notices

- [Telegram Android](https://github.com/DrKLO/Telegram) supplies `tgnet`. The build copies the required sources and applies Linux/OpenSSL compatibility edits to the build copy. See [LICENSE.tgnet](LICENSE.tgnet).
- [Telegram Desktop](https://github.com/telegramdesktop/tdesktop) supplies the bundled TL schemas. See [LICENSE.tdesktop](LICENSE.tdesktop).
- The two-step password proof follows the SRP implementation in [Telegram Web K](https://github.com/morethanwords/tweb).

This is an independent research and development project and is unaffiliated with Telegram.
