// The large room starts from the generator's text (not our serialization); one
// local drag makes our first write reformat it. Does designIQ's save pass after it?
import { readFileSync } from "node:fs";

export default async function firstWrite(ctx, { tries = 3, dx = 4 } = {}) {
    const lib = await import(`./lib.mjs?t=${Date.now()}`);
    const common = await import(`./common.mjs?t=${Date.now()}`);
    const frames = lib.webviewFrames(ctx.page);
    const peer = await common.peerFor(ctx, lib, ctx.state.file);
    const original = readFileSync("/rc/large500.original.bpmn", "utf8");
    const rows = [];
    for (let attempt = 1; attempt <= tries; attempt++) {
        peer.write(original);
        const reset = await common.settle(ctx, lib, frames, { quietMs: 2000 });
        const resetSaved = reset.events.filter((event) => event.kind === "didSave").length;
        const before = peer.text().length;
        await lib.dragElement(ctx.page, frames, ctx.state.watch.moveId, { dx, dy: 0 });
        const collected = await common.settle(ctx, lib, frames, { quietMs: 2000 });
        const snap = await common.snapshot(ctx, lib, frames, peer);
        rows.push({
            attempt,
            resetSaved,
            ourWriteLengthChange: peer.text().length - before,
            syncs: collected.messages.filter((m) => m.type === "SyncDocumentCommand").length,
            changes: collected.events
                .filter((event) => event.kind === "change")
                .map((event) =>
                    event.changes
                        .map((c) => `@${c.offset} -${c.rangeLength} +${c.textLength}`)
                        .join(" "),
                )
                .join(" | "),
            willSave: collected.events.filter((event) => event.kind === "willSave").length,
            didSave: collected.events.filter((event) => event.kind === "didSave").length,
            dirty: snap.documentDirty,
            roomEqualsDocument: snap.roomEqualsDocument,
            notifications: (await lib.notifications(ctx.page)).join(" | ").slice(0, 160),
        });
        await ctx.probe("executeCommand", { command: "notifications.clearAll", args: [] });
    }
    return rows;
}
