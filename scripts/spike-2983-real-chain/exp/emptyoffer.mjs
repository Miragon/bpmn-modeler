// Item 1 follow-up: after an empty peer text and a dismissed quick pick, the
// "This BPMN file is empty" offer stays over the valid text the peer writes
// next. What gets the diagram back: (1) the offer's "Choose execution
// platform" button, (2) closing and reopening the editor? A drag after each.
/* global document */
const offerVisible = (frames) =>
    frames.inner
        .evaluate(() => {
            const offer = document.querySelector(".new-model-offer");
            return offer !== null && offer.offsetParent !== null;
        })
        .catch(() => null);

export default async function emptyoffer(ctx, { tries = 5 } = {}) {
    const L2 = await import(`./lib2.mjs?t=${Date.now()}`);
    const L3 = await import(`./lib3.mjs?t=${Date.now()}`);
    const { readFileSync } = await import("node:fs");
    const original = readFileSync(L2.ORIGINAL, "utf8");
    const page = ctx.page;
    const rows = [];
    for (let attempt = 1; attempt <= tries; attempt++) {
        let opened = await L2.freshOpen(ctx);
        const { lib, common, peer } = opened;
        peer.write("");
        const qp = await L3.waitForQuickPick(page, 4000);
        await common.settle(ctx, lib, opened.frames, { quietMs: 800 });
        await page.keyboard.press("Escape");
        await common.settle(ctx, lib, opened.frames, { quietMs: 1000 });
        const name = `Recovered ${attempt}`;
        peer.write(common.renameIn(original, "Task_CheckOrder", name));
        const drawn = await L2.waitForLabel(opened.frames, "Task_CheckOrder", name, 4000);
        await common.settle(ctx, lib, opened.frames, { quietMs: 1200 });
        const offerAfterValid = await offerVisible(opened.frames);

        // (1) the offer's button
        let button = null;
        if (offerAfterValid) {
            const box = await opened.frames.inner.locator(".new-model-offer button").boundingBox();
            const t0 = ctx.now();
            await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
            const after = await common.settle(ctx, lib, opened.frames, { quietMs: 1500 });
            button = {
                webviewToHost: after.messages
                    .filter((m) => m.dir === "webview->host")
                    .map((m) => `${Math.round(m.t - t0)} ${m.type}`),
                hostToWebview: after.messages
                    .filter((m) => m.dir === "host->webview")
                    .map((m) => `${Math.round(m.t - t0)} ${m.type}`),
                quickPick: (await L3.quickPick(page)).visible,
                offer: await offerVisible(opened.frames),
            };
            if (button.quickPick) await page.keyboard.press("Escape");
            if (attempt === 1)
                await page.screenshot({ path: "/rc/out/emptyoffer-after-button.png" });
            button.drag = button.offer
                ? null
                : await L3.laterDrag(ctx, L2, opened, "EndEvent_OrderShipped", 60);
        }

        // (2) close and reopen
        opened = { ...opened, ...(await L3.reopen(ctx, L2)) };
        const reopened = {
            offer: await offerVisible(opened.frames),
            shapes: await L3.shapeCount(opened.frames),
            checkLabel: await L2.labelOnCanvas(opened.frames, "Task_CheckOrder"),
        };
        reopened.drag = await L3.laterDrag(ctx, L2, opened, "EndEvent_OrderShipped", -40);
        rows.push({
            attempt,
            quickPickShown: qp.visible,
            validDrawnInDom: drawn !== null,
            offerAfterValid,
            button,
            reopened,
        });
        await ctx.probe("executeCommand", { command: "notifications.clearAll", args: [] });
    }
    return { rows };
}
