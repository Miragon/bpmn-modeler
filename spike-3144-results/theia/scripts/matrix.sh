#!/usr/bin/env bash
# Runs every condition three times, round-robin, one app at a time.
S=/tmp/claude-1000/-home-dev-orca-workspaces-bpmn-modeler-waspfish/bd409d41-8f5c-4334-91ad-1549116cdf43/scratchpad/spike-3144/theia
cd $S/scripts
declare -A C=(
  [A-tab-import-burst]="--import --burst"
  [B-tab-owe-burst]="--owe --burst"
  [C-tab-import-align]="--import --align"
  [D-tab-import-align-hiddenEdit]="--import --align --hiddenEdit"
  [E-bottom-import-align-burst]="--import --align --bottom --burst"
  [F-bottom-owe-align-hiddenEdit]="--owe --align --bottom --hiddenEdit"
  [G-bottom-import-hiddenEdit]="--import --bottom --hiddenEdit"
  [H-scale-import-align-hiddenEdit]="--import --align --hiddenEdit --mode scale"
  [I-cv-import-align-hiddenEdit]="--import --align --hiddenEdit --mode cv"
)
for r in 1 2 3; do
  for name in $(printf '%s\n' "${!C[@]}" | sort); do
    out=$S/matrix/$name/run$r
    mkdir -p $out
    echo "$(date +%T) $name run$r: ${C[$name]}"
    WATCHDOG_S=200 timeout 260 xvfb-run -a -s "-screen 0 1920x1200x24" node run.mjs $out ${C[$name]} > $out/stdout.log 2>&1
    tail -n 1 $out/stdout.log
  done
done
echo MATRIX_DONE
