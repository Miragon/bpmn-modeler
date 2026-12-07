// Case 5 (b) in the real chain: after a local drag, the peer writes the text
// without <bpmndi:BPMNDiagram>, then (while it is current) Ctrl+Z and a panel
// rename of the process, then the peer writes a valid text again, then Ctrl+Z
// and a drag. `control`: the same steps with a valid peer rename instead of the
// broken text, to see what Ctrl+Z and the panel do without it.
/* global document */
async function shapeCount(frames) {
    return frames.inner.evaluate(
        () => document.querySelectorAll(".djs-container .djs-element.djs-shape").length,
    );
}

async function panelRename(page, frames, lib, text) {
    const info = await frames.inner.evaluate(() => {
        const field = document.querySelector("#bio-properties-panel-name");
        const header = field
            ?.closest(".bio-properties-panel-group")
            ?.querySelector(".bio-properties-panel-group-header");
        const rect = header?.getBoundingClientRect();
        return {
            panelHeader: document.querySelector(".bio-properties-panel-header")?.textContent?.trim() ?? null,
            panelId: document.querySelector("#bio-properties-panel-id")?.value ?? null,
            hasField: Boolean(field),
            open: header?.classList.contains("open") ?? false,
            header: rect ? { x: rect.x + 20, y: rect.y + rect.height / 2 } : null,
        };
    });
    if (!info.hasField) return { ...info, typed: false };
    const frame = await frames.inner.frameElement().then((element) => element.boundingBox());
    if (!info.open && info.header) {
        await page.mouse.click(frame.x + info.header.x, frame.y + info.header.y);
        await lib.delay(300);
    }
    const box = await frames.inner.locator("#bio-properties-panel-name").boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await page.keyboard.press("Control+A");
    await lib.delay(100);
    await page.keyboard.type(text, { delay: 15 });
    await page.keyboard.press("Tab");
    return { ...info, typed: true };
}

function stripDiagram(text) {
    const stripped = text.replace(/\s*<bpmndi:BPMNDiagram[\s\S]*<\/bpmndi:BPMNDiagram>/, "");
    if (stripped === text) throw new Error("no BPMNDiagram to strip");
    return stripped;
}

