# The medinfo app at a pinned version, built on the server itself.
FROM node:24.22.3-slim AS app
ARG APP_SHA=dd0e2334dbf7bd8255ad056b001dc0623db9dc5b
WORKDIR /opt/dw/app
ADD https://github.com/learnwithparam/agentic-ai-buildcamp.git#${APP_SHA} /opt/dw/app
RUN npm ci --no-audit --no-fund && npm run build:client && npm cache clean --force
ENV PORT=8787
# Run from source: the app reads its database migrations from files next to its source.
CMD ["node_modules/.bin/tsx", "src/server/index.ts"]

# The app's own identity setup starts containers, so it also needs the Docker command.
FROM app AS setup
COPY --from=docker:29.8.2-cli /usr/local/bin/docker /usr/local/bin/docker
COPY --from=docker:29.8.2-cli /usr/local/libexec/docker/cli-plugins/docker-compose /usr/local/libexec/docker/cli-plugins/docker-compose

FROM app
