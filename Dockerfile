# Imagem base do Node.js (alpine: ~10x menor que a imagem completa)
FROM node:18-alpine

# O DokkuSSH usa o cliente ssh para falar com os servidores Dokku.
# A imagem alpine não traz o ssh, então é preciso instalar.
RUN apk add --no-cache openssh-client

# Limita o heap do V8 para o GC trabalhar antes da memória crescer sem controle
ENV NODE_OPTIONS=--max-old-space-size=256

# Diretório de trabalho do aplicativo
WORKDIR /app

# Copiar arquivos do projeto para o diretório de trabalho
COPY src /app

# Instalar só as dependências de produção (sem nodemon/dev)
RUN npm ci --omit=dev

# Expor a porta 3000 para o mundo exterior
EXPOSE 3000

# Iniciar o aplicativo direto com node (sem o processo "npm start", que
# sozinho consumia ~65 MB de RAM)
CMD ["node", "deploy-app.js"]