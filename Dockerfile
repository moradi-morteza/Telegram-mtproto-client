FROM node:22-alpine AS ui
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY ui-src ./ui-src
RUN npm run build

FROM python:3.12-slim AS native
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends g++ libssl-dev zlib1g-dev \
    && rm -rf /var/lib/apt/lists/*
COPY --from=telegram_android_tgnet / /telegram/TMessagesProj/jni/tgnet/
COPY native ./native
RUN TELEGRAM_ANDROID_SOURCE=/telegram ./native/build.sh

FROM python:3.12-slim
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
COPY --from=ui /app/public ./public
COPY --from=native /app/build/tgnet-bridge ./build/tgnet-bridge
COPY native/schema ./native/schema
COPY config ./config
COPY jobs.py proxy.py runtime.py server.py srp.py tl.py ./
RUN mkdir -p .state && chown -R 1000:1000 .state config
USER 1000:1000
HEALTHCHECK --interval=30s --timeout=3s CMD ["python3", "-c", "import os, urllib.request; urllib.request.build_opener(urllib.request.ProxyHandler({})).open('http://127.0.0.1:' + os.getenv('TELEGRAM_UI_PORT', '8089') + '/api/status', timeout=2).close()"]
CMD ["python3", "server.py"]
