# syntax=docker/dockerfile:1
FROM oven/bun:1.4.4 AS bun

FROM node:24-slim
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
RUN ln -s bun /usr/local/bin/bunx
# The app at the exact version in apps.lock.json. A test keeps the two the same.
ARG APP_SHA=bebf23778dd6767edd1a44545c4f8e8efc6a4352
ADD https://github.com/learnwithparam/ai-bootcamp.git#${APP_SHA} /app
WORKDIR /app
# Only this app and what it needs.
RUN bun install --frozen-lockfile --filter @bootcamp/legal-intake --filter ./ && bunx auth@1.7.23 --version
# Let the sign-in use the real address of the site, not only localhost.
COPY image/patch.ts /tmp/patch.ts
RUN bun /tmp/patch.ts
# The app was only ever run with next dev. A production build also checks types, and needs this one line.
COPY image/markdown.d.ts /app/07-legal-intake/markdown.d.ts
# The build reads these but never connects. Real values arrive when the container starts.
RUN cd 07-legal-intake && DATABASE_URL=postgres://build@127.0.0.1:1/build BETTER_AUTH_SECRET=used-only-while-building-the-image LANGFUSE_PUBLIC_KEY=pk-off LANGFUSE_SECRET_KEY=sk-off LANGFUSE_BASE_URL=http://127.0.0.1:1 NEXT_TELEMETRY_DISABLED=1 ./node_modules/.bin/next build
ENV NODE_ENV=production PORT=8080 NEXT_TELEMETRY_DISABLED=1
EXPOSE 8080
WORKDIR /app/07-legal-intake
CMD ["sh", "-c", "exec ./node_modules/.bin/next start -p $PORT"]
