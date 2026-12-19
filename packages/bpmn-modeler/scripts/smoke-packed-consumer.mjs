import {
    copyFileSync,
    existsSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from "node:fs";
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

// Opens each kernel client smoke-consumer bundled, in Chromium from this repository, and compares
// what it read off the page with the expected.json smoke-consumer wrote beside it.
async function renderKernelClients(clientsDirectory) {
    const { chromium } = await import("playwright");
    const browser = await chromium.launch();
    try {
        for (const name of readdirSync(clientsDirectory)) {
            await renderKernelClient(browser, name, resolve(clientsDirectory, name));
        }
    } finally {
        await browser.close();
    }
}

async function renderKernelClient(browser, name, clientDirectory) {
    const read = (file) => readFileSync(resolve(clientDirectory, file), "utf8");
    const expected = JSON.parse(read("expected.json"));
    const page = await browser.newPage();
    try {
        const pageErrors = [];
        page.on("pageerror", (error) => pageErrors.push(error.message));
        await page.setContent(
            '<!doctype html><html><head><meta charset="utf-8"></head><body>' +
                '<div id="canvas" style="position: relative; width: 800px; height: 600px"></div>' +
                '<div id="panel" style="width: 300px; height: 600px"></div>' +
                "</body></html>",
        );
        // A client that imports no sheet bundles no index.css.
        if (existsSync(resolve(clientDirectory, "index.css"))) {
            await page.addStyleTag({ content: read("index.css") });
        }
        await page.addScriptTag({ content: read("index.js") });
        const rendered = await page.evaluate(() => globalThis.kernelClient);
        const failures = [
            ...pageErrors.map((message) => `page error: ${message}`),
            ...Object.entries(expected)
                .filter(([key, value]) => rendered[key] !== value)
                .map(
                    ([key, value]) =>
                        `${key} is ${JSON.stringify(rendered[key])}, not ${JSON.stringify(value)}`,
                ),
        ];
        if (failures.length > 0) {
            throw new Error(`the ${name} client did not render:\n  ${failures.join("\n  ")}`);
        }
        console.log(
            `smoke-packed-consumer: the ${name} client rendered ${Object.keys(expected).join(", ")}.`,
        );
    } finally {
        await page.close();
    }
}

async function testInstallStrategy(installStrategy) {
    const project = mkdtempSync(joinTemporaryPrefix(installStrategy));
    try {
        writeFileSync(
            resolve(project, "package.json"),
            `${JSON.stringify({ name: `bpmn-modeler-smoke-${installStrategy}`, private: true, type: "module" }, null, 2)}\n`,
        );
        copyFileSync(
            resolve(scriptDirectory, "smoke-consumer.mjs"),
            resolve(project, "smoke-consumer.mjs"),
        );
        copyFileSync(
            resolve(scriptDirectory, "check-consumer-types.mjs"),
            resolve(project, "check-consumer-types.mjs"),
        );

        console.log(`smoke-packed-consumer: installing ${installStrategy} consumer in ${project}`);
        run(
            "npm",
            [
                "install",
                tarball,
                "esbuild@0.28.2",
                "typescript@6.0.3",
                `--install-strategy=${installStrategy}`,
                "--no-audit",
                "--no-fund",
            ],
            project,
        );
        run(process.execPath, ["smoke-consumer.mjs", installStrategy], project);
        await renderKernelClients(resolve(project, "kernel-clients"));
    } catch (error) {
        throw new Error(`${installStrategy} consumer failed: ${error.message}`, { cause: error });
    } finally {
        rmSync(project, { recursive: true, force: true });
    }
}

try {
    for (const installStrategy of ["hoisted", "nested"]) {
        await testInstallStrategy(installStrategy);
    }
} catch (error) {
    fail(error.message);
}

console.log("smoke-packed-consumer: hoisted and nested packed installs passed.");

function joinTemporaryPrefix(installStrategy) {
    return resolve(tmpdir(), `bpmn-modeler-packed-smoke-${installStrategy}-`);
}
