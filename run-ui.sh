#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
set -a
source ./.env
if [[ -f .env.local ]]; then source ./.env.local; fi
set +a
if [[ ! -x build/tgnet-bridge || native/bridge.cpp -nt build/tgnet-bridge ]]; then ./native/build.sh; fi
if [[ ! -f public/index.html ]]; then
  if [[ ! -d node_modules ]]; then npm ci; fi
  npm run build
fi
exec python3 server.py
