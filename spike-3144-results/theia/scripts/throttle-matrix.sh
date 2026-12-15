#!/usr/bin/env bash
# Three rounds; each round runs the tab-hidden and the bottom-collapsed app side by side (timer behaviour, not CPU, is measured).
S=/tmp/claude-1000/-home-dev-orca-workspaces-bpmn-modeler-waspfish/bd409d41-8f5c-4334-91ad-1549116cdf43/scratchpad/spike-3144/theia
cd $S/scripts
for r in 1 2 3; do
  echo "$(date +%T) round $r"
  timeout 600 xvfb-run -a -s "-screen 0 1920x1200x24" node throttle.mjs $S/throttle/tab/run$r > $S/throttle-tab-run$r.log 2>&1 &
  sleep 2
  timeout 600 xvfb-run -a -s "-screen 0 1920x1200x24" node throttle.mjs $S/throttle/bottom/run$r --bottom > $S/throttle-bottom-run$r.log 2>&1 &
  wait
done
echo THROTTLE_DONE
