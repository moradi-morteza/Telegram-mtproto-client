# Telegram MTProto Client

A local Telegram MTProto panel based on the client pool UI. The Linux bridge builds
Telegram Android's C++ `tgnet` and uses its `ConnectionsManager`,
`TL_api_request`, and `TL_api_response`. The console uses a JSON representation
of Telegram Desktop's layer 232 TL schema.

## Run

Install Node.js 22, Python 3.10 or later, a C++17 compiler, OpenSSL 3 development
headers, and zlib development headers. The build looks for Telegram Android at
`../Telegram-android`. Set `TELEGRAM_ANDROID_SOURCE` to an absolute path for
another checkout with the same tgnet API.

Set `TELEGRAM_API_ID` and `TELEGRAM_API_HASH` in `.env`, then run the panel.
The repository tracks `.env` with blank values. For credentials you want to
keep out of Git, copy `.env` to `.env.local` and fill in the values there.
The launcher reads `.env.local` after `.env`.

```bash
./run-ui.sh
```

Open `http://127.0.0.1:8089`. Set `TELEGRAM_UI_PORT` to use another local port.
Session metadata, MTProto keys, and job artifacts are stored under `.state/`.
PFS and `initConnection` follow tgnet's defaults.

Set `TELEGRAM_HTTP_PROXY` in `.env` or `.env.local` to route all MTProto
connections through an HTTP CONNECT proxy, for example
`TELEGRAM_HTTP_PROXY=http://127.0.0.1:8080`. Leave it blank for direct TCP.
Restart the panel after editing either file.

## Docker

On Linux, use Docker Compose with BuildKit. The build uses the same sibling
Telegram Android checkout as the local build. To choose another checkout, set
`TELEGRAM_ANDROID_SOURCE` to its absolute path.

Put your API credentials and optional proxy URL in `.env.local`, then run:

```bash
mkdir -p .state
TELEGRAM_UID="$(id -u)" TELEGRAM_GID="$(id -g)" docker compose up --build -d
```

Open `http://127.0.0.1:8089`. If another local process is on that port, set
`TELEGRAM_UI_PORT` when you run Compose. The service uses host networking so
the loopback panel stays local and can reach a proxy listening on the host.
The state and server profile directories are mounted from the checkout.
After editing the environment files, use `docker compose up -d` to apply
the updated values.

## Request console

```json
{"method":"updates.getState","params":{}}
```

Represent a TL constructor with an `_` field, such as
`{"_":"inputPeerSelf"}`. Pass 64-bit values as decimal strings and byte fields
as base64. The console includes the decoded response in the log and exposes the
raw TL response as base64.

## Transfers and exports

Connect the authorized session in the monitor before starting an upload,
download, export, or media send. Downloads and exports honor Telegram data-center
migration responses. An upload's InputFile can be used to send a document with
`messages.sendMedia`. Chat exports create an HTML view and a ZIP with message
JSON and any fetched attachments.

The Eitaa multi-connection load-test mode and command-line storm scripts are
outside this port. Network-dependent functionality requires TCP reachability to
Telegram data centers.

## Sources

Telegram Android supplies the native transport and session engine. The build
copies its tgnet files into `build/tgnet/` and applies Linux/OpenSSL
compatibility edits to that build copy. Telegram Desktop supplies the TL schema.
The two-step password proof follows Telegram Web K's SRP implementation.
