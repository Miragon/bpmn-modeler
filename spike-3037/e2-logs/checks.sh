#!/bin/bash
# E2: unit tests, typecheck, eslint on the changed files, architecture spec.
. ~/.nvm/nvm.sh >/dev/null && nvm use 22 >/dev/null
W=/home/dev/src/bpmn-modeler/.claude/worktrees/wf_92b6aff9-d77-3
S=/tmp/claude-1000/-home-dev-orca-workspaces-bpmn-modeler-volute/5c4012ff-8074-4c0f-a8f8-c026f1c2d103/scratchpad/e2
cd $W || exit 1
echo "== unit"
corepack yarn vitest run --project shared --project modeler-core --project bpmn-webview > $S/checks-unit.log 2>&1; echo "exit $?"
grep -E "Test Files|Tests  " $S/checks-unit.log | tail -2
echo "== typecheck"
for p in libs/shared/tsconfig.json libs/modeler-core/tsconfig.json apps/bpmn-webview/tsconfig.spec.json apps/bpmn-webview/tsconfig.app.json; do
  npx tsc --noEmit -p $p > $S/checks-tsc.log 2>&1; echo "$p exit $?"; head -5 $S/checks-tsc.log
done
echo "== eslint"
npx eslint libs/shared/src/textMerge/domain/elementKeyedMerge.ts libs/shared/src/textMerge/domain/elementKeyedMerge.spec.ts \
  libs/shared/src/textMerge/domain/tagAttributeMerge.ts libs/shared/src/textMerge/domain/tagAttributeMerge.spec.ts \
  libs/shared/src/textMerge/domain/diGeometryMerge.ts libs/shared/src/textMerge/domain/diGeometryMerge.spec.ts \
  libs/shared/src/textMerge/domain/crossingEdit.ts libs/shared/src/textMerge/domain/crossingEdit.spec.ts libs/shared/src/index.ts \
  libs/modeler-core/src/modeler/bpmn/adapter/out/crossingEdit/ElementKeyedMerge.cost.spec.ts \
  apps/bpmn-webview/src/composition/elementKeyedFuzz.browser.spec.ts apps/bpmn-webview/src/composition/peerChangeCrossingSim.browser.spec.ts \
  > $S/checks-eslint.log 2>&1; echo "exit $?"; tail -30 $S/checks-eslint.log
echo "== architecture"
corepack yarn vitest run tools/repo-checks/src/architecture.spec.ts > $S/checks-arch.log 2>&1; echo "exit $?"
grep -E "Test Files|Tests  |✗|×" $S/checks-arch.log | head -10
