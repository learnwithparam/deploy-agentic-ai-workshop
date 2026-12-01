# syntax=docker/dockerfile:1
# One image, two functions: the web pages and the queue worker.
FROM oven/bun:1.4.4 AS bun

FROM node:24-slim
# The adapter lets a normal web server run as a Lambda function.
COPY --from=public.ecr.aws/awsguru/aws-lambda-adapter:1.1.0 /lambda-adapter /opt/extensions/lambda-adapter
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
RUN ln -s bun /usr/local/bin/bunx
# The app at the exact version in apps.lock.json. A test keeps the two the same.
ARG APP_SHA=bebf23778dd6767edd1a44545c4f8e8efc6a4352
ADD https://github.com/learnwithparam/ai-bootcamp.git#${APP_SHA} /app
WORKDIR /app
RUN cd 06-research-agent && bun pm pkg set 'dependencies.@aws-sdk/client-sqs=3.1176.0'
RUN bun install --filter @bootcamp/research-agent --filter ./ && bunx auth@1.7.23 --version
# The only changes to the app: where it may be signed in to, and who does the research.
COPY image/patch.ts /tmp/patch.ts
RUN bun /tmp/patch.ts
COPY image/enqueue.ts image/worker.ts /app/06-research-agent/
COPY image/markdown.d.ts /app/06-research-agent/markdown.d.ts
# The build reads these but never connects. Real values arrive when the function starts.
RUN cd 06-research-agent && DATABASE_URL=postgres://build@127.0.0.1:1/build BETTER_AUTH_SECRET=used-only-while-building-the-image NEXT_TELEMETRY_DISABLED=1 ./node_modules/.bin/next build
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=8080
WORKDIR /app/06-research-agent
CMD ["./node_modules/.bin/next", "start", "-p", "8080"]
