#!/bin/zsh
# Spike #3037 after #3152 and #3156: ourHost (gated) and ourHostUngated offline in every process; page strategies
# pageReplayBehindLineMerge (composite), pageLineMergeOnly (proof), pageReplay (drop host). Pairs, no lock.
NODE_BIN=${SPIKE_NODE_BIN:-$HOME/.nvm/versions/node/v22.23.2/bin}
[ -d "$NODE_BIN" ] && export PATH="$NODE_BIN:$PATH"
unset -f node corepack npm npx yarn 2>/dev/null; hash -r
S=${0:A:h}
ROOT=$(git -C "$S" rev-parse --show-toplevel)
WT=${SPIKE_WT:-$ROOT}  # a checkout of spike-3037/way2-composite; default: this repository
L=$S/c3-logs
cd $WT || exit 1
run() { env VITE_PEER_SIM=1 VITE_PEER_SIM_ONLY='^pairs$' VITE_PEER_SIM_PAIR_MODELS=$1 VITE_PEER_SIM_PAGE_STRATEGIES=$2 \
  corepack yarn vitest run --project bpmn-webview-browser --silent=false \
  apps/bpmn-webview/src/composition/peerChangeCrossingSim.browser.spec.ts > $L/$3.log 2>&1; echo "$3 exit $? $(date '+%H:%M:%S')"; }
s=$(date +%s)
echo "start $(date '+%H:%M:%S') head $(git rev-parse --short HEAD) load $(uptime | sed 's/.*averages: //')"
run small '^(pageReplayBehindLineMerge|pageLineMergeOnly|pageReplay)$' pairs-small &
run lanes '^(pageReplayBehindLineMerge|pageLineMergeOnly|pageReplay)$' pairs-lanes &
run gateway '^pageReplayBehindLineMerge$' pairs-gateway-composite &
run gateway '^pageLineMergeOnly$' pairs-gateway-proof &
run gateway '^pageReplay$' pairs-gateway-replay &
wait
echo "done $(date '+%H:%M:%S') $(( $(date +%s) - s )) s load $(uptime | sed 's/.*averages: //')"
cat $L/pairs-small.log $L/pairs-lanes.log $L/pairs-gateway-composite.log $L/pairs-gateway-proof.log $L/pairs-gateway-replay.log \
  | grep PEER_PAIRS_RESULT | sed 's/^.*PEER_PAIRS_RESULT /PEER_PAIRS_RESULT /' > $L/pairs-all.jsonl
wc -l $L/pairs-all.jsonl
