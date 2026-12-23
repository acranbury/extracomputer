FROM node:22-alpine
WORKDIR /app
COPY server/package*.json ./
RUN npm ci --omit=dev --ignore-scripts && mkdir /data && chown node:node /data
COPY server/*.js ./
COPY server/public/ public/
COPY rebuild.html rebuild-offline.js public/
COPY rebuild/ public/rebuild/
COPY ti4/ public/ti4/
USER node
EXPOSE 3000
CMD ["node", "server.js"]
