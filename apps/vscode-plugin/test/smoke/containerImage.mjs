// The VS Code smoke test's Linux image and caches, shared by every runner that
// starts VS Code in a container, so they all use one tag and one download.
import { execFileSync, spawn, spawnSync } from "node:child_process";
import console from "node:console";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const containerfile = join(here, "Containerfile");

export const repositoryRoot = resolve(here, "../../../..");

export const VOLUMES = {
    vscode: "bpmn-modeler-vscode-smoke-vscode:/root/.cache/bpmn-modeler-vscode-smoke",
    yarn: "bpmn-modeler-vscode-smoke-yarn:/root/.yarn/berry",
};

function isOnPath(command) {
    return spawnSync(command, ["--version"], { stdio: "ignore" }).status === 0;
}

export function run(command, args) {
    return new Promise((done, fail) => {
        const child = spawn(command, args, { stdio: "inherit" });
        child.once("error", fail);
        child.once("close", (code) => done(code ?? 1));
    });
}

export function containerEngine() {
    return process.env.CONTAINER_ENGINE || (isOnPath("podman") ? "podman" : "docker");
}

/** Why `engine` cannot run a container, or `null` when it can. */
export function containerEngineProblem(engine) {
    if (!isOnPath(engine)) {
        return `${engine} is not on the PATH: this needs Docker or podman (CONTAINER_ENGINE names another engine)`;
    }
    if (spawnSync(engine, ["info"], { stdio: "ignore" }).status !== 0) {
        return `${engine} does not answer (\`${engine} info\` failed): start its daemon or machine`;
    }
    return null;
}

/** The `run` flags every VS Code container needs. */
export const VSCODE_RUN_FLAGS = [
    // Reaps VS Code's many processes and passes Ctrl+C on.
    "--init",
    // Chromium's shared memory; the 64 MB default crashes renderers.
    "--shm-size=1g",
    // A read-only bind mount needs no SELinux relabel of the whole repository.
    "--security-opt",
    "label=disable",
];

/**
 * The container's script: copies the working tree from /repo, installs and
 * builds it, runs `command` under Xvfb, then `afterRun`, and hands /results
 * to the host's user. It exits with the command's code.
 */
export function containerScript(tag, command, afterRun = "") {
    return `set -euo pipefail
say() { echo "[${tag}:container] $*"; }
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
xvfb-run -a -s "-screen 0 1920x1200x24" ${command}
code=$?
set -e
${afterRun}if [ -n "$HOST_UID" ]; then chown -R "$HOST_UID:$HOST_GID" /results; fi
exit "$code"
`;
}

/** Tracked and untracked files minus ignored and deleted ones: the working tree as Git sees it. */
export function workingTreeFiles() {
    const git = (...args) =>
        execFileSync("git", args, { cwd: repositoryRoot, encoding: "utf8", maxBuffer: 64 << 20 })
            .split("\0")
            .filter(Boolean);
    const deleted = new Set(git("ls-files", "-z", "--deleted"));
    return git("ls-files", "-z", "--cached", "--others", "--exclude-standard").filter(
        (file) => !deleted.has(file),
    );
}

/** The image of the current Containerfile, built once per recipe; the tag holds no arch, so each host builds its own. */
export async function smokeImage(engine, label) {
    const recipeHash = createHash("sha256")
        .update(readFileSync(containerfile))
        .digest("hex")
        .slice(0, 12);
    const image = `localhost/bpmn-modeler-vscode-smoke:${recipeHash}`;
    if (spawnSync(engine, ["image", "inspect", image], { stdio: "ignore" }).status !== 0) {
        console.log(`[${label}] building ${image} with ${engine}`);
        const code = await run(engine, ["build", "--tag", image, "--file", containerfile, here]);
        if (code !== 0) throw new Error(`building ${image} failed with exit code ${code}`);
    }
    return image;
}
