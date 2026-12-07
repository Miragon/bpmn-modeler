#!/bin/bash
# Starts the designIQ Live Host on the Mac (Node >= 23.6), no auth, serving the
# spike content in place. REALCHAIN_DIR holds content/ (designiq.yml with
# `models: processes` and processes/*.bpmn); DESIGNIQ_DIR is a designIQ checkout
# installed with `pnpm install --filter "@designiq/live-host..." --filter "design-iq..."`.
set -euo pipefail
: "${REALCHAIN_DIR:?set REALCHAIN_DIR}"
: "${DESIGNIQ_DIR:?set DESIGNIQ_DIR}"
NODE24_BIN=${NODE24_BIN:-$HOME/.nvm/versions/node/v24.21.0/bin}
export PATH="$NODE24_BIN:$PATH"
mkdir -p "$REALCHAIN_DIR/live"
cd "$DESIGNIQ_DIR"
export LIVE_AUTH=none
export LIVE_DATA_DIR="$REALCHAIN_DIR/live"
export LIVE_HOST_CONTENT_DIR="$REALCHAIN_DIR/content"
export GITHUB_REPO=spike/models
nohup node apps/live-host/src/server.ts > "$REALCHAIN_DIR/live-host.log" 2>&1 &
echo $! > "$REALCHAIN_DIR/live-host.pid"
echo "live host pid $(cat "$REALCHAIN_DIR/live-host.pid")"
