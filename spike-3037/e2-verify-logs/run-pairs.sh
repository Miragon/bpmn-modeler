#!/bin/bash
# E2: the pairs harness, offline strategies only (no page strategy), on the given models in parallel.
# Usage: run-pairs.sh <label> <model>...
. ~/.nvm/nvm.sh >/dev/null && nvm use 22 >/dev/null
W=/home/dev/src/bpmn-modeler/.claude/worktrees/wf_92b6aff9-d77-4
S=/tmp/claude-1000/-home-dev-orca-workspaces-bpmn-modeler-volute/5c4012ff-8074-4c0f-a8f8-c026f1c2d103/scratchpad/e2/verify
L=$1; shift
cd $W || exit 1
run() { env VITE_PEER_SIM=1 VITE_PEER_SIM_LABEL_ORACLE=1 VITE_PEER_SIM_ONLY='^pairs$' VITE_PEER_SIM_PAIR_MODELS=$1 VITE_PEER_SIM_PAGE_STRATEGIES='^none$' \
  corepack yarn vitest run --project bpmn-webview-browser --silent=false \
  apps/bpmn-webview/src/composition/peerChangeCrossingSim.browser.spec.ts > $S/pairs-$L-$1.log 2>&1; echo "$L $1 exit $? $(date '+%H:%M:%S')"; }
s=$(date +%s)
echo "$L start $(date '+%H:%M:%S') head $(git rev-parse --short HEAD) load $(cut -d' ' -f1-3 /proc/loadavg)"
for m in "$@"; do run $m & done
wait
echo "$L done $(date '+%H:%M:%S') $(( $(date +%s) - s )) s load $(cut -d' ' -f1-3 /proc/loadavg)"
for m in "$@"; do grep PEER_PAIRS_RESULT $S/pairs-$L-$m.log | sed 's/^.*PEER_PAIRS_RESULT /PEER_PAIRS_RESULT /'; done > $S/pairs-$L.jsonl
wc -l $S/pairs-$L.jsonl
