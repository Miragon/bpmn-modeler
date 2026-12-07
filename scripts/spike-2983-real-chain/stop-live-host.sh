#!/bin/bash
: "${REALCHAIN_DIR:?set REALCHAIN_DIR}"
if [ -f "$REALCHAIN_DIR/live-host.pid" ]; then
  kill "$(cat "$REALCHAIN_DIR/live-host.pid")" 2>/dev/null && echo "stopped $(cat "$REALCHAIN_DIR/live-host.pid")"
  rm -f "$REALCHAIN_DIR/live-host.pid"
fi
