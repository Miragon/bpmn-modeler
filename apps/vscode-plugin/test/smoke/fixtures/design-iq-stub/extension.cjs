// Stands in for the designIQ extension: one room with one document, and the API
// of design-iq-api.d.ts over it. The test sets the room's peers by a command and
// reads what our editor shared from `room.json`.
const { mkdirSync, readFileSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");

const vscode = require("vscode");

const ROOM_FILE = join(process.env.DESIGNIQ_STATE_DIR, "room.json");

function activate(context) {
    let text = readFileSync(join(__dirname, "..", "smoke.bpmn"));
    const changed = new vscode.EventEmitter();
    const files = {
        onDidChangeFile: changed.event,
        watch: () => ({ dispose: () => undefined }),
        stat: () => ({ type: vscode.FileType.File, ctime: 0, mtime: 0, size: text.length }),
        readFile: () => text,
        writeFile: (_uri, content) => void (text = Buffer.from(content)),
        readDirectory: () => [],
        createDirectory: () => undefined,
        delete: () => undefined,
        rename: () => undefined,
    };

    let peers = [];
    const withoutCursors = () =>
        peers.map(({ canvas, ...peer }) => ({
            ...peer,
            ...(canvas && { canvas: { ...canvas, cursor: null } }),
        }));
    const listeners = new Set();
    const canvases = new Map();
    const asked = [];
    const record = () => {
        mkdirSync(join(ROOM_FILE, ".."), { recursive: true });
        const shared = [...canvases.values()].filter((canvas) => canvas !== null);
        writeFileSync(ROOM_FILE, JSON.stringify({ asked, shared }));
    };
    const presence = (uri) => {
        asked.push(String(uri));
        const handle = {};
        canvases.set(handle, null);
        record();
        const subscriptions = new Set();
        return {
            publish: (canvas) => {
                canvases.set(handle, canvas);
                record();
            },
            onPeers: (listener, options) => {
                const deliver = () =>
                    listener(options?.cursors ? structuredClone(peers) : withoutCursors());
                listeners.add(deliver);
                subscriptions.add(deliver);
                deliver();
                return { dispose: () => listeners.delete(deliver) };
            },
            dispose: () => {
                canvases.delete(handle);
                subscriptions.forEach((listener) => listeners.delete(listener));
                record();
            },
        };
    };
    record();
    context.subscriptions.push(
        vscode.workspace.registerFileSystemProvider("designiq", files),
        vscode.commands.registerCommand("designIqStub.setPeers", (next) => {
            peers = next;
            listeners.forEach((deliver) => deliver());
        }),
    );
    return { v1: { presence } };
}

module.exports = { activate };
