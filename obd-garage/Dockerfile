FROM node:24-alpine
WORKDIR /app
COPY server.mjs tracks.mjs panel.mjs stats.mjs panel.css index.html ./
EXPOSE 8091
CMD ["node", "/app/server.mjs"]
