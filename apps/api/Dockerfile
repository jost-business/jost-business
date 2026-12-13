# Stage 1: Build
FROM node:26-alpine AS builder

WORKDIR /app

COPY package*.json ./
RUN npm ci --legacy-peer-deps

COPY . .
RUN npx nx build api --configuration=production

# Stage 2: Runtime
FROM node:26-alpine

WORKDIR /app

COPY --from=builder /app/dist/apps/api ./

# The learning app converts uploads and cuts clips with ffmpeg (ADR 0004)
RUN apk add --no-cache ffmpeg

RUN npm ci --omit=dev

EXPOSE 3005

ENV NODE_ENV=production HOST=0.0.0.0 PORT=3005

CMD ["node", "main.js"]
