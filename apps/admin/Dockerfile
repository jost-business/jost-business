# Stage 1: Build
FROM node:26-alpine AS builder

WORKDIR /app

COPY package*.json ./
RUN npm ci --legacy-peer-deps

COPY . .
RUN npx nx build admin --configuration production

# Stage 2: Runtime
FROM node:26-alpine

WORKDIR /app

RUN npm install -g serve

COPY --from=builder /app/dist/apps/admin/browser /app/dist

EXPOSE 3012

# -s: every unknown path gets index.html, so deep links like /admin/accounts/<id> work
CMD ["serve", "-s", "/app/dist", "-l", "3012"]
