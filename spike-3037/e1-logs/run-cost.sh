#!/bin/bash
. ~/.nvm/nvm.sh >/dev/null && nvm use 22 >/dev/null
L=/tmp/claude-1000/-home-dev-orca-workspaces-bpmn-modeler-volute/5c4012ff-8074-4c0f-a8f8-c026f1c2d103/scratchpad/e1
cd /home/dev/src/bpmn-modeler/.claude/worktrees/wf_8936a2c2-410-2 || exit 1
for r in ${RUNS:-1 2 3}; do
  echo "run $r $(date '+%H:%M:%S') load $(uptime | sed 's/.*average: //')"
  MERGE_COST=1 MERGE_COST_VARIANTS=myers,anchoredMerge,anchoredMergeAndGate corepack yarn vitest run --project modeler-core --silent=false \
    libs/modeler-core/src/modeler/bpmn/adapter/out/crossingEdit/BpmnCrossingEditRules.cost.spec.ts > $L/cost-run$r.log 2>&1
  grep -h "MERGE_COST {" $L/cost-run$r.log | sed 's/^.*MERGE_COST /MERGE_COST /'
done
echo "done $(date '+%H:%M:%S') load $(uptime | sed 's/.*average: //')"
