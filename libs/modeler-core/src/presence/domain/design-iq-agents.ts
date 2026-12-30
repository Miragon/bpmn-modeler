// design-iq-agents.ts: the records designIQ local writes about the agents that work through it, and
// the rules that turn them into peers.
//
// COPY THIS FILE unchanged (a formatter may re-indent it), and run design-iq-agents.cases.json
// against your copy. It imports nothing and needs no DOM and no Node types.
//
// A READER lists the folder, reads its files, resolves real paths and asks the functions below.
// It never creates, writes or deletes anything in the folder: designIQ local cleans up.
//
// VERSIONS. Within version 1 designIQ only adds fields, never to `user`; readers ignore what they do
// not know. Only version 2 may change the id rules, the cleaning rules, the palette, the folder rule
// or a number named here. It gets a folder of its own, "agents-v2".

/** One file per designIQ local process: <folder>/<id>.json, at most 1,000,000 bytes. */
export interface AgentRecord {
    /** Always 1 in this folder. Any other value: skip the file and leave it where it is. */
    readonly version: 1;
    /** Random per process, ^[a-z0-9-]{16,64}$, and the file's name without ".json". */
    readonly id: string;
    /** Ready to show. Never derive a name or a colour from anything else. */
    readonly user: PeerUser;
    /** The model files the agent works on, at most 20. */
    readonly files: readonly AgentFile[];
}

export interface AgentFile {
    /** The content repo: absolute, its native real path. One agent can work in several. */
    readonly root: string;
    /** The model file below root, "/"-separated on every system. */
    readonly path: string;
    /**
     * The model's element ids, at most 50.
     *  - BPMN: semantic element ids, never a DI, label or plane id.
     *  - DMN: ids of the diagram's elements and requirements. For a decision table the decision's id,
     *    then the ids of the changed rules, never an input, output or entry id.
     *  - Wardley, Team Topologies, Event Storming, Context Map, Value Chain: ElementsSurface ids,
     *    never diagram-js canvas ids.
     *  - Board: the ids of the .board file's elements.
     * A view draws the ids it can show and silently drops the rest.
     */
    readonly selection: readonly string[];
    /** Show the entry until then, at most 120 s ahead. Always written as "2026-12-25T09:12:03.120Z". */
    readonly expiresAt: string;
}

// Peer, PeerUser and CanvasPresence are those of design-iq-api.d.ts (designIQ's VS Code extension).

/** Who a peer is. Closed: no other field appears in version 1. */
export interface PeerUser {
    /**
     * C0 control characters, DEL, backslash and double quote removed, trimmed, cut to 24 UTF-16 units
     * (half a character at the end is dropped), "?" when empty. Show the name as delivered.
     */
    name: string;
    /** #rgb, #rgba, #rrggbb or #rrggbbaa. Anything else becomes "#6b6666". */
    color: string;
    /**
     * The colour's slot in designIQ's identity palette, or null. A dark or high-contrast view draws
     * its own variant of the slot's hue. The palette, in slot order:
     *   0 #92610a  1 #0e7490  2 #29408b  3 #0b7a55  4 #b0207a  5 #cd1839  6 #7b3f00
     */
    colorSlot: number | null;
    /** Always "agent" for a peer from a record. */
    kind: "human" | "agent";
}

export interface CanvasPresence {
    /** Always null for a peer from a record. */
    cursor: { x: number; y: number } | null;
    /** Non-empty strings, each once, at most 50, the whole canvas at most 16,000 bytes of JSON. */
    selection: string[];
}

export interface Peer {
    /** A key within one snapshot, nothing more. */
    clientId: number;
    user: PeerUser;
    canvas?: CanvasPresence;
}

/** What a reader knows at one moment. */
export interface AgentView {
    /** The folder's files: name to text. Leave out files over 1,000,000 bytes. */
    readonly files: Readonly<Record<string, string>>;
    /**
     * Native real paths (fs.promises.realpath, not fs.realpathSync). The keys are document.path and
     * the paths agentPaths returns, letter for letter. A path that stops resolving keeps its last
     * real path; one that never did is left out.
     */
    readonly realPaths: Readonly<Record<string, string>>;
    /** Unix time in ms. */
    readonly now: number;
    /**
     * The open document. Pass the scheme "file" only if it is itself a file on disk, never for an old
     * revision or a merge side.
     */
    readonly document: { readonly scheme: string; readonly path: string };
}

