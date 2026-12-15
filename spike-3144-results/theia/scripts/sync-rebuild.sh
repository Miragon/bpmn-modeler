#!/usr/bin/env bash
# Copies the spike worktree's changed files into the private build copy and rebuilds the app.
set -euo pipefail
S=/tmp/claude-1000/-home-dev-orca-workspaces-bpmn-modeler-waspfish/bd409d41-8f5c-4334-91ad-1549116cdf43/scratchpad/spike-3144/theia
cd /tmp/spike-3144
git status --porcelain -z --untracked-files=all | tr '\0' '\n' | grep -v '^$' | cut -c4- > $S/logs/synced-files.txt
while read -r f; do
  if [ -f "$f" ]; then mkdir -p "$S/work/$(dirname "$f")"; cp "$f" "$S/work/$f"; fi
done < $S/logs/synced-files.txt
echo "synced:"; cat $S/logs/synced-files.txt
git diff > $S/logs/spike-diff-at-build.patch
cd $S/work
corepack yarn build > $S/logs/build.log 2>&1 && echo BUILD_OK
corepack yarn workspace @miragon/bpmn-modeler-standalone-extension build > $S/logs/ext-build.log 2>&1 && echo EXT_OK
corepack yarn workspace @miragon/bpmn-modeler-standalone package-plugin > $S/logs/plugins.log 2>&1 && corepack yarn workspace @miragon/bpmn-modeler-standalone bundle >> $S/logs/plugins.log 2>&1 && echo PLUGINS_OK
corepack yarn workspace @miragon/bpmn-modeler-standalone build:theia > $S/logs/theia-build.log 2>&1 && echo THEIA_OK
