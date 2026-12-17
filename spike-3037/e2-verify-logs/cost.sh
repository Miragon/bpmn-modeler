#!/bin/bash
# E2 verify: the cost bench with the verify cases, n runs in a row, load recorded before and after each.
. ~/.nvm/nvm.sh >/dev/null && nvm use 22 >/dev/null
W=/home/dev/src/bpmn-modeler/.claude/worktrees/wf_92b6aff9-d77-4
S=/tmp/claude-1000/-home-dev-orca-workspaces-bpmn-modeler-volute/5c4012ff-8074-4c0f-a8f8-c026f1c2d103/scratchpad/e2/verify
cd $W || exit 1
echo "nproc $(nproc); other vitest processes: $(pgrep -fc 'vitest' )"
for i in $(seq 1 ${1:-2}); do
  echo "cost $i start $(date '+%H:%M:%S') load $(cut -d' ' -f1-3 /proc/loadavg)"
  MERGE_COST=1 MERGE_COST_VERIFY=1 MERGE_COST_RUNS=${2:-41} corepack yarn vitest run --project modeler-core --silent=false \
    libs/modeler-core/src/modeler/bpmn/adapter/out/crossingEdit/ElementKeyedMerge.cost.spec.ts > $S/cost-$i.log 2>&1
  echo "cost $i exit $? end $(date '+%H:%M:%S') load $(cut -d' ' -f1-3 /proc/loadavg)"
  grep -o 'WAY4_COST .*' $S/cost-$i.log
done
