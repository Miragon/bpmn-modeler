// design-iq-api.d.ts: the public API of the designIQ VS Code extension (id "miragon-gmbh.design-iq").
// Checked in at apps/vscode/api/design-iq-api.d.ts, on the git.d.ts pattern.
//
// COPY THIS FILE into a consumer and keep its declarations unchanged (a formatter may re-indent
// it). It imports nothing, not even "vscode", so it compiles against @types/vscode 1.76 and newer
// and inside vscode-free cores. Everything that crosses it is plain JSON data; the only functions
// are the methods of the API objects. apps/vscode's typecheck pins the runtime export against
// this file (`satisfies DesignIqExports`).
//
// LOOKUP (extension host). Ask designIQ only about designiq: documents:
//   if (uri.scheme !== "designiq") return undefined;
//   const ext = vscode.extensions.getExtension("miragon-gmbh.design-iq");
//   if (!ext) return undefined;
//   const exp = ext.isActive ? ext.exports : await ext.activate().then(undefined, () => undefined);
//   const api = typeof exp?.v1?.presence === "function" ? exp.v1 : undefined;
//   return api?.presence(uri);
// No extension, undefined exports (designIQ <= 6.0.0 exports nothing), a rejected activate(), no
// v1 or an undefined handle all mean the same: show nothing, publish nothing, throw nothing. While
// an editor holds no handle, look up again when it becomes visible again. Do not declare
// extensionDependencies: designIQ is private, preview and VSIX-only.
//
// LOCAL AGENTS are not part of this API. An agent that edits a file on disk through designIQ local
// shows on that file's editor without this extension: the editor's host reads the records designIQ
// local writes (Miragon/design-iq#611).
//
// WHICH PANES TAKE A HANDLE: one per editor of a document, disposed when that editor goes. The uri
// decides, also inside a diff or merge editor: a pane on a designiq: document shows the live room
// and may take a handle under the same rules; a pane on any other scheme (file:, git:, a merge
// side, a saved copy) gets undefined. A consumer that routes diff and merge panes apart may leave
// them without a handle. A handle publishes while its editor is visible, publish(null) when it is
// hidden, dispose() when it closes; losing focus withdraws nothing.
//
// HOW v1 EVOLVES:
//  E1  A breaking change ships as `v2` beside `v1`; `v1` stays for at least one designIQ major.
//  E2  Inside v1 designIQ only adds: members, fields of delivered data (never of PeerUser), option
//      keys. Detect a member with `typeof x.member === "function"`;
//      an absent field means this designIQ does not know it.
//  E3  Both sides ignore unknown fields of what they receive. An option an older designIQ ignores
//      must leave the v1.0 behaviour intact.
//  E4  Only v2 may change the id rules, the coordinate space, a number named here, the palette's
//      length or order, or the meaning of `kind`.
//
// SUBSCRIPTION RULES (onPeers):
//  S1  The listener is called once synchronously, before onPeers returns, with the current value;
//      afterwards on every change and only on a change. A delivery is a full value, never a delta.
//  S2  Never re-entrant: a change while a listener runs leads to exactly one more call afterwards,
//      with the value current then. Calling publish() or dispose() inside a listener is fine.
//  S3  A listener that throws is caught and logged; it stays subscribed and the others still run.
//  S4  Disposing the subscription or the handle ends it, silently. Disposing twice does nothing.

/** What `activate()` resolves to. */
export interface DesignIqExports {
    /** Presence v1. Absent: treat as "no designIQ". */
    readonly v1?: DesignIqApiV1;
}

/** A vscode.Uri fits, and so does any value whose toString() is the uri. */
export interface UriLike {
    toString(): string;
}

/** vscode.Disposable fits it. */
export interface DisposableLike {
    dispose(): void;
}

