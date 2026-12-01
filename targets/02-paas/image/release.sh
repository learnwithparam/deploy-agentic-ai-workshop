#!/bin/sh
# Run before a new version takes traffic. Safe to run on every deploy.
set -eu
cd /app
bunx auth@1.7.23 migrate --config packages/auth/auth.ts -y
cd 02-site-assistant
# The first migration also switches on pgvector.
./node_modules/.bin/drizzle-kit migrate
bun index-if-empty.ts
