// Item 3 of the third run: Ctrl+Z with a co-editor. Our drag of Task_ShipOrder,
// the co-editor's rename of Task_CheckOrder, our label edit of
// StartEvent_OrderReceived; then, with the canvas focused, Ctrl+Z three times,
// Ctrl+Shift+Z once and Ctrl+Y once. After each key: which change each copy
// (room, document, canvas) holds, the document change's reason, our syncs and
// what our page saw of the key.
//   variant "designiq": the co-editor is the scripted designIQ peer, on designiq:
//   variant "texteditor": the co-editor is a second VS Code editor (the default
//     text editor) on the same local file document, typed into; no designIQ
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";

const FILE_PATH = "/tmp/rc/workspace/undo3.bpmn";
const FILE_URI = `file://${FILE_PATH}`;
// the page samples the start event's external label (our label edit) and the moved task each frame
const WATCH = { nameId: "StartEvent_OrderReceived_label", moveId: "Task_ShipOrder" };
const KEYS = ["Control+Z", "Control+Z", "Control+Z", "Control+Shift+Z", "Control+Y"];

function stateOf(text, L2) {
    if (typeof text !== "string") return null;
    return {
        shipY: L2.boundsIn(text, "Task_ShipOrder")?.y ?? null,
        check: L2.nameIn(text, "Task_CheckOrder"),
        start: L2.nameIn(text, "StartEvent_OrderReceived"),
    };
}

async function canvasOf(frames, L2) {
    const ship = await L2.centerOf(frames, "Task_ShipOrder").catch(() => null);
    return {
        shipCenterY: ship ? Math.round(ship.y) : null,
        check: (await L2.labelOnCanvas(frames, "Task_CheckOrder"))?.replace(/\s+/g, " ") ?? null,
        start:
            (await L2.labelOnCanvas(frames, "StartEvent_OrderReceived_label"))?.replace(
                /\s+/g,
                " ",
            ) ?? null,
    };
}

async function openFileEditors(ctx, L2, L3) {
    const { lib, common } = await L2.libs();
    await ctx.probe("closeAll");
    // side by side, our page is too narrow at 1400 px: the properties panel covers the shapes
    await ctx.app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0]?.setContentSize(1900, 1000),
    );
    await ctx.probe("executeCommand", { command: "workbench.action.closeSidebar", args: [] });
    mkdirSync("/tmp/rc/workspace", { recursive: true });
    writeFileSync(FILE_PATH, readFileSync(L2.ORIGINAL, "utf8"));
    await lib.delay(500);
    await ctx.probe("hookWebviews");
    await ctx.probe("events", { clear: true });
    await ctx.probe("executeCommand", {
        command: "vscode.openWith",
        args: [{ $uri: FILE_URI }, "bpmn-modeler.bpmn"],
    });
    await lib.waitForWebview(ctx.page);
    await ctx.probe("openTextBeside", { uri: FILE_URI });
    await lib.delay(1500);
    // the side-by-side layout resizes our page; find it after the split
    const frames = await lib.waitForWebview(ctx.page);
    const watch = WATCH;
    await lib.instrument(frames, watch);
    ctx.state.watch = watch;
    await common.settle(ctx, lib, frames, { quietMs: 800 });
    await L3.installKeyLog(frames);
    // fit the diagram into the narrower canvas, then the shapes the steps hit must not sit under the properties panel
    const fit = await frames.inner
        .getByRole("button", { name: "Fit diagram to view" })
        .boundingBox();
    if (fit) {
        await ctx.page.mouse.click(fit.x + fit.width / 2, fit.y + fit.height / 2);
        await lib.delay(600);
        await common.settle(ctx, lib, frames, { quietMs: 600 });
    }
    for (const id of ["Task_ShipOrder", "StartEvent_OrderReceived"]) {
        const hit = await L2.hitAt(frames, await L2.centerOf(frames, id));
        if (hit.elementId !== id)
            throw new Error(`${id} is covered by ${hit.tag}.${hit.className} ${hit.elementId}`);
    }
    return { lib, common, frames };
}

