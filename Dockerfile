FROM node:26-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm test && npm run build

FROM node:26-slim AS server
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY server ./server
COPY --chown=node spaces ./spaces
USER node
CMD ["node", "server/main.ts"]

FROM nginx:1.30.6-alpine AS web
COPY nginx.conf /etc/nginx/templates/default.conf.template
COPY --from=build /app/dist /usr/share/nginx/html
COPY --from=build /app/node_modules/@excalidraw/excalidraw/dist/prod/fonts /usr/share/nginx/html/fonts
