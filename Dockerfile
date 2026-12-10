FROM node:22-alpine

WORKDIR /app
COPY . .

ENV PORT=8080
ENV ESTADO_PATH=/var/data/estado.json
ENV USUARIOS_PATH=/var/data/usuarios.json

EXPOSE 8080

CMD ["node", "servidor/servidor.js"]
