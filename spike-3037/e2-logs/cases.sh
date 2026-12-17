#!/bin/bash
# E2: the gate case table (E3c), to show the gate unchanged on this branch.
. ~/.nvm/nvm.sh >/dev/null && nvm use 22 >/dev/null
W=/home/dev/src/bpmn-modeler/.claude/worktrees/wf_92b6aff9-d77-3
S=/tmp/claude-1000/-home-dev-orca-workspaces-bpmn-modeler-volute/5c4012ff-8074-4c0f-a8f8-c026f1c2d103/scratchpad/e2
cd $W || exit 1
E3C_CASES=1 corepack yarn vitest run --project modeler-core --silent=false \
  libs/modeler-core/src/modeler/bpmn/adapter/out/crossingEdit/BpmnCrossingEditRules.cases.spec.ts > $S/cases.log 2>&1
echo "exit $?"
grep -o '{"row".*}' $S/cases.log > $S/cases.jsonl
wc -l < $S/cases.jsonl
cmp $S/cases.jsonl $S/../e3c2/cases-new.jsonl && echo "identical to E3c after the fix"
