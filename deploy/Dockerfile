FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build

FROM node:22-alpine
RUN apk upgrade --no-cache \
    && rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx
ENV NODE_ENV=production PORT=4219 CHATFOLD_VISITS_DIR=/data/visits
WORKDIR /app
COPY --from=build --chown=node:node /app/dist ./dist
COPY --from=build --chown=node:node /app/_server ./_server
COPY --from=build --chown=node:node /app/api ./api
COPY --from=build --chown=node:node /app/static/source.mjs ./static/source.mjs
COPY --from=build --chown=node:node /app/deploy/server.mjs ./deploy/server.mjs
COPY --from=build --chown=node:node /app/vercel.json ./vercel.json
COPY --from=build --chown=node:node /app/package.json ./package.json
USER node
EXPOSE 4219
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=2 CMD node -e 'fetch("http://127.0.0.1:4219/api/health").then(r=>r.json()).then(x=>process.exit(x.ok&&x.paymentMode==="live"?0:1)).catch(()=>process.exit(1))'
CMD ["node", "deploy/server.mjs"]
