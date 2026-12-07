// Spike 2983 real-chain probe: the smoke driver's loopback server plus a
// recorder of every change, will-save and save of the designiq:// documents,
// with epoch timestamps (performance.timeOrigin + performance.now()).
const { createHash, randomBytes } = require("node:crypto");
const { writeFileSync } = require("node:fs");
const { createServer } = require("node:http");
const { join } = require("node:path");

const vscode = require("vscode");

const ENDPOINT_FILE = join(__dirname, "endpoint.json");
const now = () => performance.timeOrigin + performance.now();
const hash = (text) => createHash("sha1").update(text).digest("hex").slice(0, 10);

const WATCHED_SCHEMES = new Set(["designiq"]);
// The third run's second co-editor case opens a local file in our editor and in a text editor.
const WATCHED_FILE_FOLDER = "/tmp/rc/workspace/";
const events = [];
const texts = new Map();

function remember(text) {
    const key = hash(text);
    if (!texts.has(key)) texts.set(key, text);
    return key;
}

function revived(argument) {
    if (argument !== null && typeof argument === "object") {
        if ("$fileUri" in argument) return vscode.Uri.file(String(argument.$fileUri));
        if ("$uri" in argument) return vscode.Uri.parse(String(argument.$uri));
    }
    return argument;
}

function watched(document) {
    return (
        WATCHED_SCHEMES.has(document.uri.scheme) ||
        (document.uri.scheme === "file" && document.uri.path.startsWith(WATCHED_FILE_FOLDER))
    );
}

function record(context) {
    context.subscriptions.push(
        vscode.workspace.onDidChangeTextDocument((event) => {
            if (!watched(event.document)) return;
            const text = event.document.getText();
            events.push({
                t: now(),
                kind: event.contentChanges.length === 0 ? "meta" : "change",
                path: event.document.uri.path,
                version: event.document.version,
                isDirty: event.document.isDirty,
                reason: event.reason ?? null,
                changes: event.contentChanges.map((change) => ({
                    offset: change.rangeOffset,
                    rangeLength: change.rangeLength,
                    textLength: change.text.length,
                    text: change.text.length <= 400 ? change.text : `${change.text.slice(0, 400)}…`,
                })),
                hash: remember(text),
                length: text.length,
            });
        }),
        vscode.workspace.onWillSaveTextDocument((event) => {
            if (!watched(event.document)) return;
            events.push({
                t: now(),
                kind: "willSave",
                path: event.document.uri.path,
                version: event.document.version,
                reason: event.reason,
                hash: remember(event.document.getText()),
            });
        }),
        vscode.workspace.onDidSaveTextDocument((document) => {
            if (!watched(document)) return;
            events.push({
                t: now(),
                kind: "didSave",
                path: document.uri.path,
                version: document.version,
                hash: remember(document.getText()),
            });
        }),
        vscode.workspace.onDidOpenTextDocument((document) => {
            if (!watched(document)) return;
            events.push({
                t: now(),
                kind: "open",
                path: document.uri.path,
                version: document.version,
                hash: remember(document.getText()),
            });
        }),
        vscode.workspace.onDidCloseTextDocument((document) => {
            if (!watched(document)) return;
            events.push({ t: now(), kind: "close", path: document.uri.path });
        }),
    );
}

const allTabs = () => vscode.window.tabGroups.all.flatMap((group) => group.tabs);

function messageRecord(direction, message) {
    const content = typeof message?.content === "string" ? message.content : undefined;
    return {
        t: now(),
        kind: "message",
        dir: direction,
        type: message?.type,
        rev: message?.documentRevision,
        token: message?.token,
        status: message?.status,
        destructive: message?.destructive,
        text: typeof message?.message === "string" ? message.message.slice(0, 400) : undefined,
        hash: content === undefined ? undefined : remember(content),
        length: content?.length,
    };
}

const DOCUMENT_MESSAGES =
    /^(SyncDocumentCommand|FlushDocumentQuery|ReleaseDocumentFlushQuery|DocumentFlushedCommand|BpmnFileQuery|Log\w+Command|ShowInfoCommand|NewModelEngineDismissedQuery|GetBpmnFileCommand)$/;
let hooked = false;

/**
 * Every extension's webviews share one ExtHostWebview class: a throwaway panel
 * hands over its prototype, whose message event and postMessage are wrapped so
 * the document messages of every webview created afterwards are recorded.
 */
