// Item 1 of the third run: the peer writes an empty text while our BPMN editor
// is open. Does our "Select the execution platform" quick pick show, what does
// the canvas show, and what does each answer do:
//   variant "pick": pick Camunda 7 (is a blank model written and pushed into the room?)
//   variant "escape": dismiss it
//   variant "canvas": drag a shape on the canvas while it is open
//   variant "validWhileOpen": the peer writes a valid text while it is open, then pick Camunda 7
// Then the peer writes a valid text again: does the editor recover, does a later drag sync?
/* global document */
const offerVisible = (frames) =>
    frames.inner
        .evaluate(() => {
            const offer = document.querySelector(".new-model-offer");
            return offer !== null && offer.offsetParent !== null;
        })
        .catch(() => null);

const canvasVisible = (frames) =>
    frames.inner
        .evaluate(() => {
            const container = document.querySelector(".djs-container");
            if (!container) return false;
            const rect = container.getBoundingClientRect();
            return container.offsetParent !== null && rect.width > 0 && rect.height > 0;
        })
        .catch(() => null);

function describeText(text) {
    return {
        length: text.length,
        definitions: /<bpmn:definitions|<definitions/.test(text),
        platform: /executionPlatform="([^"]*)"/.exec(text)?.[1] ?? null,
        ids: [...text.matchAll(/<bpmn:(\w+) id="([^"]+)"/g)]
            .map((m) => `${m[1]}:${m[2]}`)
            .slice(0, 8),
    };
}

