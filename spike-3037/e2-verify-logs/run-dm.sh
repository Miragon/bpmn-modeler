#!/bin/bash
# E2 verify: the seeded fuzz with the verify checks. Usage: run-fuzz.sh <label> <seed> <cases> [dump]
. ~/.nvm/nvm.sh >/dev/null && nvm use 22 >/dev/null
W=/home/dev/src/bpmn-modeler/.claude/worktrees/wf_92b6aff9-d77-4
S=/tmp/claude-1000/-home-dev-orca-workspaces-bpmn-modeler-volute/5c4012ff-8074-4c0f-a8f8-c026f1c2d103/scratchpad/e2/verify
cd $W || exit 1
s=$(date +%s)
echo "fuzz $1 seed $2 cases $3 start $(date '+%H:%M:%S') head $(git rev-parse --short HEAD) dirty $(git status --porcelain | wc -l) load $(cut -d' ' -f1-3 /proc/loadavg)"
env VITE_WAY4_FUZZ=1 VITE_WAY4_FUZZ_DELETE_MODIFY=1 VITE_WAY4_FUZZ_VERIFY=1 VITE_WAY4_FUZZ_SEED=$2 VITE_WAY4_FUZZ_CASES=$3 VITE_WAY4_FUZZ_DUMP=${4:-0} \
  corepack yarn vitest run --project bpmn-webview-browser --silent=false \
  apps/bpmn-webview/src/composition/elementKeyedFuzz.browser.spec.ts > $S/fuzz-$1.log 2>&1
echo "fuzz $1 exit $? $(( $(date +%s) - s )) s load $(cut -d' ' -f1-3 /proc/loadavg)"
grep -c WAY4_FUZZ_RESULT $S/fuzz-$1.log