export default async function case5b(ctx, { tries = 5, control = false } = {}) {
    const L2 = await import(`./lib2.mjs?t=${Date.now()}`);
    const page = ctx.page;
    const rows = [];
    const details = [];
    for (let attempt = 1; attempt <= tries; attempt++) {
        const mark = L2.logMark(ctx);
        const { lib, common, frames, peer } = await L2.freshOpen(ctx);
        const noErrors = (collected) => collected.errors.map((e) => e.text.split("\n")[0].slice(0, 160));
        const logCommands = (collected) =>
            collected.messages.filter((m) => /^Log/.test(m.type)).map((m) => m.text?.slice(0, 160));

        // 1. a local drag: one undo entry, synced
        const shipBefore = L2.boundsIn(peer.text(), "Task_ShipOrder");
        await L2.dragFromCenter(page, frames, "Task_ShipOrder", { dx: 0, dy: 40 });
        await common.settle(ctx, lib, frames, { quietMs: 1200 });
        const shipAfterDrag = L2.boundsIn(peer.text(), "Task_ShipOrder");
        await L2.clickEmptyCanvas(page, frames);

        // 2. the peer's broken (or, for the control, valid) text
        const good = peer.text();
        const broken = control
            ? common.renameIn(good, "Task_CheckOrder", `Verify order ${attempt}`)
            : stripDiagram(good);
        const tBroken = peer.write(broken);
        const afterBroken = await common.settle(ctx, lib, frames, { quietMs: 1500 });
        const shapesBroken = await shapeCount(frames);
        const roomAfterBroken = peer.text();

        // 3. a panel rename of what the panel shows (the process, after a click on empty canvas)
        const processName = `Order process ${attempt}`;
        const panel = await panelRename(page, frames, lib, processName);
        const afterPanel = await common.settle(ctx, lib, frames, { quietMs: 1500 });
        const roomAfterPanel = peer.text();
        const shapesAfterPanel = await shapeCount(frames);

        // 4. Ctrl+Z while it is current (after the panel rename)
        await L2.clickEmptyCanvas(page, frames);
        await page.keyboard.press("Control+Z");
        const afterUndo1 = await common.settle(ctx, lib, frames, { quietMs: 1200 });
        const roomAfterUndo1 = peer.text();

        // 5. the peer's valid text: the good text with another rename
        const valid = common.renameIn(good, "Task_CheckOrder", `Verify valid ${attempt}`);
        const tValid = peer.write(valid);
        const afterValid = await common.settle(ctx, lib, frames, { quietMs: 1500 });
        const shapesValid = await shapeCount(frames);
        const roomAfterValid = peer.text();

        // 6. Ctrl+Z after the valid text, then a drag of the end event
        await L2.clickEmptyCanvas(page, frames);
        await page.keyboard.press("Control+Z");
        const afterUndo2 = await common.settle(ctx, lib, frames, { quietMs: 1200 });
        const roomAfterUndo2 = peer.text();
        let laterDrag = null;
        if ((await L2.shapeIds(frames)).includes("EndEvent_OrderShipped")) {
            const before = L2.boundsIn(peer.text(), "EndEvent_OrderShipped");
            await L2.dragFromCenter(page, frames, "EndEvent_OrderShipped", { dx: 0, dy: 60 });
            const afterDrag = await common.settle(ctx, lib, frames, { quietMs: 1500 });
            const after = L2.boundsIn(peer.text(), "EndEvent_OrderShipped");
            laterDrag = {
                inRoom: after?.y !== before?.y,
                syncs: L2.messagesOf(afterDrag, "SyncDocumentCommand").length,
                errors: noErrors(afterDrag),
            };
        }
        const snap = await common.snapshot(ctx, lib, frames, peer);
        const logs = L2.logSince(ctx, mark);
        rows.push({
            attempt,
            control,
            drag: `${shipBefore?.y}->${shipAfterDrag?.y}`,
            broken: {
                shapes: shapesBroken,
                roomIsPeerText: roomAfterBroken === broken,
                syncs: L2.messagesOf(afterBroken, "SyncDocumentCommand").map((m) => `${Math.round(m.t - tBroken)} r${m.rev}`),
                flushReplies: afterBroken.messages
                    .filter((m) => m.type === "DocumentFlushedCommand")
                    .map((m) => `${m.status} r${m.rev}`),
                docChanges: afterBroken.events.filter((event) => event.kind === "change").length,
                logErrorCommands: logCommands(afterBroken),
                pageErrors: noErrors(afterBroken),
            },
            undoWhileBroken: {
                roomChanged: roomAfterUndo1 !== roomAfterPanel,
                roomIsGoodAgain: roomAfterUndo1 === good,
                checkName: `${L2.nameIn(roomAfterBroken, "Task_CheckOrder")}->${L2.nameIn(roomAfterUndo1, "Task_CheckOrder")}`,
                hasDiagram: roomAfterUndo1.includes("<bpmndi:BPMNDiagram"),
                docChanges: afterUndo1.events.filter((event) => event.kind === "change").length,
                syncs: L2.messagesOf(afterUndo1, "SyncDocumentCommand").map((m) => `r${m.rev}`),
                errors: noErrors(afterUndo1),
            },
            panelWhileBroken: {
                panelHeader: panel.panelHeader,
                panelId: panel.panelId,
                typed: panel.typed,
                inRoom: roomAfterPanel.includes(processName),
                roomChanged: roomAfterPanel !== roomAfterBroken,
                shapesAfter: shapesAfterPanel,
                syncs: L2.messagesOf(afterPanel, "SyncDocumentCommand").map((m) => `r${m.rev}`),
                flushReplies: afterPanel.messages
                    .filter((m) => m.type === "DocumentFlushedCommand")
                    .map((m) => `${m.status} r${m.rev}`),
                logErrorCommands: logCommands(afterPanel),
                errors: noErrors(afterPanel),
            },
            valid: {
                shapes: shapesValid,
                processNameInRoom: roomAfterValid.includes(processName),
                roomIsPeerText: roomAfterValid === valid,
                syncs: L2.messagesOf(afterValid, "SyncDocumentCommand").map((m) => `${Math.round(m.t - tValid)} r${m.rev}`),
                logErrorCommands: logCommands(afterValid),
            },
            undoAfterValid: {
                roomChanged: roomAfterUndo2 !== roomAfterValid,
                checkName: `${L2.nameIn(roomAfterValid, "Task_CheckOrder")}->${L2.nameIn(roomAfterUndo2, "Task_CheckOrder")}`,
                hasDiagram: roomAfterUndo2.includes("<bpmndi:BPMNDiagram"),
                processName: L2.nameIn(roomAfterUndo2, "Process_Order"),
                docChanges: afterUndo2.events.filter((event) => event.kind === "change").length,
                shipY: L2.boundsIn(roomAfterUndo2, "Task_ShipOrder")?.y,
                syncs: L2.messagesOf(afterUndo2, "SyncDocumentCommand").map((m) => `r${m.rev}`),
            },
            laterDrag,
            roomEqualsDocument: snap.roomEqualsDocument,
            dirty: snap.documentDirty,
            notifications: (await lib.notifications(page)).join(" | ").slice(0, 200),
            ourLogErrors: logs.ours.map((line) => line.slice(24, 220)),
        });
        details.push({
            attempt,
            broken: L2.short(afterBroken, tBroken, common),
            panel: L2.short(afterPanel, tBroken, common),
            valid: L2.short(afterValid, tBroken, common),
        });
        await ctx.probe("executeCommand", { command: "notifications.clearAll", args: [] });
    }
    return { rows, details };
}
