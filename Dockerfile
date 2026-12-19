FROM node:24-alpine
WORKDIR /app
COPY server.js core.js staff.js staff-cli.js vault.js retention.js retention-cli.js case-workflow.js check-storage.js ./
COPY public ./public
USER node
CMD ["node","server.js"]
