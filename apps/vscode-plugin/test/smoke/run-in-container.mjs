// Runs `test:vscode` in a Linux container under Xvfb, so no VS Code window
// opens on the host and nothing takes the focus.
import console from "node:console";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";

import {
    containerEngine,
    containerEngineProblem,
    containerScript,
    repositoryRoot,
    run,
    smokeImage,
    VOLUMES,
    VSCODE_RUN_FLAGS,
    workingTreeFiles,
} from "./containerImage.mjs";

const hostResults = join(repositoryRoot, "test-results/vscode-smoke");

// VSCODE_SMOKE_FILTER narrows the run to the suites whose file path contains one of its words.
const CONTAINER_SCRIPT = containerScript(
    "vscode-smoke",
    "corepack yarn workspace vs-code-bpmn-modeler test:vscode ${VSCODE_SMOKE_FILTER:-}",
    "if [ -d test-results/vscode-smoke ]; then cp -R test-results/vscode-smoke/. /results/; fi\n",
);

const engine = containerEngine();
const engineProblem = containerEngineProblem(engine);
if (engineProblem) {
    console.error(`[vscode-smoke] ${engineProblem}`);
    process.exit(1);
}
const image = await smokeImage(engine, "vscode-smoke").catch((error) => {
    console.error(String(error));
    process.exit(1);
});

rmSync(hostResults, { recursive: true, force: true });
mkdirSync(hostResults, { recursive: true });
const listDirectory = mkdtempSync(join(tmpdir(), "bpmn-modeler-vscode-smoke-"));
const fileList = join(listDirectory, "files.txt");
writeFileSync(fileList, workingTreeFiles().join("\0"));

// SPIKE #3144: the spike suite's durations, runs and sizes.
const forwarded = [
    "VSCODE_SMOKE_VERSION",
    "VSCODE_SMOKE_FILTER",
    "SPIKE_BASE_S",
    "SPIKE_PEER_S",
    "SPIKE_LONG_S",
    "SPIKE_RUNS",
    "SPIKE_SIZES",
    "SPIKE_LONG_SIZES",
    "SPIKE_SKIP_SHORT",
    "SPIKE_LONG_MODES",
    "SPIKE_CONDITIONS",
    "SPIKE_WARM_RUNS",
    "SPIKE_WARM_WINDOWS",
    "SPIKE_RUN_FROM",
    "SPIKE_SIZE_CONDITIONS",
    "SPIKE_QUIET_LOAD",
].filter(
    (name) => process.env[name],
);
const started = Date.now();
const exitCode = await run(engine, [
    "run",
    "--rm",
    ...VSCODE_RUN_FLAGS,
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
