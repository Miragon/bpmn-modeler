#!/bin/bash
# E3c2: the cost bench, old head and new head interleaved, three runs each; nothing else heavy runs meanwhile.
. ~/.nvm/nvm.sh >/dev/null && nvm use 22 >/dev/null
S=/tmp/claude-1000/-home-dev-orca-workspaces-bpmn-modeler-volute/5c4012ff-8074-4c0f-a8f8-c026f1c2d103/scratchpad/e3c2
NEW=/home/dev/src/bpmn-modeler/.claude/worktrees/wf_92b6aff9-d77-1
spec=libs/modeler-core/src/modeler/bpmn/adapter/out/crossingEdit/BpmnCrossingEditRules.cost.spec.ts
for run in 1 2 3; do
  for pair in "old:$S/wt-old" "new:$NEW"; do
    l=${pair%%:*}; w=${pair#*:}
    before=$(cut -d' ' -f1-3 /proc/loadavg)
    (cd $w && MERGE_COST=1 corepack yarn vitest run --project modeler-core --silent=false $spec > $S/cost-$l-$run.log 2>&1)
    echo "run $run $l exit $? load before $before after $(cut -d' ' -f1-3 /proc/loadavg)"
  done
done
