import { copyFileSync, existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const scriptDirectory = dirname(fileURLToPath(import.meta.url));
const tarballArgument = process.argv[2];

function fail(message) {
    console.error(`smoke-packed-consumer: ${message}`);
    process.exit(1);
}

if (!tarballArgument) {
    fail("usage: node scripts/smoke-packed-consumer.mjs <packed-tarball-path>");
}

const tarball = resolve(tarballArgument);
if (!existsSync(tarball)) fail(`tarball does not exist: ${tarball}`);

function run(command, args, cwd) {
    const result = spawnSync(command, args, { cwd, stdio: "inherit" });
    if (result.error) throw result.error;
    if (result.status !== 0) {
        throw new Error(`${command} ${args.join(" ")} exited with status ${result.status}`);
    }
}

function testPackedInstall() {
    const project = mkdtempSync(resolve(tmpdir(), "dmn-modeler-packed-smoke-"));
    try {
        writeFileSync(
            resolve(project, "package.json"),
            `${JSON.stringify({ name: "dmn-modeler-smoke", private: true, type: "module" }, null, 2)}\n`,
        );
        copyFileSync(
            resolve(scriptDirectory, "smoke-consumer.mjs"),
            resolve(project, "smoke-consumer.mjs"),
        );

        console.log(`smoke-packed-consumer: installing consumer in ${project}`);
        // jsdom for the headless DOM; esbuild because the dmn-js stack has no exports maps and
        // resolves only through a bundler.
        run(
            "npm",
            ["install", tarball, "esbuild@0.28.2", "jsdom@31.0.1", "--no-audit", "--no-fund"],
            project,
        );
        run(process.execPath, ["smoke-consumer.mjs"], project);
    } finally {
        rmSync(project, { recursive: true, force: true });
    }
}

try {
    testPackedInstall();
} catch (error) {
    fail(error.message);
}

console.log("smoke-packed-consumer: packed install passed.");