export default async function empty(ctx, { tries = 5, variant = "pick", shots = false } = {}) {
    const L2 = await import(`./lib2.mjs?t=${Date.now()}`);
    const L3 = await import(`./lib3.mjs?t=${Date.now()}`);
    const { readFileSync } = await import("node:fs");
    const original = readFileSync(L2.ORIGINAL, "utf8");
    const page = ctx.page;
    const rows = [];
    const details = [];
    for (let attempt = 1; attempt <= tries; attempt++) {
        const mark = L2.logMark(ctx);
        const opened = await L2.freshOpen(ctx);
        const { lib, common, frames, peer } = opened;
        await ctx.probe("executeCommand", { command: "notifications.clearAll", args: [] });
        const docOf = async () =>
            (await ctx.probe("documents", { scheme: "designiq" })).find((d) =>
                d.uri.endsWith(ctx.state.file),
            );

        // 1. the empty text
        const tEmpty = peer.write("");
        const qp = await L3.waitForQuickPick(page, 4000);
        const afterEmpty = await common.settle(ctx, lib, frames, { quietMs: 1000 });
        const docAfterEmpty = await docOf();
        const whileOpen = {
            quickPickMs: qp.t ? Math.round(qp.t - tEmpty) : null,
            quickPick: qp.visible ? `${qp.placeholder} [${qp.rows.join(" | ")}]` : "not shown",
            stillOpenAfterSettle: (await L3.quickPick(page)).visible,
            shapes: await L3.shapeCount(frames),
            canvasVisible: await canvasVisible(frames),
            checkLabel: await L2.labelOnCanvas(frames, "Task_CheckOrder"),
            offer: await offerVisible(frames),
            documentLength: docAfterEmpty?.text.length ?? null,
            documentDirty: docAfterEmpty?.isDirty ?? null,
            roomLength: peer.text().length,
            hostToWebview: afterEmpty.messages
                .filter((m) => m.dir === "host->webview")
                .map((m) => m.type),
            saves: afterEmpty.events.filter((e) => e.kind === "didSave").length,
            willSaves: afterEmpty.events.filter((e) => e.kind === "willSave").length,
            notifications: (await lib.notifications(page)).map((text) => text.slice(0, 90)),
        };
        if (shots && attempt === 1)
            await page.screenshot({ path: `/rc/out/empty-${variant}-open.png` });

        // 2. the variant's answer
        const step = { variant };
        const t1 = ctx.now();
        if (variant === "pick") {
            await L3.pickRow(page, "Camunda 7");
            const after = await common.settle(ctx, lib, frames, { quietMs: 2000 });
            const doc = await docOf();
            step.room = describeText(peer.text());
            step.document = doc ? describeText(doc.text) : null;
            step.roomEqualsDocument = doc ? doc.text === peer.text() : null;
            step.documentDirty = doc?.isDirty ?? null;
            step.docChanges = after.events
                .filter((e) => e.kind === "change")
                .map(
                    (e) =>
                        `${Math.round(e.t - t1)} ${e.changes.map((c) => `-${c.rangeLength}+${c.textLength}`).join(" ")}`,
                );
            step.saves = after.events.filter((e) => e.kind === "didSave").length;
            step.hostToWebview = after.messages
                .filter((m) => m.dir === "host->webview")
                .map((m) => `${Math.round(m.t - t1)} ${m.type}`);
            step.shapes = await L3.shapeCount(frames);
            step.shapeIds = await L2.shapeIds(frames).catch(() => null);
            step.mode = (await L3.modeStrip(frames).catch(() => null))?.mode ?? null;
            step.offer = await offerVisible(frames);
            if (step.shapeIds?.length) {
                const id = step.shapeIds[0];
                const roomBefore = peer.text();
                await L2.clickEmptyCanvas(page, frames);
                await L2.dragFromCenter(page, frames, id, { dx: 0, dy: 50 });
                const drag = await common.settle(ctx, lib, frames, { quietMs: 1500 });
                step.dragOnNewModel = {
                    id,
                    roomChanged: peer.text() !== roomBefore,
                    syncs: L2.messagesOf(drag, "SyncDocumentCommand").length,
                };
            }
            step.notifications = (await lib.notifications(page)).map((text) => text.slice(0, 90));
        } else if (variant === "escape") {
            await page.keyboard.press("Escape");
            const after = await common.settle(ctx, lib, frames, { quietMs: 1500 });
            step.quickPickOpen = (await L3.quickPick(page)).visible;
            step.offer = await offerVisible(frames);
            step.canvasVisible = await canvasVisible(frames);
            step.hostToWebview = after.messages
                .filter((m) => m.dir === "host->webview")
                .map((m) => `${Math.round(m.t - t1)} ${m.type}`);
            step.roomLength = peer.text().length;
            step.docChanges = after.events.filter((e) => e.kind === "change").length;
        } else if (variant === "canvas") {
            const before = L2.boundsIn(original, "Task_ShipOrder");
            await L2.dragFromCenter(page, frames, "Task_ShipOrder", { dx: 0, dy: 40 }).catch(
                (error) => {
                    step.dragError = String(error).slice(0, 160);
                },
            );
            const after = await common.settle(ctx, lib, frames, { quietMs: 1500 });
            const doc = await docOf();
            step.quickPickOpen = (await L3.quickPick(page)).visible;
            step.offer = await offerVisible(frames);
            step.canvasVisible = await canvasVisible(frames);
            step.syncs = L2.messagesOf(after, "SyncDocumentCommand").map(
                (m) => `${Math.round(m.t - t1)} r${m.rev} len${m.length}`,
            );
            step.webviewToHost = after.messages
                .filter((m) => m.dir === "webview->host")
                .map((m) => `${Math.round(m.t - t1)} ${m.type}${m.status ? `:${m.status}` : ""}`);
            step.hostToWebview = after.messages
                .filter((m) => m.dir === "host->webview")
                .map((m) => `${Math.round(m.t - t1)} ${m.type}`);
            step.roomLength = peer.text().length;
            step.documentLength = doc?.text.length ?? null;
            step.moveInRoom =
                peer.text().length > 0 &&
                L2.boundsIn(peer.text(), "Task_ShipOrder")?.y !== before?.y;
            step.docChanges = after.events.filter((e) => e.kind === "change").length;
        } else if (variant === "validWhileOpen") {
            const valid = common.renameIn(
                original,
                "Task_CheckOrder",
                `Valid while open ${attempt}`,
            );
            const tValid = peer.write(valid);
            const drawn = await L2.waitForLabel(
                frames,
                "Task_CheckOrder",
                `Valid while open ${attempt}`,
                3000,
            );
            const after = await common.settle(ctx, lib, frames, { quietMs: 1500 });
            step.validDrawnMs = drawn ? Math.round(drawn - tValid) : null;
            step.quickPickOpenAfterValid = (await L3.quickPick(page)).visible;
            step.shapesAfterValid = await L3.shapeCount(frames);
            step.offerAfterValid = await offerVisible(frames);
            step.hostToWebview = after.messages
                .filter((m) => m.dir === "host->webview")
                .map((m) => `${Math.round(m.t - tValid)} ${m.type}`);
            if (step.quickPickOpenAfterValid) {
                const t2 = ctx.now();
                await L3.pickRow(page, "Camunda 7");
                const afterPick = await common.settle(ctx, lib, frames, { quietMs: 2000 });
                const doc = await docOf();
                step.pickedAfterValid = {
                    roomIsValid: peer.text() === valid,
                    room: describeText(peer.text()),
                    documentEqualsRoom: doc ? doc.text === peer.text() : null,
                    docChanges: afterPick.events.filter((e) => e.kind === "change").length,
                    hostToWebview: afterPick.messages
                        .filter((m) => m.dir === "host->webview")
                        .map((m) => `${Math.round(m.t - t2)} ${m.type}`),
                    shapes: await L3.shapeCount(frames),
                    checkLabel: await L2.labelOnCanvas(frames, "Task_CheckOrder"),
                };
            }
        }
        if (shots && attempt === 1)
            await page.screenshot({ path: `/rc/out/empty-${variant}-answered.png` });
        // an open quick pick would swallow the next steps' keys
        if ((await L3.quickPick(page)).visible) {
            step.closedLeftoverQuickPick = true;
            await page.keyboard.press("Escape");
            await common.settle(ctx, lib, frames, { quietMs: 800 });
        }

        // 3. the peer writes a valid text again
        const recoveredName = `Recovered ${attempt}`;
        const tRecover = peer.write(common.renameIn(original, "Task_CheckOrder", recoveredName));
        const drawn = await L2.waitForLabel(frames, "Task_CheckOrder", recoveredName, 4000);
        const afterRecover = await common.settle(ctx, lib, frames, { quietMs: 1500 });
        const recovery = {
            drawnMs: drawn ? Math.round(drawn - tRecover) : null,
            shapes: await L3.shapeCount(frames),
            canvasVisible: await canvasVisible(frames),
            offer: await offerVisible(frames),
            quickPickOpen: (await L3.quickPick(page)).visible,
            hostToWebview: afterRecover.messages
                .filter((m) => m.dir === "host->webview")
                .map((m) => `${Math.round(m.t - tRecover)} ${m.type}`),
            logErrorCommands: afterRecover.messages
                .filter((m) => /^Log/.test(m.type))
                .map((m) => m.text?.slice(0, 160)),
        };
        if (drawn) {
            recovery.laterDrag = await L3.laterDrag(ctx, L2, opened);
        }
        const doc = await docOf();
        recovery.roomEqualsDocument = doc ? doc.text === peer.text() : null;
        recovery.documentDirty = doc?.isDirty ?? null;
        if (shots && attempt === 1)
            await page.screenshot({ path: `/rc/out/empty-${variant}-recovered.png` });
        const logs = L2.logSince(ctx, mark);
        rows.push({
            attempt,
            whileOpen,
            step,
            recovery,
            notificationsAtEnd: (await lib.notifications(page)).map((text) => text.slice(0, 90)),
            ourLogErrors: logs.ours.map((line) => line.slice(24, 260)),
            rendererErrors: logs.renderer.map((line) => line.slice(24, 260)),
        });
        details.push({
            attempt,
            afterEmpty: L2.short(afterEmpty, tEmpty, common),
            afterRecover: L2.short(afterRecover, tRecover, common),
        });
        await ctx.probe("executeCommand", { command: "notifications.clearAll", args: [] });
    }
    return { rows, details };
}
