// The smoke test's companion extension. It answers the test's requests with
// VS Code API calls, so test plumbing needs neither the keyboard nor the
// focus. VS Code loads it as a second development extension. It runs the
// operations below and nothing else: no code it is sent.
const { randomBytes } = require("node:crypto");
const { writeFileSync } = require("node:fs");
const { createServer } = require("node:http");
const { join } = require("node:path");

const vscode = require("vscode");

// Beside this file: the session copies the driver into its own folder, where it reads the endpoint.
const ENDPOINT_FILE = join(__dirname, "endpoint.json");

/**
 * JSON has no URI, so a URI travels as `{ $fileUri: path }` or, of any scheme, as `{ $uri: text }`,
 * also inside an array, such as the resources of `vscode.changes`.
 */
function revived(argument) {
    if (Array.isArray(argument)) return argument.map(revived);
    if (argument === null || typeof argument !== "object") return argument;
    if ("$fileUri" in argument) return vscode.Uri.file(String(argument.$fileUri));
    if ("$uri" in argument) return vscode.Uri.parse(String(argument.$uri));
    return argument;
}

const allTabs = () => vscode.window.tabGroups.all.flatMap((group) => group.tabs);

async function executeCommand({ command, args }) {
    await vscode.commands.executeCommand(String(command), ...args.map(revived));
}

async function updateSetting({ key, value }) {
    await vscode.workspace
        .getConfiguration()
        .update(String(key), value, vscode.ConfigurationTarget.Global);
}

async function closeTabs({ labels }) {
    await vscode.window.tabGroups.close(allTabs().filter((tab) => labels.includes(tab.label)));
}

/** Closing an unsaved tab through the API would ask; this drops the changes. */
async function revertAndCloseAllEditors() {
    for (let closed = 0; closed < 50 && allTabs().length > 0; closed++) {
        await vscode.commands.executeCommand("workbench.action.revertAndCloseActiveEditor");
    }
}

/** The open text documents of a scheme, such as the merge editor's result, with their text as edited. */
function documentTexts({ scheme }) {
    return vscode.workspace.textDocuments
        .filter((document) => document.uri.scheme === String(scheme))
        .map((document) => ({
            path: document.uri.path,
            text: document.getText(),
            isDirty: document.isDirty,
        }));
}

/** Replaces text in the open documents of a scheme, as a user's typing would; it saves nothing. False when no document holds the text. */
async function replaceInDocuments({ scheme, search, replacement }) {
    const edit = new vscode.WorkspaceEdit();
    let replaced = 0;
    for (const document of vscode.workspace.textDocuments) {
        if (document.uri.scheme !== String(scheme)) continue;
        const text = document.getText();
        const at = text.indexOf(String(search));
        if (at < 0) continue;
        replaced += 1;
        edit.replace(
            document.uri,
            new vscode.Range(
                document.positionAt(at),
                document.positionAt(at + String(search).length),
            ),
            String(replacement),
        );
    }
    // An empty edit applies as a success, which would hide a search text gone stale.
    return replaced > 0 && (await vscode.workspace.applyEdit(edit));
}

/** Replaces the whole text of an open file's document, as a text editor beside it would; it saves nothing. False when the file is not open. */
async function setDocumentText({ path, text }) {
    const fsPath = vscode.Uri.file(String(path)).fsPath;
    const document = vscode.workspace.textDocuments.find(
        (candidate) => candidate.uri.scheme === "file" && candidate.uri.fsPath === fsPath,
    );
    if (!document) return false;
    const edit = new vscode.WorkspaceEdit();
    edit.replace(
        document.uri,
        new vscode.Range(document.positionAt(0), document.positionAt(document.getText().length)),
        String(text),
    );
    return vscode.workspace.applyEdit(edit);
}

/** Every change of each file's document since the driver started or the test last took them. */
const documentChanges = new Map();

function recordDocumentChange(event) {
    if (event.document.uri.scheme !== "file" || event.contentChanges.length === 0) return;
    const reason =
        event.reason === vscode.TextDocumentChangeReason.Undo
            ? "undo"
            : event.reason === vscode.TextDocumentChangeReason.Redo
              ? "redo"
              : "edit";
    const changes = documentChanges.get(event.document.uri.fsPath) ?? [];
    changes.push({ reason });
    documentChanges.set(event.document.uri.fsPath, changes);
}

function takeDocumentChanges({ path }) {
    const fsPath = vscode.Uri.file(String(path)).fsPath;
    const changes = documentChanges.get(fsPath) ?? [];
    documentChanges.delete(fsPath);
    return changes;
}

function windowState() {
    return {
        windowFocused: vscode.window.state.focused,
        activeTab: vscode.window.tabGroups.activeTabGroup.activeTab?.label ?? null,
        tabs: vscode.window.tabGroups.all.map((group) =>
            group.tabs.map((tab) => ({ label: tab.label, isDirty: tab.isDirty })),
        ),
    };
}

