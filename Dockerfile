# Stage 1: Build Vite static bundle & install pure-JS server dependencies natively on host runner
# (Avoids QEMU arm64 emulation issues while remaining 100% multi-arch compatible)
FROM --platform=$BUILDPLATFORM node:22-alpine AS builder

WORKDIR /app

COPY package.json ./
RUN npm install --legacy-peer-deps

COPY . .
ENV VITE_BASE_PATH=/
RUN npm run build

# Pure-JS runtime dependencies for server.ts (zero native binaries)
WORKDIR /prod
RUN npm init -y && npm install --omit=dev --no-audit --no-fund express dotenv

# Stage 2: Lightweight Node.js production server serving dist/ + /api/auth/*
FROM node:22-alpine

WORKDIR /app

COPY --from=builder /prod/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/server.ts ./server.ts
COPY --from=builder /app/package.json ./package.json

ENV NODE_ENV=production
ENV PORT=80

EXPOSE 80

CMD ["node", "server.ts"]
