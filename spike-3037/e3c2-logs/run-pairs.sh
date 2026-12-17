#!/bin/bash
# E3c2: the pairs harness on one head: ourHost, ourHostUngated, ourHostDerivedRoute offline plus pageDerivedRoute, three models in parallel.
. ~/.nvm/nvm.sh >/dev/null && nvm use 22 >/dev/null
W=$1; L=$2
S=/tmp/claude-1000/-home-dev-orca-workspaces-bpmn-modeler-volute/5c4012ff-8074-4c0f-a8f8-c026f1c2d103/scratchpad/e3c2
cd $W || exit 1
run() { env VITE_PEER_SIM=1 VITE_PEER_SIM_ONLY='^pairs$' VITE_PEER_SIM_PAIR_MODELS=$1 VITE_PEER_SIM_PAGE_STRATEGIES='^pageDerivedRoute$' \
  corepack yarn vitest run --project bpmn-webview-browser --silent=false \
  apps/bpmn-webview/src/composition/peerChangeCrossingSim.browser.spec.ts > $S/pairs-$L-$1.log 2>&1; echo "$L $1 exit $? $(date '+%H:%M:%S')"; }
s=$(date +%s)
echo "$L start $(date '+%H:%M:%S') head $(git rev-parse --short HEAD) load $(cut -d' ' -f1-3 /proc/loadavg)"
run small & run lanes & run gateway &
wait
echo "$L done $(date '+%H:%M:%S') $(( $(date +%s) - s )) s load $(cut -d' ' -f1-3 /proc/loadavg)"
for m in small lanes gateway; do grep PEER_PAIRS_RESULT $S/pairs-$L-$m.log | sed 's/^.*PEER_PAIRS_RESULT /PEER_PAIRS_RESULT /'; done > $S/pairs-$L.jsonl
wc -l $S/pairs-$L.jsonl
