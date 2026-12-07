// Session-level helpers that keep state in ctx.state between experiment runs.
export async function peerFor(ctx, lib, file) {
    ctx.state.peers ??= {};
    if (!ctx.state.peers[file]) {
        const { openPeer } = await import("/rc/peer.bundle.mjs");
        ctx.state.peers[file] = await openPeer(lib.LIVE_URL, lib.roomOf(file), "spike-peer");
    }
    return ctx.state.peers[file];
}

/** Waits until neither the probe nor the pages recorded anything for `quietMs`. */
export async function settle(ctx, lib, frames, { quietMs = 1200, maxMs = 15_000 } = {}) {
    const collected = { events: [], messages: [], inbound: [], canvas: [], errors: [] };
    const started = Date.now();
    let lastActivity = Date.now();
    while (Date.now() - started < maxMs) {
        const events = await ctx.probe("events", { clear: true });
        const pages = await lib.drainPages(frames);
        const fresh = events.length + pages.inbound.length + pages.canvas.length;
        collected.events.push(...events.filter((event) => event.kind !== "message"));
        collected.messages.push(...events.filter((event) => event.kind === "message"));
        collected.inbound.push(...pages.inbound);
        collected.canvas.push(...pages.canvas);
        collected.errors.push(...pages.errors);
        if (fresh > 0) lastActivity = Date.now();
        if (Date.now() - lastActivity >= quietMs) break;
        await lib.delay(100);
    }
    return collected;
}

export async function snapshot(ctx, lib, frames, peer) {
    const [document] = (await ctx.probe("documents", { scheme: "designiq" })).filter((d) =>
        d.uri.endsWith(ctx.state.file),
    );
    const room = peer.text();
    const canvas = await lib.canvasState(frames, ctx.state.watch);
    return {
        roomEqualsDocument: document ? room === document.text : null,
        documentDirty: document?.isDirty ?? null,
        documentVersion: document?.version ?? null,
        room: lib.features(room, ctx.state.watch),
        document: document ? lib.features(document.text, ctx.state.watch) : null,
        canvas: { name: canvas.name, ...lib.transformX(canvas.transform), shapes: canvas.shapes },
    };
}

/** Times relative to `t0`, rounded. */
export function relative(entries, t0) {
    return entries.map((entry) => ({ ...entry, t: Math.round(entry.t - t0) }));
}

export function renameIn(text, elementId, newName) {
    const pattern = new RegExp(`(id="${elementId}"[^>]*?name=")[^"]*(")`);
    if (!pattern.test(text)) throw new Error(`no name attribute for ${elementId}`);
    return text.replace(pattern, `$1${newName}$2`);
}

export function summarizeMessages(messages) {
    return messages.map((message) => ({
        t: message.t,
        dir: message.dir === "webview->host" ? "W>H" : "H>W",
        type: message.type,
        rev: message.rev,
        token: message.token,
        status: message.status,
        hash: message.hash,
        text: message.text,
    }));
}

export function messageLabel(message) {
    return `${message.type.replace(/(Command|Query)$/, "")}${message.status ? `:${message.status}` : ""}`;
}

export function summarizeEvents(events) {
    return events.map((event) =>
        event.kind === "change"
            ? {
                  t: event.t,
                  kind: event.kind,
                  version: event.version,
                  dirty: event.isDirty,
                  changes: event.changes.map(
                      (change) => `@${change.offset} -${change.rangeLength} +${change.textLength}`,
                  ),
              }
            : {
                  t: event.t,
                  kind: event.kind,
                  version: event.version,
                  dirty: event.isDirty,
                  reason: event.reason,
              },
    );
}
