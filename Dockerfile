# Stage 1: Build the static Vite bundle natively on the host runner (no QEMU emulation needed)
FROM --platform=$BUILDPLATFORM node:22-alpine AS builder

WORKDIR /app

COPY package.json ./
RUN npm install --legacy-peer-deps

COPY . .
ENV VITE_BASE_PATH=/
RUN npm run build

# Stage 2: Serve static SPA via lightweight Nginx
FROM nginx:1.27-alpine

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/dist /usr/share/nginx/html

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
