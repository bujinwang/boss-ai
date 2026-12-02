#!/bin/sh
set -eu

echo "Running database migrations..."
node apps/api/dist/migrate.js

echo "Starting 掌柜 AI..."
exec node apps/api/dist/server.js
