#!/bin/bash
# E3c of #3037: ourHost, ourHostUngated, ourHostDerivedRoute offline plus the page strategy pageDerivedRoute, per model.
. ~/.nvm/nvm.sh >/dev/null && nvm use 22 >/dev/null
WT=/home/dev/src/bpmn-modeler/.claude/worktrees/wf_8936a2c2-410-3
L=/tmp/claude-1000/-home-dev-orca-workspaces-bpmn-modeler-volute/5c4012ff-8074-4c0f-a8f8-c026f1c2d103/scratchpad/e3c
cd $WT || exit 1
run() { env VITE_PEER_SIM=1 VITE_PEER_SIM_ONLY='^pairs$' VITE_PEER_SIM_PAIR_MODELS=$1 VITE_PEER_SIM_PAGE_STRATEGIES='^pageDerivedRoute$' \
  corepack yarn vitest run --project bpmn-webview-browser --silent=false \
  apps/bpmn-webview/src/composition/peerChangeCrossingSim.browser.spec.ts > $L/pairs-$1.log 2>&1; echo "$1 exit $? $(date '+%H:%M:%S')"; }
s=$(date +%s)
echo "start $(date '+%H:%M:%S') head $(git rev-parse --short HEAD) load $(uptime | sed 's/.*average: //')"
run small & run lanes & run gateway &
wait
echo "done $(date '+%H:%M:%S') $(( $(date +%s) - s )) s load $(uptime | sed 's/.*average: //')"
for m in small lanes gateway; do grep PEER_PAIRS_RESULT $L/pairs-$m.log | sed 's/^.*PEER_PAIRS_RESULT /PEER_PAIRS_RESULT /'; done > $L/pairs-all.jsonl
wc -l $L/pairs-all.jsonl
