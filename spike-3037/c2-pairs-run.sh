#!/bin/zsh
# Spike #3037: the corrected composite (replay on refusal) and its proof (replay off, same verdict wait), pairs, no lock.
NODE_BIN=${SPIKE_NODE_BIN:-$HOME/.nvm/versions/node/v22.23.2/bin}
[ -d "$NODE_BIN" ] && export PATH="$NODE_BIN:$PATH"
unset -f node corepack npm npx yarn 2>/dev/null; hash -r
S=${0:A:h}
ROOT=$(git -C "$S" rev-parse --show-toplevel)
WT=${SPIKE_WT:-$ROOT}  # a checkout of spike-3037/way2-composite; default: this repository
cd $WT || exit 1
run() { env VITE_PEER_SIM=1 VITE_PEER_SIM_ONLY='^pairs$' VITE_PEER_SIM_PAIR_MODELS=$1 VITE_PEER_SIM_PAGE_STRATEGIES=$2 \
  corepack yarn vitest run --project bpmn-webview-browser --silent=false \
  apps/bpmn-webview/src/composition/peerChangeCrossingSim.browser.spec.ts > $S/c-logs/$3.log 2>&1; echo "$3 exit $?"; }
s=$(date +%s)
echo "start $(date '+%H:%M:%S') load $(uptime | sed 's/.*averages: //')"
run small '^(pageReplayBehindLineMerge|pageLineMergeOnly)$' c2-pairs-small &
run lanes '^(pageReplayBehindLineMerge|pageLineMergeOnly)$' c2-pairs-lanes &
run gateway '^pageReplayBehindLineMerge$' c2-pairs-gateway-composite &
run gateway '^pageLineMergeOnly$' c2-pairs-gateway-proof &
wait
echo "done $(date '+%H:%M:%S') $(( $(date +%s) - s )) s load $(uptime | sed 's/.*averages: //')"
cat $S/c-logs/c2-pairs-small.log $S/c-logs/c2-pairs-lanes.log $S/c-logs/c2-pairs-gateway-composite.log $S/c-logs/c2-pairs-gateway-proof.log \
  | grep PEER_PAIRS_RESULT | sed 's/^.*PEER_PAIRS_RESULT /PEER_PAIRS_RESULT /' > $S/c-logs/c2-pairs-all.jsonl
wc -l $S/c-logs/c2-pairs-all.jsonl
