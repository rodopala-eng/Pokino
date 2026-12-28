FROM node:22-alpine
WORKDIR /app
COPY package.json game.js server.js ./
COPY Public ./Public
ENV PORT=3000
EXPOSE 3000
CMD ["npm", "start"]
