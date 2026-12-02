#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
source_dir="${TELEGRAM_ANDROID_SOURCE:-../../Telegram-android}/TMessagesProj/jni/tgnet"
mkdir -p ../build/tgnet
cp "$source_dir"/*.{cpp,h} ../build/tgnet/
cd ../build/tgnet
sed -i '/proxyCheckInfo->ptr1 = ptr1;/d' ConnectionsManager.cpp
sed -i '/BIGNUM x, y;/,/BN_free(\&y);/ {
  s/BIGNUM x, y;/auto x = BN_new(); auto y = BN_new();/
  /BN_init(\&[xy]);/d
  s/\&\([xy]\)\>/\1/g
  s/EVP_MD_CTX ctx;/auto ctx = EVP_MD_CTX_new();/
  /EVP_MD_CTX_init(\&ctx);/d
  s/EVP_MD_CTX_cleanup(\&ctx);/EVP_MD_CTX_free(ctx);/
  s/\&ctx\>/ctx/g
}' Datacenter.cpp
g++ -std=c++17 -O1 -Wno-deprecated-declarations -include ../../native/include/linux-compat.h \
  -I ../../native/include -I . ../../native/bridge.cpp ./*.cpp -lcrypto -lz -pthread -o ../tgnet-bridge
