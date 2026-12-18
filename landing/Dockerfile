# Dedicated landing image (Prompt 4.1).
# Build context is landing/ only, so the image contains just the landing
# service and its marketing assets:
#   docker build -t cattletrackers-landing landing/
# Base image matches the repository policy (root Dockerfile: node:22-alpine).
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production

COPY package*.json ./
RUN npm ci --omit=dev

COPY server.js ./
COPY public ./public

USER node
EXPOSE 3000
CMD ["node", "server.js"]