#!/bin/zsh
# Spike #3037 W2: block bench rerun and timed runs (plan section 5 Q2), under the soak lock.
NODE_BIN=${SPIKE_NODE_BIN:-$HOME/.nvm/versions/node/v22.23.2/bin}
[ -d "$NODE_BIN" ] && export PATH="$NODE_BIN:$PATH"
unset -f node corepack npm npx yarn 2>/dev/null; hash -r
S=${0:A:h}
ROOT=$(git -C "$S" rev-parse --show-toplevel)
WT=${SPIKE_WT:?set SPIKE_WT to a checkout of spike-3037/way2-reapply}
L=$S/w2-logs
LOCK=${SPIKE_LOCK:-${TMPDIR:-/tmp}/spike-3037-soak.lock}
cd $WT || exit 1
until mkdir $LOCK 2>/dev/null; do sleep 30; done
trap 'rmdir $LOCK' EXIT
echo "lock taken $(date '+%H:%M:%S') load $(uptime | sed 's/.*averages: //')"
s=$(date +%s)
VITE_REPLAY_BLOCK=1 corepack yarn workspace @miragon/bpmn-modeler vitest run --project bpmn-modeler-browser --silent=false src/localEditReplayBlock.browser.spec.ts > $L/bench-run3.log 2>&1
echo "bench exit $? $(( $(date +%s) - s )) s load $(uptime | sed 's/.*averages: //')"
for mode in drop merge; do
  s=$(date +%s)
  if [ $mode = drop ]; then export VITE_PEER_SIM_MERGE=0; else unset VITE_PEER_SIM_MERGE; fi
  VITE_PEER_SIM=1 VITE_PEER_SIM_ONLY='^(small|medium500)-n4-P3s-ours$' VITE_PEER_SIM_SEEDS=0,1,2,3,4,5,6,7,8,9 \
    corepack yarn vitest run --project bpmn-webview-browser --silent=false \
    apps/bpmn-webview/src/composition/peerChangeCrossingSim.browser.spec.ts > $L/timed-$mode.log 2>&1
  echo "timed $mode exit $? $(( $(date +%s) - s )) s load $(uptime | sed 's/.*averages: //')"
  grep -E "Test Files|Tests " $L/timed-$mode.log
done
echo "done $(date '+%H:%M:%S')"
