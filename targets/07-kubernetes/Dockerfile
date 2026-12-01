# The setup image: the app's own image, plus its setup script and the permission rules as JSON.
# Build contexts: "app" is the cloned app, "rules" holds model.json.
# Your registry puts its own address in front of the app image's name, so the name is passed in.
ARG APP_IMAGE
FROM ${APP_IMAGE}
USER root
COPY --from=app scripts ./scripts
COPY --from=rules model.json ./model.json
COPY image/patch-setup.ts /tmp/patch-setup.ts
RUN node_modules/.bin/tsx /tmp/patch-setup.ts && mkdir -p langfuse
