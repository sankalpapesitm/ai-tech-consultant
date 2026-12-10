FROM node:22-alpine AS builder
WORKDIR /app

ARG VITE_KNOWLEDGE_API_URL=http://localhost:8001
ARG VITE_INBOX_API_URL=http://localhost:8002
ARG VITE_MEETING_API_URL=http://localhost:8003
ENV VITE_KNOWLEDGE_API_URL=$VITE_KNOWLEDGE_API_URL
ENV VITE_INBOX_API_URL=$VITE_INBOX_API_URL
ENV VITE_MEETING_API_URL=$VITE_MEETING_API_URL

COPY package.json ./
RUN npm install
COPY . .
RUN npm run build

FROM nginx:alpine
COPY --from=builder /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
