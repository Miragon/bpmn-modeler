#!/bin/bash
# E3c2: the route oracle on one head: pairs + fuzz seed 3037 (360), then fresh seeds 1, 42, 9001 (1000 each).
. ~/.nvm/nvm.sh >/dev/null && nvm use 22 >/dev/null
W=$1; L=$2
S=/tmp/claude-1000/-home-dev-orca-workspaces-bpmn-modeler-volute/5c4012ff-8074-4c0f-a8f8-c026f1c2d103/scratchpad/e3c2
cd $W || exit 1
spec=apps/bpmn-webview/src/composition/derivedRouteOracle.browser.spec.ts
echo "$L start $(date '+%H:%M:%S') head $(git rev-parse --short HEAD) load $(cut -d' ' -f1-3 /proc/loadavg)"
VITE_ROUTE_ORACLE=1 corepack yarn vitest run --project bpmn-webview-browser --silent=false $spec > $S/oracle-$L-main.log 2>&1; echo "$L main exit $?"
for seed in 1 42 9001; do
  VITE_ROUTE_ORACLE=1 VITE_ROUTE_ORACLE_ONLY=fuzz VITE_ROUTE_ORACLE_SEED=$seed VITE_ROUTE_ORACLE_FUZZ=1000 \
    corepack yarn vitest run --project bpmn-webview-browser --silent=false $spec > $S/oracle-$L-seed-$seed.log 2>&1; echo "$L seed $seed exit $?"
done
echo "$L done $(date '+%H:%M:%S') load $(cut -d' ' -f1-3 /proc/loadavg)"