export interface DesignIqApiV1 {
    /**
     * A NEW handle on the live room of `uri`, owned by the caller. Several handles on one room are
     * fine (split views, a suite board beside the BPMN modeler); each owns its own publish.
     *
     * designIQ parses `uri` with vscode.Uri.parse(String(uri)). It returns undefined when the
     * scheme is not "designiq", the authority is not empty, or designIQ was deactivated. The room is
     * the decoded path without its leading slash, as designIQ names the document's room itself.
     *
     * A pure lookup: it opens no room, session or socket and never announces the person. The handle
     * belongs to the room, not to a connection. It attaches to every session designIQ holds for
     * that room, across sign-in, sign-out, reconnects and reopens, and re-sends its publish to each
     * new one. While designIQ holds no synced, connected session for the room (none opened yet,
     * signing in, refused, a deleted or moved file, a path that has no room) the handle delivers []
     * and its publish waits. When designIQ reports the file renamed or moved (it shows the old uri
     * as deleted), every handle on the room loses its publish as with publish(null); the editor
     * stays on the old uri and its handle delivers []. designIQ offers the new file, which opens in
     * a new editor with its own handle. A consumer may dispose a handle whose document is gone.
     */
    presence(uri: UriLike | string): DocumentPresence | undefined;
}

/**
 * One editor's part in one room's presence. Its methods never throw. After dispose(), or after
 * designIQ's deactivation, every call is a no-op and onPeers returns an inert DisposableLike.
 * Deactivation withdraws every publish and calls every peer listener once with [].
 *
 * Mapping to designIQ's existing ports: publish = setLocal and onPeers = onRemote of the web's
 * PresenceSurface and the board renderer's BoardPresence (unsubscribe = () => d.dispose()).
 */
export interface DocumentPresence {
    /**
     * Shares this editor's selection, and its cursor if it has one, under the person's designIQ
     * identity, or takes it back with null. `{ selection: [] }` means "here, nothing selected";
     * null means "not here".
     *
     * designIQ copies and normalizes the known fields and keeps no reference to the caller's
     * objects: selection keeps non-empty strings, deduped in first-seen order, at most 50, then
     * drops trailing ids until the JSON-encoded canvas is at most 16,000 UTF-8 bytes; a cursor
     * with a non-finite x or y becomes null; anything that is not an object with a selection
     * array counts as null.
     *
     * The room has ONE canvas field for this window. A handle takes it when its selection changes
     * (null counts as an empty selection) or when it publishes while no handle holds the field; a
     * publish that changes only the cursor of a handle that does not hold the field is recorded
     * and not sent, so a pointer-only editor never takes the field from a selecting one. null or
     * dispose() removes only this handle's part, and the field goes to the remaining non-null
     * handle that took it most recently, else to the one that published most recently, else to
     * nothing. An identical publish changes nothing.
     *
     * A selection change, a withdrawal or a change of holder goes out at once; a cursor-only
     * change at most once per 33 ms (trailing edge). The person's setting
     * designiq.presence.shareSelection (scope application, default on) decides whether it is
     * shared: while it is off, publishes are kept and the room sees null; turned on, the holder's
     * goes out. A publish made while the room is not connected (offline, refused) reaches it when
     * it is again; a withdrawal holds at once in every state, and nothing withdrawn reappears at a
     * reconnect. It never writes the document, the Y.Doc, the undo history or the person's roster
     * entry, and works on read-only rooms (a .board).
     */
    publish(canvas: PublishedCanvas | null): void;

    /**
     * The room's other clients as a full snapshot, without this window's own clients (also those
     * of sessions designIQ replaced). The same person's other clients (a web tab, another VS Code
     * window) are separate peers in the same colour. Each listener gets its own mutable deep copy.
     * S1-S4 apply.
     */
    onPeers(listener: (peers: Peer[]) => void, options?: PeerOptions): DisposableLike;

    /** Takes back this handle's publish and ends its subscriptions. Idempotent. */
    dispose(): void;
}

