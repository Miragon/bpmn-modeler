#!/bin/bash
# Inside the container: quits the running session (if any) and starts a new one under Xvfb.
cd /rc
node /rc/call.mjs quit >/dev/null 2>&1 || true
sleep 2
pkill -f "node run.mjs" 2>/dev/null || true
pkill -f "/vscode-linux-arm64-" 2>/dev/null || true
sleep 1
nohup xvfb-run -a -s "-screen 0 1920x1200x24" node run.mjs > /rc/out-run.log 2>&1 &
for i in $(seq 1 60); do
  if grep -q "session endpoint" /rc/out-run.log 2>/dev/null; then cat /rc/out-run.log; exit 0; fi
  sleep 1
done
cat /rc/out-run.log
exit 1
