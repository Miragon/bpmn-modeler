// Spike 2983 real chain: launches VS Code (Electron, under Xvfb) with our
// extension, designIQ's extension and the probe, and keeps it running behind a
// loopback HTTP endpoint that runs experiment modules (POST {module, args}).
//
// Recipe. REALCHAIN_DIR on the Mac is mounted as /rc and holds: this folder's
// files, vs-code-bpmn-modeler.vsix (vsce package from dist/apps/vscode-plugin),
// design-iq-5.18.1.vsix (`pnpm --filter design-iq package`), peer.bundle.mjs
// (peer/peer.mjs), content/ and the *.original.bpmn reset sources.
//   1. Mac: start-live-host.sh (port 8301).
//   2. docker run -d --name realchain-2983 --init --shm-size=1g \
//        -v $REALCHAIN_DIR:/rc -v bpmn-modeler-vscode-smoke-vscode:/root/.cache/bpmn-modeler-vscode-smoke \
//        localhost/bpmn-modeler-vscode-smoke:<hash> sleep infinity
//      docker exec realchain-2983 bash -c 'mkdir -p /opt/rcnode && cd /opt/rcnode && npm init -y &&
//        npm install playwright-core@1.65.1 yjs@13.6.33 @hocuspocus/provider@4.9.0 ws@8.23.1'
//      docker exec -d realchain-2983 node /rc/proxy.mjs   # localhost:8301 -> host.docker.internal:8301
//      docker exec realchain-2983 bash /rc/restart-session.sh
//   3. docker exec realchain-2983 bash -c 'cd /rc/exp && node /rc/call.mjs open.mjs' and then any
//      experiment, e.g. node /rc/call.mjs case1.mjs '{"offsets":[100,200],"rounds":3}'.
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync, appendFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { join } from "node:path";

const require = createRequire("/opt/rcnode/package.json");
const { _electron: electron } = require("playwright-core");

const RC = "/rc";
const ROOT = "/tmp/rc";
const VSCODE_VERSION = process.env.VSCODE_VERSION ?? "1.149.0";
const EXECUTABLE = `/root/.cache/bpmn-modeler-vscode-smoke/vscode-linux-arm64-${VSCODE_VERSION}/code`;
const LOG = join(RC, "out", "session.log");
const CONSOLE_LOG = join(RC, "out", "console.log");

const now = () => performance.timeOrigin + performance.now();
const log = (line) => {
    const text = `${new Date().toISOString()} ${line}`;
    console.log(text);
    appendFileSync(LOG, `${text}\n`);
};

mkdirSync(join(RC, "out"), { recursive: true });
rmSync(ROOT, { recursive: true, force: true });
mkdirSync(ROOT, { recursive: true });
for (const [vsix, into] of [
    [join(RC, "vs-code-bpmn-modeler.vsix"), join(ROOT, "bpmn")],
    [join(RC, "design-iq-5.18.1.vsix"), join(ROOT, "diq")],
]) {
    mkdirSync(into, { recursive: true });
    execFileSync("unzip", ["-q", vsix, "extension/*", "-d", into]);
}
cpSync(join(RC, "probe"), join(ROOT, "probe"), { recursive: true });
const userData = join(ROOT, "user-data");
mkdirSync(join(userData, "User"), { recursive: true });
mkdirSync(join(ROOT, "workspace"), { recursive: true });
mkdirSync(join(ROOT, "extensions"), { recursive: true });
writeFileSync(
    join(userData, "User", "settings.json"),
    JSON.stringify(
        {
            "designiq.serverUrl": "http://localhost:8301",
            "extensions.confirmedUriHandlerExtensionIds": ["miragon-gmbh.design-iq"],
            "workbench.colorTheme": "Default Light+",
            "keyboard.dispatch": "keyCode",
            "window.autoDetectColorScheme": false,
            "window.restoreWindows": "none",
            "window.menuStyle": "custom",
            "window.dialogStyle": "custom",
            "workbench.startupEditor": "none",
            "workbench.tips.enabled": false,
            "workbench.enableExperiments": false,
            "workbench.secondarySideBar.defaultVisibility": "hidden",
            "chat.disableAIFeatures": true,
            "telemetry.telemetryLevel": "off",
            "update.mode": "none",
            "extensions.autoCheckUpdates": false,
            "extensions.autoUpdate": false,
            "extensions.ignoreRecommendations": true,
            "security.workspace.trust.enabled": false,
            "git.enabled": false,
            "files.autoSave": "off",
        },
        null,
        2,
    ),
);

