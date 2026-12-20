# Watchtower is built here and served by the server as static files.
FROM node:22-slim AS web
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/engine/package.json packages/engine/
COPY server/package.json server/
COPY apps/island/package.json apps/island/
COPY apps/watchtower/package.json apps/watchtower/
COPY hooks/package.json hooks/
COPY fixtures/package.json fixtures/
RUN npm ci --ignore-scripts --workspace apps/watchtower
COPY apps/watchtower apps/watchtower
# Type imports only; nothing from the server ends up in the bundle.
COPY server/src/services/schemas.ts server/src/services/
RUN npm run build --workspace apps/watchtower

FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production

COPY package.json package-lock.json ./
COPY packages/engine/package.json packages/engine/
COPY server/package.json server/
COPY apps/island/package.json apps/island/
COPY apps/watchtower/package.json apps/watchtower/
COPY hooks/package.json hooks/
COPY fixtures/package.json fixtures/
# better-sqlite3 ships its Linux binary, but npm would still run node-gyp, which needs Python.
RUN npm ci --omit=dev --ignore-scripts --workspace server --workspace packages/engine

COPY packages/engine/src packages/engine/src
COPY server/src server/src
COPY server/scripts server/scripts
COPY fixtures fixtures
COPY --from=web /app/apps/watchtower/dist apps/watchtower/dist

RUN mkdir /data && chown node /data
WORKDIR /app/server
USER node
EXPOSE 8080
CMD ["node", "src/main.ts"]
