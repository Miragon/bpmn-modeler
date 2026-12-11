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
