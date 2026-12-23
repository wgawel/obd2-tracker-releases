FROM node:24-alpine
WORKDIR /app
COPY *.mjs *.html panel.css ./
EXPOSE 8091 8099
CMD ["node", "/app/server.mjs"]
