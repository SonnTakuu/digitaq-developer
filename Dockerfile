ARG NODE_BASE=node:22-bookworm-slim
ARG INSTALL_BASE=node:22-bookworm-slim
FROM ${INSTALL_BASE} AS dependencies
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund

FROM ${NODE_BASE}
WORKDIR /app
ENV NODE_ENV=production
# T-156 显示检查（tools/advcheck/render.py）：装了 playwright（WebKit）和 Pillow 的 python，与 tools/visual-check 同一套；
# 版本与 CS 上 kit-staging/.venv 一致。路径经 ADVCHECK_PYTHON／ADVCHECK_KIT_TOOLS 交给 modules/board/server/collab/advcheck.mjs。
ENV PLAYWRIGHT_BROWSERS_PATH=/opt/ms-playwright ADVCHECK_PYTHON=/opt/advcheck/bin/python ADVCHECK_KIT_TOOLS=/app/kit-tools
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 python3-venv libatomic1 \
 && python3 -m venv /opt/advcheck \
 && /opt/advcheck/bin/pip install --no-cache-dir playwright==1.65.2 pillow==13.0.0 \
 && /opt/advcheck/bin/python -m playwright install --with-deps webkit \
 && rm -rf /var/lib/apt/lists/* /root/.cache \
 && chmod -R a+rX /opt/advcheck /opt/ms-playwright
COPY --from=dependencies /app/node_modules ./node_modules
COPY package.json package-lock.json LICENSE NOTICE THIRD_PARTY_NOTICES ./
COPY licenses ./licenses
COPY server ./server
COPY modules ./modules
COPY vendor ./vendor
COPY config ./config
COPY design ./design
COPY tools/migration ./tools/migration
COPY tools/advcheck ./tools/advcheck
COPY tools/visual-check ./tools/visual-check
COPY frontend/.kit/tools ./kit-tools
COPY frontend/serve ./web
COPY brand ./brand
RUN mkdir -p /data/files && chown -R node:node /data
USER node
HEALTHCHECK --interval=15s --timeout=4s --start-period=5s CMD node -e "fetch('http://127.0.0.1:'+process.env.NWEB_PORT+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node","server/index.mjs"]
