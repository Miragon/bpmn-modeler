import { existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { runCommand } from "./processes";

const PEER_SOURCE = fileURLToPath(new URL("../../peer/peer.mjs", import.meta.url));

export interface DesignIqBuildResult {
    readonly vsix: string;
    readonly peerBundle: string;
    readonly extensionVersion: string;
}

/**
 * designIQ's own build, with its Node first on PATH: the filtered install,
 * the extension's VSIX and the peer bundled with that state's esbuild.
 */
export async function buildDesignIq(
    directory: string,
    node: string,
    into: string,
    log: (line: string) => void,
): Promise<DesignIqBuildResult> {
    await mkdir(into, { recursive: true });
    const nodeBin = dirname(node);
    const corepack = existsSync(join(nodeBin, "corepack")) ? join(nodeBin, "corepack") : "corepack";
    const env = {
        ...process.env,
        PATH: `${nodeBin}:${process.env.PATH ?? ""}`,
        COREPACK_ENABLE_DOWNLOAD_PROMPT: "0",
    };
    const step = async (name: string, command: string, args: string[], extraEnv = {}) => {
        const started = Date.now();
        try {
            await runCommand(command, args, { cwd: directory, env: { ...env, ...extraEnv } });
        } catch (error) {
            throw new Error(`designIQ ${name} failed in ${directory}: ${String(error)}`, {
                cause: error,
            });
        }
        log(`designIQ ${name} in ${Math.round((Date.now() - started) / 1000)} s`);
    };
    await step("install", corepack, [
        "pnpm",
        "install",
        "--frozen-lockfile",
        "--filter",
        "@designiq/live-host...",
        "--filter",
        "design-iq...",
    ]);
    const vsix = join(into, "design-iq.vsix");
    await step("package", corepack, ["pnpm", "--filter", "design-iq", "package", "--out", vsix]);
    const peerBundle = join(into, "peer.bundle.mjs");
    const vscodeApp = join(directory, "apps", "vscode");
    await step(
        "peer bundle",
        join(vscodeApp, "node_modules", ".bin", "esbuild"),
        [
            PEER_SOURCE,
            "--bundle",
            "--platform=node",
            "--format=esm",
            "--target=node22",
            `--outfile=${peerBundle}`,
            "--log-level=warning",
            "--banner:js=import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);",
        ],
        { NODE_PATH: join(vscodeApp, "node_modules") },
    );
    const { version } = JSON.parse(await readFile(join(vscodeApp, "package.json"), "utf8")) as {
        version: string;
    };
    return { vsix, peerBundle, extensionVersion: version };
}