function hookWebviews() {
    if (hooked) return "already";
    const panel = vscode.window.createWebviewPanel(
        "realchainProbe",
        "probe",
        { viewColumn: vscode.ViewColumn.Active, preserveFocus: true },
        {},
    );
    let prototype = Object.getPrototypeOf(panel.webview);
    while (prototype && !Object.getOwnPropertyNames(prototype).includes("postMessage")) {
        prototype = Object.getPrototypeOf(prototype);
    }
    const shape = {
        own: Object.getOwnPropertyNames(panel.webview),
        proto: Object.getOwnPropertyNames(Object.getPrototypeOf(panel.webview)),
    };
    panel.dispose();
    const post = prototype?.postMessage;
    if (typeof post !== "function")
        throw new Error(`ExtHostWebview has another shape ${JSON.stringify(shape)}`);
    // The webview's message event is an Emitter (the class the API exports as
    // EventEmitter) whose fire runs on a received message.
    const emitterPrototype = vscode.EventEmitter.prototype;
    const fire = emitterPrototype.fire;
    emitterPrototype.fire = function patchedFire(value) {
        if (value && typeof value === "object" && DOCUMENT_MESSAGES.test(String(value.type))) {
            events.push(messageRecord("webview->host", value));
        }
        return fire.call(this, value);
    };
    prototype.postMessage = function postMessage(message) {
        if (DOCUMENT_MESSAGES.test(String(message?.type))) {
            events.push(messageRecord("host->webview", message));
        }
        return post.call(this, message);
    };
    hooked = true;
    return { hooked: true, shape };
}

const operations = {
    hookWebviews,
    async executeCommand({ command, args }) {
        return vscode.commands.executeCommand(String(command), ...(args ?? []).map(revived));
    },
    async updateSetting({ key, value }) {
        await vscode.workspace
            .getConfiguration()
            .update(String(key), value, vscode.ConfigurationTarget.Global);
    },
    documents({ scheme }) {
        return vscode.workspace.textDocuments
            .filter((document) => document.uri.scheme === String(scheme))
            .map((document) => ({
                uri: document.uri.toString(),
                version: document.version,
                isDirty: document.isDirty,
                text: document.getText(),
            }));
    },
    /** The provider's stat (designIQ's LiveFileSystem.stat) next to the open document's UTF-16 length and UTF-8 bytes. */
    async fsStat({ uri }) {
        const target = vscode.Uri.parse(String(uri));
        const stat = await vscode.workspace.fs.stat(target);
        const document = vscode.workspace.textDocuments.find(
            (candidate) => candidate.uri.toString() === target.toString(),
        );
        const text = document?.getText();
        return {
            mtime: stat.mtime,
            size: stat.size,
            documentLength: text?.length ?? null,
            documentBytes: text === undefined ? null : Buffer.byteLength(text, "utf8"),
            documentVersion: document?.version ?? null,
            documentDirty: document?.isDirty ?? null,
        };
    },
    /** Shows the document in a text editor beside the active group and focuses it. */
    async openTextBeside({ uri }) {
        const document = await vscode.workspace.openTextDocument(vscode.Uri.parse(String(uri)));
        const editor = await vscode.window.showTextDocument(document, {
            viewColumn: vscode.ViewColumn.Beside,
            preserveFocus: false,
            preview: false,
        });
        return { column: editor.viewColumn, version: document.version };
    },
    /** Selects the `occurrence`-th match of `find` in the visible text editor of `uri`. */
    selectText({ uri, find, occurrence = 0 }) {
        const editor = vscode.window.visibleTextEditors.find(
            (candidate) =>
                candidate.document.uri.toString() === vscode.Uri.parse(String(uri)).toString(),
        );
        if (!editor) throw new Error(`no visible text editor for ${uri}`);
        const text = editor.document.getText();
        let offset = -1;
        for (let index = 0; index <= occurrence; index++) {
            offset = text.indexOf(String(find), offset + 1);
            if (offset < 0) throw new Error(`no match ${index} of ${find}`);
        }
        const start = editor.document.positionAt(offset);
        const end = editor.document.positionAt(offset + String(find).length);
        editor.selection = new vscode.Selection(start, end);
        editor.revealRange(new vscode.Range(start, end));
        return { offset, line: start.line };
    },
    events({ clear }) {
        const copy = events.slice();
        if (clear) events.length = 0;
        return copy;
    },
    text({ key }) {
        return texts.get(String(key)) ?? null;
    },
    windowState() {
        return {
            activeTab: vscode.window.tabGroups.activeTabGroup.activeTab?.label ?? null,
            tabs: vscode.window.tabGroups.all.map((group) =>
                group.tabs.map((tab) => ({
                    label: tab.label,
                    isDirty: tab.isDirty,
                    viewType:
                        tab.input instanceof vscode.TabInputCustom ? tab.input.viewType : null,
                })),
            ),
        };
    },
    extensions() {
        return vscode.extensions.all
            .filter((extension) => !extension.id.startsWith("vscode."))
            .map((extension) => ({ id: extension.id, active: extension.isActive }));
    },
    async closeAll() {
        for (let closed = 0; closed < 20 && allTabs().length > 0; closed++) {
            await vscode.commands.executeCommand("workbench.action.revertAndCloseActiveEditor");
        }
    },
};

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
                const run = operations[operation];
                if (!run) throw new Error(`unknown operation ${operation}`);
                return run(payload ?? {});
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
