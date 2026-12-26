#!/bin/sh
set -eu
node --version
pnpm --version
git --version
pnpm exec supabase --version
if command -v docker >/dev/null; then docker info --format "{{.ServerVersion}}" || true; fi
