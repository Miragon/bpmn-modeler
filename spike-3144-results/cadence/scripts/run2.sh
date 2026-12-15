#!/bin/bash
# Session 2: runs 4-5 of 500 and 2000 (all conditions) and 1000 nodes (import, cadence24, cadence46).
O=/tmp/claude-1000/-home-dev-orca-workspaces-bpmn-modeler-waspfish/bd409d41-8f5c-4334-91ad-1549116cdf43/scratchpad/spike-3144-cadence
cd /tmp/spike-3144
( while true; do echo "$(date -u +%H:%M:%S) $(uptime | sed 's/.*load average: //') containers=$(docker ps -q 2>/dev/null | wc -l)"; sleep 30; done ) > $O/logs/run2-load.log 2>&1 &
SAMPLER=$!
git -C /tmp/spike-3144 diff > $O/logs/run2-tree.diff
SPIKE_RUN_FROM=4 SPIKE_RUNS=2 SPIKE_SIZES=500,1000,2000 SPIKE_SIZE_CONDITIONS=1000=import+cadence24+cadence46 SPIKE_PEER_S=60 SPIKE_WARM_WINDOWS=0 VSCODE_SMOKE_FILTER=spike-cadence \
  flock /tmp/spike-3144-docker.lock node /tmp/spike-3144/apps/vscode-plugin/test/smoke/run-in-container.mjs > $O/logs/run2.log 2>&1
echo "exit $?" >> $O/logs/run2.log
cp /tmp/spike-3144/test-results/vscode-smoke/spike-cadence/results.jsonl $O/logs/run2.jsonl
kill $SAMPLER
