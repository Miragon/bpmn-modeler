// Runs `test:vscode` in a Linux container under Xvfb, so no VS Code window
// opens on the host and nothing takes the focus.
import console from "node:console";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";

import {
    containerEngine,
    repositoryRoot,
    run,
    smokeImage,
    VOLUMES,
    workingTreeFiles,
} from "./containerImage.mjs";

const hostResults = join(repositoryRoot, "test-results/vscode-smoke");

const CONTAINER_SCRIPT = `set -euo pipefail
say() { echo "[vscode-smoke:container] $*"; }
step() {
  local name=$1; shift
  local start=$(date +%s)
  if ! "$@" > "/tmp/$name.log" 2>&1; then
    tail -n 60 "/tmp/$name.log"
    say "$name failed after $(( $(date +%s) - start )) s"
    exit 1
  fi
  say "$name in $(( $(date +%s) - start )) s"
}
mkdir -p /work
tar -C /repo --null -T /files.txt -cf - | tar -C /work -xf -
cd /work
# The root \`prepare\` script configures Git hooks and fails outside a repository.
git init -q
step install corepack yarn install --immutable
step build corepack yarn build
set +e
# VSCODE_SMOKE_FILTER narrows the run to the suites whose file path contains one of its words.
xvfb-run -a -s "-screen 0 1920x1200x24" corepack yarn workspace vs-code-bpmn-modeler test:vscode \${VSCODE_SMOKE_FILTER:-}
code=$?
set -e
if [ -d test-results/vscode-smoke ]; then cp -R test-results/vscode-smoke/. /results/; fi
if [ -n "$HOST_UID" ]; then chown -R "$HOST_UID:$HOST_GID" /results; fi
exit "$code"
`;

const engine = containerEngine();
const image = await smokeImage(engine, "vscode-smoke").catch((error) => {
    console.error(String(error));
    process.exit(1);
});

rmSync(hostResults, { recursive: true, force: true });
mkdirSync(hostResults, { recursive: true });
const listDirectory = mkdtempSync(join(tmpdir(), "bpmn-modeler-vscode-smoke-"));
const fileList = join(listDirectory, "files.txt");
writeFileSync(fileList, workingTreeFiles().join("\0"));

const forwarded = ["VSCODE_SMOKE_VERSION", "VSCODE_SMOKE_FILTER"].filter(
    (name) => process.env[name],
);
const started = Date.now();
const exitCode = await run(engine, [
    "run",
    "--rm",
    // Reaps VS Code's many processes and passes Ctrl+C on.
    "--init",
    // Chromium's shared memory; the 64 MB default crashes renderers.
    "--shm-size=1g",
    // A read-only bind mount needs no SELinux relabel of the whole repository.
    "--security-opt",
    "label=disable",
    "--volume",
    `${repositoryRoot}:/repo:ro`,
    "--volume",
    `${fileList}:/files.txt:ro`,
    "--volume",
    `${hostResults}:/results`,
    "--volume",
    VOLUMES.vscode,
    "--volume",
    VOLUMES.yarn,
    "--env",
    `HOST_UID=${process.getuid?.() ?? ""}`,
    "--env",
    `HOST_GID=${process.getgid?.() ?? ""}`,
    ...forwarded.flatMap((name) => ["--env", name]),
    image,
    "bash",
    "-c",
    CONTAINER_SCRIPT,
]);
rmSync(listDirectory, { recursive: true, force: true });
console.log(
    `[vscode-smoke] exit code ${exitCode} after ${Math.round((Date.now() - started) / 1000)} s; results in ${hostResults}`,
);
process.exit(exitCode);