const env = Object.fromEntries(
    Object.entries(process.env).filter(
        ([key, value]) =>
            value !== undefined && !/^VSCODE_/i.test(key) && key !== "ELECTRON_RUN_AS_NODE",
    ),
);
log(`launching VS Code ${VSCODE_VERSION}`);
const app = await electron.launch({
    executablePath: EXECUTABLE,
    args: [
        "--no-sandbox",
        "--disable-gpu-sandbox",
        "--disable-updates",
        "--skip-welcome",
        "--skip-release-notes",
        "--disable-workspace-trust",
        "--disable-telemetry",
        "--disable-crash-reporter",
        "--no-cached-data",
        "--new-window",
        `--user-data-dir=${userData}`,
        `--extensions-dir=${join(ROOT, "extensions")}`,
        `--extensionDevelopmentPath=${join(ROOT, "bpmn", "extension")}`,
        `--extensionDevelopmentPath=${join(ROOT, "diq", "extension")}`,
        `--extensionDevelopmentPath=${join(ROOT, "probe")}`,
        // RC_LOG=trace: the renderer log names the implementation that ran a command (undo).
        ...(process.env.RC_LOG ? ["--log", process.env.RC_LOG] : []),
        join(ROOT, "workspace"),
    ],
    env,
    timeout: 60_000,
});
const page = await app.firstWindow({ timeout: 60_000 });
page.setDefaultTimeout(30_000);
await page.waitForSelector(".monaco-workbench");
await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0]?.setContentSize(1400, 900),
);
page.context().on("console", (message) => {
    appendFileSync(
        CONSOLE_LOG,
        `${new Date(now()).toISOString()} [${message.type()}] ${message.location().url.slice(0, 80)} ${message.text().slice(0, 2000)}\n`,
    );
});
log("workbench ready");

async function probe(operation, payload) {
    const endpointFile = join(ROOT, "probe", "endpoint.json");
    const deadline = Date.now() + 30_000;
    for (;;) {
        try {
            const { port, token } = JSON.parse(readFileSync(endpointFile, "utf8"));
            const response = await fetch(`http://127.0.0.1:${port}/`, {
                method: "POST",
                headers: { "authorization": `Bearer ${token}`, "content-type": "application/json" },
                body: JSON.stringify({ operation, payload }),
            });
            const answer = await response.json();
            if (!response.ok) throw new Error(answer.error);
            return answer.result;
        } catch (error) {
            if (
                Date.now() > deadline ||
                (error instanceof Error &&
                    !/ENOENT|ECONNREFUSED|JSON/.test(String(error.cause ?? error)))
            )
                throw error;
            await new Promise((done) => setTimeout(done, 200));
        }
    }
}

const ctx = {
    app,
    page,
    probe,
    log,
    now,
    state: {},
    rc: RC,
    logsDirectory: join(userData, "logs"),
};

let busy = false;
createServer((request, response) => {
    const chunks = [];
    request.on("data", (chunk) => chunks.push(chunk));
    request.on("end", async () => {
        const reply = (status, body) => {
            response.writeHead(status, { "content-type": "application/json" });
            response.end(JSON.stringify(body));
        };
        if (busy) return reply(409, { error: "busy" });
        busy = true;
        try {
            const { module, args } = JSON.parse(Buffer.concat(chunks).toString("utf8"));
            if (module === "quit") {
                reply(200, { result: "quitting" });
                await app.close().catch(() => undefined);
                process.exit(0);
            }
            const loaded = await import(`${module}?t=${Date.now()}`);
            const result = await loaded.default(ctx, args ?? {});
            reply(200, { result });
        } catch (error) {
            reply(500, { error: String(error?.stack ?? error) });
        } finally {
            busy = false;
        }
    });
}).listen(9400, "127.0.0.1", () => log("session endpoint on 127.0.0.1:9400"));