/** The folder of the records, or undefined when there is none: then nothing is written or shown. */
export function agentsFolder(system: {
    /** process.platform */
    readonly platform: string;
    readonly env: Readonly<Record<string, string | undefined>>;
    /** os.homedir() */
    readonly home: string;
}): string | undefined {
    const windows = system.platform === "win32";
    const absolute = (path: string): boolean =>
        (windows ? /^(?:[A-Za-z]:[\\/]|\\\\)/ : /^\//).test(path);
    const below = (path: string, ...names: string[]): string => {
        // the separators at the end go in a loop: /\/+$/ takes quadratic time on a path full of them
        let end = path.length;
        while (path[end - 1] === "/" || (windows && path[end - 1] === "\\")) end--;
        return [path.slice(0, end), ...names].join(windows ? "\\" : "/");
    };
    const set = (system.env["DESIGNIQ_STATE_DIR"] ?? "").trim();
    if (absolute(set) && !set.includes("${")) return below(set, "agents");
    return absolute(system.home) ? below(system.home, ".designiq", "agents") : undefined;
}

/** The paths agentPeers needs a real path for, once realPaths holds the document's own. */
export function agentPaths(view: AgentView): string[] {
    return [
        ...new Set(
            liveRecords(view).flatMap((record) => record.entries.map((entry) => entry.path)),
        ),
    ];
}

/** The agents on the document, one peer per record, in the order of the file names. */
export function agentPeers(view: AgentView): Peer[] {
    const document = view.realPaths[view.document.path];
    const peers: Peer[] = [];
    for (const { user, entries } of liveRecords(view)) {
        let latest: Entry | undefined;
        for (const entry of entries) {
            if (view.realPaths[entry.path] !== document) continue;
            if (latest === undefined || entry.expiresAt > latest.expiresAt) latest = entry;
        }
        if (latest === undefined) continue;
        const canvas: CanvasPresence = {
            cursor: null,
            selection: cleanSelection(latest.selection),
        };
        peers.push({ clientId: peers.length + 1, user: cleanUser(user), canvas });
    }
    return peers;
}

const MAX_FILE_BYTES = 1_000_000;
const MAX_ENTRIES = 20;
const MAX_AHEAD_MS = 120_000;
const MAX_NAME = 24;
const MAX_SELECTION = 50;
const MAX_CANVAS_BYTES = 16_000;
const SLOTS = 7;

type Fields = Record<string, unknown>;
interface Entry {
    readonly path: string;
    readonly selection: readonly unknown[];
    readonly expiresAt: number;
}

/** The records with the entries that can be on the document: well formed, not expired, its repo's. */
function liveRecords(view: AgentView): { user: Fields; entries: Entry[] }[] {
    const document = view.realPaths[view.document.path];
    if (view.document.scheme !== "file" || document === undefined) return [];
    const records: { user: Fields; entries: Entry[] }[] = [];
    for (const name of Object.keys(view.files).sort()) {
        const record = parse(name, view.files[name] ?? "");
        if (record === undefined) continue;
        const entries: Entry[] = [];
        for (const file of record.files.slice(0, MAX_ENTRIES)) {
            if (!isFields(file)) continue;
            const { root, path, selection, expiresAt } = file;
            if (typeof root !== "string" || root === "" || typeof path !== "string" || path === "")
                continue;
            if (!Array.isArray(selection) || typeof expiresAt !== "string") continue;
            if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(expiresAt)) continue;
            const until = Date.parse(expiresAt);
            // more than 120 s ahead: that clock is wrong
            if (!(view.now < until && until - view.now <= MAX_AHEAD_MS)) continue;
            // another repo's file: never ask the disk about it, it may be an offline network drive
            if (!isBelow(document, root)) continue;
            entries.push({ path: `${root}/${path}`, selection, expiresAt: until });
        }
        records.push({ user: record.user, entries });
    }
    return records;
}

function parse(name: string, text: string): { user: Fields; files: unknown[] } | undefined {
    const id = /^([a-z0-9-]{16,64})\.json$/.exec(name)?.[1];
    if (id === undefined || utf8Bytes(text) > MAX_FILE_BYTES) return undefined;
    let record: unknown;
    try {
        record = JSON.parse(text);
    } catch {
        return undefined;
    }
    if (!isFields(record) || record["version"] !== 1 || record["id"] !== id) return undefined;
    const { user, files } = record;
    return isFields(user) && Array.isArray(files) ? { user, files } : undefined;
}

const isFields = (value: unknown): value is Fields =>
    typeof value === "object" && value !== null && !Array.isArray(value);

/** Lenient about letter case and separators: agentPeers compares the real paths exactly. */
function isBelow(path: string, root: string): boolean {
    const fold = (value: string): string =>
        value.normalize("NFC").replace(/\\/g, "/").toLowerCase();
    const base = fold(root);
    return fold(path).startsWith(base.endsWith("/") ? base : `${base}/`);
}

function cleanUser(user: Fields): PeerUser {
    const { name, color, colorSlot } = user;
    const good =
        typeof color === "string" && /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(color);
    const slot =
        good && typeof colorSlot === "number" && Number.isInteger(colorSlot) ? colorSlot : -1;
    return {
        name: cleanName(name),
        color: good ? color : "#6b6666",
        colorSlot: slot >= 0 && slot < SLOTS ? slot : null,
        kind: "agent",
    };
}

function cleanName(name: unknown): string {
    if (typeof name !== "string") return "?";
    const clean = name.replace(/[\u0000-\u001f\u007f\\"]/g, "").trim();
    const cut = clean.slice(0, MAX_NAME).replace(/[\uD800-\uDBFF]$/, "");
    return cut === "" ? "?" : cut;
}

function cleanSelection(ids: readonly unknown[]): string[] {
    const selection: string[] = [];
    let bytes = utf8Bytes('{"cursor":null,"selection":[]}');
    for (const id of ids) {
        if (selection.length >= MAX_SELECTION) break;
        if (typeof id !== "string" || id === "" || selection.includes(id)) continue;
        bytes += utf8Bytes(JSON.stringify(id)) + (selection.length > 0 ? 1 : 0);
        if (bytes > MAX_CANVAS_BYTES) break;
        selection.push(id);
    }
    return selection;
}

function utf8Bytes(text: string): number {
    let bytes = 0;
    for (const char of text) {
        const code = char.codePointAt(0) ?? 0;
        bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
    }
    return bytes;
}
