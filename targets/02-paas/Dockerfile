# syntax=docker/dockerfile:1
FROM oven/bun:1.4.4 AS bun

FROM node:24-slim
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
RUN ln -s bun /usr/local/bin/bunx
# The app at the exact version in apps.lock.json. A test keeps the two the same.
ARG APP_SHA=bebf23778dd6767edd1a44545c4f8e8efc6a4352
ADD https://github.com/learnwithparam/ai-bootcamp.git#${APP_SHA} /app
WORKDIR /app
# Only this app and what it needs. The whole workspace makes an image over a gigabyte larger.
RUN bun install --frozen-lockfile --filter @bootcamp/site-assistant --filter ./ && bunx auth@1.7.23 --version
# Let the sign-in use the real address of the site, not only localhost.
COPY image/public-url.ts /tmp/public-url.ts
RUN bun /tmp/public-url.ts
# The app was only ever run with next dev. A production build also checks types, and needs this one line.
COPY image/markdown.d.ts /app/02-site-assistant/markdown.d.ts
# The build reads these but never connects. Real values arrive when the container starts.
RUN cd 02-site-assistant && DATABASE_URL=postgres://build@127.0.0.1:1/build BETTER_AUTH_SECRET=used-only-while-building-the-image NEXT_TELEMETRY_DISABLED=1 ./node_modules/.bin/next build
COPY image/release.sh /app/release.sh
COPY image/index-if-empty.ts /app/02-site-assistant/index-if-empty.ts
ENV NODE_ENV=production PORT=10000 NEXT_TELEMETRY_DISABLED=1
EXPOSE 10000
WORKDIR /app/02-site-assistant
CMD ["sh", "-c", "exec ./node_modules/.bin/next start -p $PORT"]
