# Stage 1: Build
FROM node:26-alpine AS builder

WORKDIR /app

COPY package*.json ./
RUN npm ci --legacy-peer-deps

COPY . .
# Prerenders every page and puts 404.html and sitemap.xml next to them (ADR 0020)
RUN npx nx run site:assemble

# Stage 2: Runtime
FROM node:26-alpine

WORKDIR /app

RUN npm install -g serve@14

COPY --from=builder /app/dist/site-static /app/dist

EXPOSE 3013

# Without -s, unlike the other apps: every page has its own file, and an
# unknown address gets 404.html with status 404. Folders are not listed
# (public/serve.json)
CMD ["serve", "/app/dist", "-l", "3013"]
