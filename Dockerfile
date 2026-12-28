# Imagem de produção. Os segredos vêm do ambiente do servidor, nunca da imagem.
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json prisma.config.ts ./
COPY prisma ./prisma
RUN npm ci
COPY nest-cli.json tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npx prisma generate && npm run build && npm prune --omit=dev --ignore-scripts

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json prisma.config.ts ./
COPY prisma ./prisma
USER node
EXPOSE 3002
HEALTHCHECK --interval=30s --timeout=8s --start-period=20s CMD wget -qO- "http://127.0.0.1:${PORT:-3002}/health" || exit 1
# Antes de cada nova versão, uma vez: npx prisma migrate deploy
CMD ["node", "dist/main.js"]
