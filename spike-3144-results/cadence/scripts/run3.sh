#!/bin/bash
# Session 3: runs 6-7, repeats under a load gate (1-min load < 3 before each window); no current (always 0).
O=/tmp/claude-1000/-home-dev-orca-workspaces-bpmn-modeler-waspfish/bd409d41-8f5c-4334-91ad-1549116cdf43/scratchpad/spike-3144-cadence
cd /tmp/spike-3144
( while true; do echo "$(date -u +%H:%M:%S) $(uptime | sed 's/.*load average: //') containers=$(docker ps -q 2>/dev/null | wc -l)"; sleep 30; done ) > $O/logs/run3-load.log 2>&1 &
SAMPLER=$!
git -C /tmp/spike-3144 diff > $O/logs/run3-tree.diff
SPIKE_RUN_FROM=6 SPIKE_RUNS=2 SPIKE_SIZES=500,1000,2000 SPIKE_CONDITIONS=import,cadence24,cadence46,postonly SPIKE_SIZE_CONDITIONS=1000=import+cadence24+cadence46 SPIKE_PEER_S=60 SPIKE_WARM_WINDOWS=0 SPIKE_QUIET_LOAD=3 VSCODE_SMOKE_FILTER=spike-cadence \
  flock /tmp/spike-3144-docker.lock node /tmp/spike-3144/apps/vscode-plugin/test/smoke/run-in-container.mjs > $O/logs/run3.log 2>&1
echo "exit $?" >> $O/logs/run3.log
cp /tmp/spike-3144/test-results/vscode-smoke/spike-cadence/results.jsonl $O/logs/run3.jsonl
kill $SAMPLER
