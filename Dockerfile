FROM node:24-bookworm-slim AS dependencies
WORKDIR /app
COPY package*.json ./
RUN npm ci

FROM dependencies AS builder
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

FROM node:24-bookworm-slim AS runtime
WORKDIR /app
# Instant Client 19c x64 é montado externamente em /opt/oracle/instantclient.
RUN apt-get update && apt-get install -y --no-install-recommends libaio1 ca-certificates && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3001 NEXT_TELEMETRY_DISABLED=1 LD_LIBRARY_PATH=/opt/oracle/instantclient
COPY --from=builder --chown=node:node /app/.next/standalone ./
COPY --from=builder --chown=node:node /app/.next/static ./.next/static
COPY --from=builder --chown=node:node /app/public ./public
USER node
EXPOSE 3001
CMD ["node","server.js"]

FROM dependencies AS operations
RUN apt-get update && apt-get install -y --no-install-recommends libaio1 ca-certificates && rm -rf /var/lib/apt/lists/*
COPY . .
RUN npx prisma generate
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 LD_LIBRARY_PATH=/opt/oracle/instantclient
USER node
CMD ["npm","run","worker"]
