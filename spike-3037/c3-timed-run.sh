#!/bin/zsh
# Spike #3037: timed runs (plan section 5 Q2) for Way 2 behind the core's line merge, under the soak lock.
# Usage: c3-timed-run.sh [log suffix]   (writes c-logs/timed-composite-onrefusal<suffix>.log and its summary)
# The timed runs rename only (peerChangeCrossingSim.browser.spec.ts, timed block); they measure cost and feedback, not Q1.
NODE_BIN=${SPIKE_NODE_BIN:-$HOME/.nvm/versions/node/v22.23.2/bin}
[ -d "$NODE_BIN" ] && export PATH="$NODE_BIN:$PATH"
unset -f node corepack npm npx yarn 2>/dev/null; hash -r
S=${0:A:h}
ROOT=$(git -C "$S" rev-parse --show-toplevel)
WT=${SPIKE_WT:-$ROOT}  # a checkout of spike-3037/way2-composite; default: this repository
L=$S/c3-logs
LOCK=${SPIKE_LOCK:-${TMPDIR:-/tmp}/spike-3037-soak.lock}
SUFFIX=${1:-}
mkdir -p $L
cd $WT || exit 1
until mkdir $LOCK 2>/dev/null; do sleep 30; done
trap 'rmdir $LOCK' EXIT
echo "lock taken $(date '+%H:%M:%S') load $(uptime | sed 's/.*averages: //')"
s=$(date +%s)
# Merging host (VITE_PEER_SIM_MERGE unset) running the core's CrossingEditMerge and gate; the page waits for the verdict and replays only after a refusal.
VITE_PEER_SIM=1 VITE_PEER_SIM_CORE_MERGE=1 VITE_PEER_SIM_REPLAY_ON_REFUSAL=1 VITE_PEER_SIM_ONLY='^(small|medium500)-n4-P3s-ours$' \
  VITE_PEER_SIM_SEEDS=0,1,2,3,4,5,6,7,8,9 \
  corepack yarn vitest run --project bpmn-webview-browser --silent=false \
  apps/bpmn-webview/src/composition/peerChangeCrossingSim.browser.spec.ts > $L/timed-composite-onrefusal$SUFFIX.log 2>&1
echo "timed composite exit $? $(( $(date +%s) - s )) s load $(uptime | sed 's/.*averages: //')"
grep -E "Test Files|Tests " $L/timed-composite-onrefusal$SUFFIX.log
command python3 $S/w2-timed-summary.py $L/timed-composite-onrefusal$SUFFIX.log > $L/timed-composite-onrefusal$SUFFIX-summary.txt
echo "done $(date '+%H:%M:%S')"
