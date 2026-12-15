#!/bin/bash
# Session 1: 3 runs x 2 sizes x 5 conditions, 60 s peer each, plus 2 warm-boot windows, one container session.
O=/tmp/claude-1000/-home-dev-orca-workspaces-bpmn-modeler-waspfish/bd409d41-8f5c-4334-91ad-1549116cdf43/scratchpad/spike-3144-cadence
cd /tmp/spike-3144
( while true; do echo "$(date -u +%H:%M:%S) $(uptime | sed 's/.*load average: //') containers=$(docker ps -q 2>/dev/null | wc -l)"; sleep 30; done ) > $O/logs/run1-load.log 2>&1 &
SAMPLER=$!
git -C /tmp/spike-3144 diff > $O/logs/run1-tree.diff
SPIKE_RUNS=3 SPIKE_SIZES=500,2000 SPIKE_PEER_S=60 SPIKE_WARM_RUNS=3 SPIKE_WARM_WINDOWS=2 VSCODE_SMOKE_FILTER=spike-cadence \
  flock /tmp/spike-3144-docker.lock node /tmp/spike-3144/apps/vscode-plugin/test/smoke/run-in-container.mjs > $O/logs/run1.log 2>&1
echo "exit $?" >> $O/logs/run1.log
cp /tmp/spike-3144/test-results/vscode-smoke/spike-cadence/results.jsonl $O/logs/run1.jsonl
kill $SAMPLER