/** The files Git lists as unmerged in the repositories it has opened; none while it is disabled or still starting. */
function unmergedFiles() {
    const git = vscode.extensions.getExtension("vscode.git")?.exports;
    if (!git?.enabled) return [];
    return git
        .getAPI(1)
        .repositories.flatMap((repository) =>
            repository.state.mergeChanges.map((change) => change.uri.fsPath),
        );
}

// SPIKE #3144: a peer that changes an open file every intervalMs through a WorkspaceEdit.
let spikePeer;

function startPeer({ path, intervalMs }) {
    stopPeer();
    const fsPath = vscode.Uri.file(String(path)).fsPath;
    const state = { n: 0, edits: [], skipped: 0, failed: 0, busy: false, timer: undefined };
    const tick = async () => {
        if (state.busy) {
            state.skipped += 1;
            return;
        }
        const document = vscode.workspace.textDocuments.find(
            (candidate) => candidate.uri.scheme === "file" && candidate.uri.fsPath === fsPath,
        );
        if (!document) {
            state.failed += 1;
            return;
        }
        const text = document.getText();
        const match = /"PEER-(\d+)"/.exec(text);
        if (!match) {
            state.failed += 1;
            return;
        }
        const next = Number(match[1]) + 1;
        const at = match.index + 1;
        const edit = new vscode.WorkspaceEdit();
        edit.replace(
            document.uri,
            new vscode.Range(document.positionAt(at), document.positionAt(at + match[0].length - 2)),
            `PEER-${next}`,
        );
        state.busy = true;
        const start = Date.now();
        try {
            const applied = await vscode.workspace.applyEdit(edit);
            if (applied) state.edits.push({ token: next, at: start, applyMs: Date.now() - start });
            else state.failed += 1;
        } catch {
            state.failed += 1;
        } finally {
            state.busy = false;
        }
    };
    state.timer = setInterval(() => void tick(), Number(intervalMs));
    spikePeer = state;
    return true;
}

function stopPeer() {
    const state = spikePeer;
    if (!state) return undefined;
    clearInterval(state.timer);
    spikePeer = undefined;
    return { edits: state.edits, skipped: state.skipped, failed: state.failed };
}

function spikeHost() {
    return {
        renders: globalThis.__spike3144Renders ?? {},
        env: process.env.SPIKE_HIDDEN_PAGE ?? null,
        pid: process.pid,
        version: vscode.version,
        panels: vscode.window.tabGroups.all.map((group) => ({
            viewColumn: group.viewColumn,
            active: group.activeTab?.label ?? null,
            tabs: group.tabs.map((tab) => tab.label),
        })),
    };
}

function run(operation, payload) {
    switch (operation) {
        case "startPeer":
            return startPeer(payload);
        case "stopPeer":
            return stopPeer();
        case "spikeHost":
            return spikeHost();
        case "executeCommand":
            return executeCommand(payload);
        case "updateSetting":
            return updateSetting(payload);
        case "closeTabs":
            return closeTabs(payload);
        case "revertAndCloseAllEditors":
            return revertAndCloseAllEditors();
        case "windowState":
            return windowState();
        case "unmergedFiles":
            return unmergedFiles();
        case "documentTexts":
            return documentTexts(payload);
        case "replaceInDocuments":
            return replaceInDocuments(payload);
        case "setDocumentText":
            return setDocumentText(payload);
        case "takeDocumentChanges":
            return takeDocumentChanges(payload);
        default:
            throw new Error(`the smoke driver knows no operation ${JSON.stringify(operation)}`);
    }
}

function bodyOf(request) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        request.on("data", (chunk) => chunks.push(chunk));
        request.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
        request.on("error", reject);
    });
}

async function answer(request) {
    const { operation, payload } = JSON.parse(await bodyOf(request));
    return run(operation, payload);
}

function activate(context) {
    context.subscriptions.push(vscode.workspace.onDidChangeTextDocument(recordDocumentChange));
    // Any local process can reach a loopback port; only the test knows the token.
    const token = randomBytes(16).toString("hex");
    const server = createServer((request, response) => {
        const reply = (status, body) => {
            response.writeHead(status, { "content-type": "application/json" });
            response.end(JSON.stringify(body));
        };
        if (request.headers.authorization !== `Bearer ${token}`) {
            reply(401, { error: "unauthorized" });
            return;
        }
        answer(request).then(
            (result) => reply(200, { result }),
            (error) => reply(500, { error: String(error?.stack ?? error) }),
        );
    });
    server.listen(0, "127.0.0.1", () => {
        writeFileSync(ENDPOINT_FILE, JSON.stringify({ port: server.address().port, token }));
    });
    context.subscriptions.push({ dispose: () => server.close() });
}

module.exports = { activate };
