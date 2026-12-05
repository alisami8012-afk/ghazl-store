# For any host that runs Docker (Railway, Fly.io, a VPS…). Render can use render.yaml instead.
FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production DATA_DIR=/data/data UPLOAD_DIR=/data/uploads
COPY package*.json ./
RUN npm ci --omit=dev
COPY . .
VOLUME /data
EXPOSE 3000
CMD ["npm", "start"]
