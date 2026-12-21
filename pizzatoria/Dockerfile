FROM node:24-alpine
WORKDIR /app
COPY menu.js booking.js slice.svg ./
COPY fonts ./fonts
COPY assets/u0.jpg ./assets/u0.jpg
COPY admin ./admin
EXPOSE 3000
CMD ["node","admin/server.cjs"]
