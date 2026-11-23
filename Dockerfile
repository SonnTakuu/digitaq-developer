ARG NODE_BASE=node:22-bookworm-slim
ARG INSTALL_BASE=node:22-bookworm-slim
FROM ${INSTALL_BASE} AS dependencies
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund

FROM ${NODE_BASE}
WORKDIR /app
ENV NODE_ENV=production
COPY --from=dependencies /app/node_modules ./node_modules
COPY package.json package-lock.json LICENSE NOTICE THIRD_PARTY_NOTICES ./
COPY licenses ./licenses
COPY server ./server
COPY modules ./modules
COPY config ./config
COPY tools/migration ./tools/migration
COPY frontend/serve ./web
COPY brand ./brand
RUN mkdir -p /data/files && chown -R node:node /data
USER node
HEALTHCHECK --interval=15s --timeout=4s --start-period=5s CMD node -e "fetch('http://127.0.0.1:'+process.env.NWEB_PORT+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node","server/index.mjs"]
