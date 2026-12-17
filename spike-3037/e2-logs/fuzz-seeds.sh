#!/bin/bash
S=/tmp/claude-1000/-home-dev-orca-workspaces-bpmn-modeler-volute/5c4012ff-8074-4c0f-a8f8-c026f1c2d103/scratchpad/e2
for seed in "$@"; do
  bash $S/run-fuzz.sh f$seed $seed 1000 1
  python3 -I /home/dev/src/bpmn-modeler/.claude/worktrees/wf_92b6aff9-d77-3/spike-3037/e2-fuzz.py $S/fuzz-f$seed.log --list > $S/fuzz-f$seed.summary.txt
done
