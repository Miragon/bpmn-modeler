import {
    copyFileSync,
    existsSync,
    mkdtempSync,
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

// Opens the kernel client smoke-consumer bundled, in Chromium from this repository, and reads what
// the diagram, kernel.css and its dark palette left on the page.
async function renderKernelClient(clientDirectory) {
    const { chromium } = await import("playwright");
    const script = readFileSync(resolve(clientDirectory, "index.js"), "utf8");
    const sheet = readFileSync(resolve(clientDirectory, "index.css"), "utf8");
    const browser = await chromium.launch();
    try {
        const page = await browser.newPage();
        const pageErrors = [];
        page.on("pageerror", (error) => pageErrors.push(error.message));
        await page.setContent(
            '<!doctype html><html><head><meta charset="utf-8"></head><body>' +
                '<div id="canvas" style="position: relative; width: 800px; height: 600px"></div>' +
                "</body></html>",
        );
        await page.addStyleTag({ content: sheet });
        await page.addScriptTag({ content: script });
        const rendered = await page.evaluate(async () => {
            const { CSSFontFaceRule, document, getComputedStyle, kernelClient } = globalThis;
            const base = await kernelClient;
            const canvas = document.querySelector("#canvas");
            const fitButton = canvas.querySelector(".fit-viewport-button");
            const fontFaces = [...document.styleSheets].flatMap((sheet) =>
                [...sheet.cssRules].filter((rule) => rule instanceof CSSFontFaceRule),
            );
            return {
                base,
                taskShapes: canvas.querySelectorAll('[data-element-id="Task_1"] .djs-visual rect')
                    .length,
                fitButtonPosition: fitButton && getComputedStyle(fitButton).position,
                darkPalette: getComputedStyle(canvas).getPropertyValue("--dt-surface-a10").trim(),
                bpmnFont: fontFaces.some((rule) => rule.style.fontFamily.includes("bpmn")),
            };
        });
        const failures = [
            ...pageErrors.map((message) => `page error: ${message}`),
            rendered.base === "viewer" ? undefined : `built a ${rendered.base} surface`,
            rendered.taskShapes === 1 ? undefined : "drew no shape for Task_1",
            rendered.fitButtonPosition === "absolute"
                ? undefined
                : `the fit button is ${rendered.fitButtonPosition ?? "missing"}, not kernel.css's absolute`,
            rendered.darkPalette ? undefined : "the dark theme finds no --dt-* palette",
            rendered.bpmnFont ? undefined : "kernel.css declares no bpmn font",
        ].filter(Boolean);
        if (failures.length > 0) {
            throw new Error(`the kernel client did not render:\n  ${failures.join("\n  ")}`);
        }
        console.log(
            "smoke-packed-consumer: the kernel client rendered a dark viewer with kernel.css.",
        );
    } finally {
        await browser.close();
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
        await renderKernelClient(resolve(project, "kernel-client"));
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