export interface PeerOptions {
    /**
     * false (default): a delivery happens only when the list of (clientId, user, selection)
     * changes, and every canvas.cursor is null.
     * true: cursor moves are changes too, at most one cursor-only delivery per 33 ms (trailing
     * edge). Other changes still go at once.
     */
    readonly cursors?: boolean;
}

/**
 * The pointer in the diagram coordinates of the notation's ROOT view, unchanged by zoom and pan:
 * BPMN DI of the root plane for BPMN, the DRD for DMN, the Miragon renderer's diagram space
 * (that of ElementsSurface.bounds), React Flow's flow position on a board. An editor that shows
 * another view (a drill-down plane, a decision table, a literal or boxed expression) publishes
 * cursor null, and draws no peer cursors while it shows one.
 */
export interface Point {
    x: number;
    y: number;
}

/**
 * What an editor publishes. Ids are the model's own element ids as its file names them, the ids
 * the Live Host's MCP tools and get_presence use:
 *  - BPMN: semantic element ids; a label publishes its element. Never a DI, label or plane id.
 *  - DMN: the DRD publishes the ids of its DRG elements and requirements. A decision table
 *    publishes the decision's id, then the ids of the rules that hold selected cells, never an
 *    input, output or entry id. A literal expression publishes the decision's id; a boxed
 *    expression (a business knowledge model's view) publishes that element's id. A table,
 *    literal or boxed expression view draws its own element's id as the whole view (a frame or
 *    header mark), so a DRD selection or an agent on that element shows there.
 *  - Wardley, Team Topologies, Event Storming, Context Map, Value Chain: ElementsSurface ids,
 *    never diagram-js canvas ids.
 *  - Board: the ids of the .board file's elements (model nodes, notes, images, groups, drawn
 *    arrows), never an arrow derived from a model's references.
 * designIQ never checks ids against the model. A view draws the ids it can show and silently
 * drops the rest.
 */
export interface PublishedCanvas {
    readonly selection: readonly string[];
    /** Leave it out, or pass null, when the editor does not track the pointer. */
    readonly cursor?: Point | null;
}

/** A peer's canvas, normalized as on publish. */
export interface CanvasPresence {
    /** null unless the subscription passed cursors: true, or when the peer's pointer is off-canvas. */
    cursor: Point | null;
    selection: string[];
}

/** Who a peer is. Closed: no other field appears in v1. */
export interface PeerUser {
    /**
     * C0 control characters, DEL, backslash and double quote removed, trimmed, cut to 24 UTF-16
     * units, "?" when empty. Agents arrive named "AI · <person>" or "AI · <agent>": show the name
     * as delivered.
     */
    name: string;
    /**
     * A hex colour (#rgb, #rgba, #rrggbb or #rrggbbaa), the same for one person in every client.
     * Anything else became "#6b6666", the CI neutral text-leise. Tuned for white name text on a
     * light canvas.
     */
    color: string;
    /**
     * The colour's slot in designIQ's identity palette, compared after lowercasing and dropping an
     * alpha of ff, or null. A dark or high-contrast consumer draws its own variant of the slot's
     * hue (null: its neutral) and never assigns colours of its own. The palette, in slot order:
     *   0 #92610a  1 #0e7490  2 #29408b  3 #0b7a55  4 #b0207a  5 #cd1839  6 #7b3f00
     */
    colorSlot: number | null;
    /**
     * Set by designIQ (the Live Host for its MCP agents); no client can claim "agent" over a socket.
     * Draw agents by style (the web dashes their outline). An agent's presence expires at its source:
     * run no timer of your own.
     */
    kind: "human" | "agent";
}

/** Another client in the room. Clients that announced no user are not in the list. */
export interface Peer {
    /** An opaque key, unique within one snapshot. Use it only as a key. */
    clientId: number;
    user: PeerUser;
    /** Absent while the peer has published no canvas. */
    canvas?: CanvasPresence;
}
