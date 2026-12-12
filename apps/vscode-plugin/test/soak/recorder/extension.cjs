// The real-chain soak's recorder. VS Code loads it as a development extension
// beside ours and designIQ's. It records every change, will-save and save of
// the designiq: documents with epoch times in the extension host, and answers
// the soak's requests over a loopback port, as the smoke driver does.
const { randomBytes } = require("node:crypto");
const { utimesSync, writeFileSync } = require("node:fs");
const { createServer } = require("node:http");
const { join } = require("node:path");

const vscode = require("vscode");

const ENDPOINT_FILE = join(__dirname, "endpoint.json");
const SCHEME = "designiq";
const now = () => performance.timeOrigin + performance.now();
const events = [];

function record(context) {
    const watched = (document) => document.uri.scheme === SCHEME;
    context.subscriptions.push(
        vscode.workspace.onDidChangeTextDocument((event) => {
            if (!watched(event.document) || event.contentChanges.length === 0) return;
            events.push({
                t: now(),
                kind: "change",
                version: event.document.version,
                isDirty: event.document.isDirty,
                text: event.document.getText(),
            });
        }),
        vscode.workspace.onWillSaveTextDocument((event) => {
            if (watched(event.document)) events.push({ t: now(), kind: "willSave" });
        }),
        vscode.workspace.onDidSaveTextDocument((document) => {
            if (watched(document)) events.push({ t: now(), kind: "didSave" });
        }),
    );
}

function takeEvents({ clear }) {
    const copy = events.slice();
    if (clear) events.length = 0;
    return copy;
}

function documents() {
    return vscode.workspace.textDocuments
        .filter((document) => document.uri.scheme === SCHEME)
        .map((document) => ({
            uri: document.uri.toString(),
            version: document.version,
            isDirty: document.isDirty,
            text: document.getText(),
        }));
}

function designIqTabs() {
    return vscode.window.tabGroups.all
        .flatMap((group) => group.tabs)
        .filter((tab) => {
            const uri = tab.input && tab.input.uri;
            return uri instanceof vscode.Uri && uri.scheme === SCHEME;
        })
        .map((tab) => ({ label: tab.label, isDirty: tab.isDirty }));
}

function wholeTextEdit(document, text) {
    const edit = new vscode.WorkspaceEdit();
    edit.replace(
        document.uri,
        new vscode.Range(document.positionAt(0), document.positionAt(document.getText().length)),
        text,
    );
    return edit;
}

/**
 * Causes on purpose, on a scratch file, each event a detector of the soak
 * must see: a refused edit, a toast and a save that fails with "File Modified
 * Since". A detector that misses one is blind, and its zeros mean nothing.
 */
async function selfCheck({ directory, notice }) {
    const path = join(String(directory), "soak-detector-check.txt");
    writeFileSync(path, "detector check\n");
    const uri = vscode.Uri.file(path);
    const document = await vscode.workspace.openTextDocument(uri);
    await vscode.window.showTextDocument(document, { preview: false });
    // Both are stamped with the same version, so VS Code refuses the second.
    const [first, second] = await Promise.all([
        vscode.workspace.applyEdit(wholeTextEdit(document, "first\n")),
        vscode.workspace.applyEdit(wholeTextEdit(document, "second\n")),
    ]);
    void vscode.window.showInformationMessage(String(notice));
    await vscode.workspace.applyEdit(wholeTextEdit(document, "unsaved\n"));
    writeFileSync(path, "changed on disk\n");
    const later = new Date(Date.now() + 60_000);
    utimesSync(path, later, later);
    const saved = await document.save();
    return { applied: [first, second], saved };
}

function run(operation, payload) {
    switch (operation) {
        case "events":
            return takeEvents(payload);
        case "documents":
            return documents();
        case "designIqTabs":
            return designIqTabs();
        case "selfCheck":
            return selfCheck(payload);
        // The extension host's wall clock, which stamps our extension's log lines.
        case "clock":
            return Date.now();
        default:
            throw new Error(`the soak recorder knows no operation ${JSON.stringify(operation)}`);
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

function activate(context) {
    record(context);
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
        bodyOf(request)
            .then((body) => {
                const { operation, payload } = JSON.parse(body);
                return run(operation, payload ?? {});
            })
            .then(
                (result) => reply(200, { result: result ?? null }),
                (error) => reply(500, { error: String(error?.stack ?? error) }),
            );
    });
    server.listen(0, "127.0.0.1", () => {
        writeFileSync(ENDPOINT_FILE, JSON.stringify({ port: server.address().port, token }));
    });
    context.subscriptions.push({ dispose: () => server.close() });
}

module.exports = { activate };
