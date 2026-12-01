// Runs the IntelliJ UI tests (`./gradlew uiTest`) in a Linux container under
// Xvfb, so no IDE window opens on the host and nothing takes the focus.
import { execFileSync, spawn, spawnSync } from "node:child_process";
import console from "node:console";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repositoryRoot = resolve(here, "../../../..");
const containerfile = join(here, "Containerfile");
const hostResults = join(repositoryRoot, "test-results/intellij-ui");
const bunVersion = readFileSync(
    join(repositoryRoot, "apps/modeler-bridge/.bun-version"),
    "utf8",
).trim();

const VOLUMES = {
    // The IDE the test runs in is a Gradle dependency of about 1.5 GB.
    gradle: "bpmn-modeler-intellij-ui-gradle-user:/home/node/.gradle",
    yarn: "bpmn-modeler-intellij-ui-yarn:/root/.yarn/berry",
};

const CONTAINER_SCRIPT = `set -euo pipefail
say() { echo "[intellij-ui:container] $*"; }
step() {
  local name=$1; shift
  local start=$(date +%s)
  if ! "$@" > "/tmp/$name.log" 2>&1; then
    tail -n 80 "/tmp/$name.log"
    say "$name failed after $(( $(date +%s) - start )) s"
    exit 1
  fi
  say "$name in $(( $(date +%s) - start )) s"
}
mkdir -p /work
tar -C /repo --null -T /files.txt -cf - | tar -C /work -xf -
cd /work
# The root \`prepare\` script configures Git hooks and fails outside a repository;
# Starter also finds its output folder from the repository root.
git init -q
step install corepack yarn install --immutable
step build-libs corepack yarn build:libs
step build-webviews corepack yarn npm-run-all -p build:bpmn-webview build:dmn-webview build:deployment-webview build:add-ons-webview
case "$(uname -m)" in aarch64|arm64) arch=arm64 ;; *) arch=x64 ;; esac
step build-bridge bun build --compile --target=bun-linux-$arch apps/modeler-bridge/src/server.ts --outfile apps/modeler-bridge/dist/modeler-bridge
# IntelliJ suspends JCEF, and with it the editor page, when the IDE runs as root.
chown -R node:node /work
[ "$(stat -c %U /home/node/.gradle)" = node ] || chown -R node:node /home/node/.gradle
set +e
runuser -u node -- env HOME=/home/node bash -c 'cd /work/apps/intellij-plugin && xvfb-run -a -s "-screen 0 1920x1200x24" ./gradlew --no-daemon uiTest'
code=$?
set -e
# Starter's logs and screenshots, without the IDE's system, config and plugin folders.
ide_tests=apps/intellij-plugin/out/ide-tests/tests
if [ -d "$ide_tests" ]; then
  tar -C "$ide_tests" --exclude='*/system' --exclude='*/config' --exclude='*/plugins' -cf - . | tar -C /results/ide -xf -
fi
if [ -d apps/intellij-plugin/build/reports/tests/uiTest ]; then cp -R apps/intellij-plugin/build/reports/tests/uiTest/. /results/report/; fi
if [ -n "$HOST_UID" ]; then chown -R "$HOST_UID:$HOST_GID" /results; fi
exit "$code"
`;

function isOnPath(command) {
    return spawnSync(command, ["--version"], { stdio: "ignore" }).status === 0;
}

function run(command, args) {
    return new Promise((done, fail) => {
        const child = spawn(command, args, { stdio: "inherit" });
        child.once("error", fail);
        child.once("close", (code) => done(code ?? 1));
    });
}

/** Tracked and untracked files minus ignored and deleted ones: the working tree as Git sees it. */
function workingTreeFiles() {
    const git = (...args) =>
        execFileSync("git", args, { cwd: repositoryRoot, encoding: "utf8", maxBuffer: 64 << 20 })
            .split("\0")
            .filter(Boolean);
    const deleted = new Set(git("ls-files", "-z", "--deleted"));
    return git("ls-files", "-z", "--cached", "--others", "--exclude-standard").filter(
        (file) => !deleted.has(file),
    );
}

const engine = process.env.CONTAINER_ENGINE || (isOnPath("podman") ? "podman" : "docker");
const recipeHash = createHash("sha256")
    .update(readFileSync(containerfile))
    .update(bunVersion)
    .digest("hex")
    .slice(0, 12);
const image = `localhost/bpmn-modeler-intellij-ui:${recipeHash}`;

if (spawnSync(engine, ["image", "inspect", image], { stdio: "ignore" }).status !== 0) {
    console.log(`[intellij-ui] building ${image} with ${engine}`);
    const code = await run(engine, [
        "build",
        "--tag",
        image,
        "--build-arg",
        `BUN_VERSION=${bunVersion}`,
        "--file",
        containerfile,
        here,
    ]);
    if (code !== 0) process.exit(code);
}

rmSync(hostResults, { recursive: true, force: true });
mkdirSync(join(hostResults, "ide"), { recursive: true });
mkdirSync(join(hostResults, "report"), { recursive: true });
const listDirectory = mkdtempSync(join(tmpdir(), "bpmn-modeler-intellij-ui-"));
const fileList = join(listDirectory, "files.txt");
writeFileSync(fileList, workingTreeFiles().join("\0"));

const started = Date.now();
const exitCode = await run(engine, [
    "run",
    "--rm",
    // Reaps the IDE's and JCEF's processes and passes Ctrl+C on.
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
    VOLUMES.gradle,
    "--volume",
    VOLUMES.yarn,
    "--env",
    `HOST_UID=${process.getuid?.() ?? ""}`,
    "--env",
    `HOST_GID=${process.getgid?.() ?? ""}`,
    image,
    "bash",
    "-c",
    CONTAINER_SCRIPT,
]);
rmSync(listDirectory, { recursive: true, force: true });
console.log(
    `[intellij-ui] exit code ${exitCode} after ${Math.round((Date.now() - started) / 1000)} s; results in ${hostResults}`,
);
process.exit(exitCode);