export default async function undo3(
    ctx,
    { tries = 5, variant = "designiq", shots = false, typedPrefix = "TypedRename" } = {},
) {
    const L2 = await import(`./lib2.mjs?t=${Date.now()}`);
    const L3 = await import(`./lib3.mjs?t=${Date.now()}`);
    const page = ctx.page;
    const rows = [];
    for (let attempt = 1; attempt <= tries; attempt++) {
        const mark = L2.logMark(ctx);
        let lib;
        let common;
        let frames;
        let peer = null;
        let docText;
        if (variant === "designiq") {
            ({ lib, common, frames, peer } = await L2.freshOpen(ctx, { watch: WATCH }));
            await L3.installKeyLog(frames);
            docText = async () =>
                (await ctx.probe("documents", { scheme: "designiq" })).find((d) =>
                    d.uri.endsWith(ctx.state.file),
                )?.text;
        } else {
            ({ lib, common, frames } = await openFileEditors(ctx, L2, L3));
            docText = async () =>
                (await ctx.probe("documents", { scheme: "file" })).find((d) => d.uri === FILE_URI)
                    ?.text;
        }
        const snapshot = async () => ({
            room: peer ? stateOf(peer.text(), L2) : null,
            document: stateOf(await docText(), L2),
            canvas: await canvasOf(frames, L2),
        });
        const steps = [];
        const record = async (label, collected, t0, extra = {}) => {
            const keys = await L3.drainKeyLog(frames);
            steps.push({
                step: label,
                ...(await snapshot()),
                docChanges: collected.events
                    .filter((e) => e.kind === "change")
                    .map(
                        (e) =>
                            `${Math.round(e.t - t0)} reason=${e.reason ?? "-"} ${e.changes.map((c) => `@${c.offset}-${c.rangeLength}+${c.textLength}`).join(" ")}`,
                    ),
                syncs: L2.messagesOf(collected, "SyncDocumentCommand").map(
                    (m) => `${Math.round(m.t - t0)} r${m.rev}`,
                ),
                hostToWebview: collected.messages
                    .filter((m) => m.dir === "host->webview")
                    .map((m) => `${Math.round(m.t - t0)} ${m.type}`),
                saves: collected.events.filter((e) => e.kind === "didSave").length,
                // the first canvas sample of the moved shape after the key, before or after our page got the host's re-render
                canvasSamples: collected.canvas
                    .slice(0, 4)
                    .map(
                        (c) =>
                            `${Math.round(c.t - t0)} ${c.name}|${(c.transform ?? "").replace(/matrix\(1 0 0 1 /, "").replace(")", "")}`,
                    ),
                firstFileQueryMs: (() => {
                    const query = collected.inbound.find((m) => m.type === "BpmnFileQuery");
                    return query ? Math.round(query.t - t0) : null;
                })(),
                keys: keys.map(
                    (k) =>
                        `${k.phase} ${k.shift ? "S+" : ""}${k.key}${k.target ? ` target=${k.target} active=${k.active}` : ""}${k.preventedBeforeVsCode !== undefined ? ` preventedBeforeVsCode=${k.preventedBeforeVsCode}` : ""}`,
                ),
                errors: collected.errors.map((e) => e.text.split("\n")[0].slice(0, 120)),
                ...extra,
            });
        };

        steps.push({ step: "open", ...(await snapshot()) });
        // 1. our drag
        let t0 = ctx.now();
        await L2.dragFromCenter(page, frames, "Task_ShipOrder", { dx: 0, dy: 40 });
        await record("our drag", await common.settle(ctx, lib, frames, { quietMs: 1200 }), t0);

        // 2. the co-editor's rename
        // typed without spaces by default: the text editor puts an undo stop before each typed space
        const coName =
            variant === "designiq" ? `Peer rename ${attempt}` : `${typedPrefix}${attempt}`;
        t0 = ctx.now();
        if (variant === "designiq") {
            peer.write(common.renameIn(peer.text(), "Task_CheckOrder", coName));
        } else {
            await ctx.probe("selectText", { uri: FILE_URI, find: "Check order" });
            await ctx.probe("executeCommand", {
                command: "workbench.action.focusSecondEditorGroup",
                args: [],
            });
            await lib.delay(200);
            await page.keyboard.type(coName, { delay: 20 });
        }
        await record(
            "co-editor rename",
            await common.settle(ctx, lib, frames, { quietMs: 1500 }),
            t0,
        );

        // 3. our label edit
        if (variant === "texteditor") {
            // a click into the webview alone leaves the keyboard in the text editor
            await ctx.probe("executeCommand", {
                command: "workbench.action.focusFirstEditorGroup",
                args: [],
            });
            await lib.delay(300);
            await L2.clickEmptyCanvas(page, frames);
        }
        t0 = ctx.now();
        const ourLabel = `Received ${attempt}`;
        const gesture = await L2.editLabel(page, frames, "StartEvent_OrderReceived", ourLabel);
        await record(
            "our label edit",
            await common.settle(ctx, lib, frames, { quietMs: 1500 }),
            t0,
            { labelEditorOpened: gesture.opened, typedInLabelEditor: gesture.typedText },
        );
        if (!(await docText())?.includes("<bpmn:definitions"))
            throw new Error("the label edit's keys went elsewhere: the document lost its XML");
        if (shots && attempt === 1)
            await page.screenshot({ path: `/rc/out/undo3-${variant}-before-undo.png` });

        // 4. the keys, with the canvas focused
        await L2.clickEmptyCanvas(page, frames);
        await L3.drainKeyLog(frames);
        for (const key of KEYS) {
            t0 = ctx.now();
            await page.keyboard.press(key);
            await record(key, await common.settle(ctx, lib, frames, { quietMs: 1200 }), t0);
        }
        if (shots && attempt === 1)
            await page.screenshot({ path: `/rc/out/undo3-${variant}-end.png` });
        const logs = L2.logSince(ctx, mark, { all: true });
        rows.push({
            attempt,
            variant,
            steps,
            undoHandledBy: logs.renderer
                .filter((line) => /Command '(undo|redo)' was handled by/.test(line))
                .map((line) => line.slice(24, 200)),
            ourLogErrors: logs.ours
                .filter((line) => /\[(error|warning)\]/.test(line))
                .map((line) => line.slice(24, 220)),
        });
    }
    if (variant === "texteditor") {
        await ctx.probe("closeAll");
        await ctx.app.evaluate(({ BrowserWindow }) =>
            BrowserWindow.getAllWindows()[0]?.setContentSize(1400, 900),
        );
    }
    return { rows };
}
