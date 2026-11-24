FROM node:22-slim

WORKDIR /app

COPY package.json ./
COPY server/package.json ./server/
COPY client/package.json ./client/

RUN npm install --prefix server && npm install --prefix client

COPY server ./server
COPY client ./client

RUN npm run build --prefix client

ENV PORT=4000
EXPOSE 4000

CMD ["node", "server/index.js"]
