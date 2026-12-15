import { describe, expect, it, vi } from "vitest";

import { createTestHost, FakeEditorHandle, holdNext } from "../../testing";
import { DocumentSyncOutcome, EditedElement } from "../domain/documentWrite";
import { CrossingEditDocumentRules, MergedTextVerdict } from "../port/CrossingEditDocumentRules";
import { EditorDocumentSync, PageEditOrigin } from "./EditorDocumentSync";

const PATH = "/work/order.bpmn";
const OPENED = "<a>\n  <b/>\n  <c/>\n  <d/>\n  <e/>\n</a>\n";
const PEER = OPENED.replace("<b/>", '<b name="peer"/>');
const OURS = OPENED.replace("<d/>", '<d name="ours"/>');
const BOTH = PEER.replace("<d/>", '<d name="ours"/>');
/** The page's first sync after it imported the opened text. */
const FIRST: PageEditOrigin = { via: "sync", baseContent: OPENED };

/** Names an edited line by its tag, and admits what it is told to. */
class RecordingRules implements CrossingEditDocumentRules {
    verdict: MergedTextVerdict = "admitted";
    readonly admitted: Array<{ merged: string; ours: string; theirs: string }> = [];

    async admitMerged(
        merged: string,
        sides: { ours: string; theirs: string },
    ): Promise<MergedTextVerdict> {
        this.admitted.push({ merged, ...sides });
        return this.verdict;
    }

    elementsEditedBetween(base: string, edited: string): EditedElement[] {
        const baseLines = new Set(base.split("\n"));
        return edited
            .split("\n")
            .filter((line) => !baseLines.has(line))
            .map((line) => ({ elementId: /<(\w+)/.exec(line)?.[1] ?? line }));
    }
}

function openWithMerge(content = OPENED) {
    const host = createTestHost();
    const rules = new RecordingRules();
    const sync = new EditorDocumentSync(host.store, host.documents, rules);
    const editor = host.openEditor(PATH, content);
    sync.register(editor.id);
    sync.read(editor.id, false);
    return { host, rules, sync, editor };
}

/** An outside change as the render participant takes it: the document changes, then the core reads it. */
function outsideChange(sync: EditorDocumentSync, editor: FakeEditorHandle, content: string): void {
    editor.content = content;
    sync.read(editor.id, true);
}

describe("merging a page sync that crossed an outside change", () => {
    it("writes an edit of another line merged at the current revision and advances the revision", async () => {
        const { host, sync, editor } = openWithMerge();
        outsideChange(sync, editor, PEER);

        const outcome = await sync.sync(editor.id, OURS, 0, FIRST);

        expect(outcome).toBe<DocumentSyncOutcome>("merged");
        expect(editor.content).toBe(BOTH);
        expect(host.store.currentHostDocumentRevision(editor.id)).toBe(2);
    });

    it.each<{ case: string; first: string; gate?: MergedTextVerdict; via?: "save" }>([
        { case: "a sync there it merged", first: OURS },
        {
            case: "a sync there it refused for the same lines",
            first: OPENED.replace("<b/>", '<b name="ours"/>'),
        },
        { case: "a sync there it refused by the gate", first: OURS, gate: "invalidMerge" },
        { case: "a save's flush there it merged", first: OURS, via: "save" },
        {
            case: "a save's flush there it refused for the same lines",
            first: OPENED.replace("<b/>", '<b name="ours"/>'),
            via: "save",
        },
    ])(
        "makes the page's next sync at a revision on the content of $case",
        async ({ first, gate, via = "sync" }) => {
            const { rules, sync, editor } = openWithMerge();
            outsideChange(sync, editor, PEER);
            if (gate) rules.verdict = gate;
            await sync.sync(editor.id, first, 0, { ...FIRST, via });
            rules.verdict = "admitted";
            const before = editor.content;

            const outcome = await sync.sync(
                editor.id,
                first.replace("<e/>", '<e name="next"/>'),
                0,
            );

            expect(outcome).toBe("merged");
            expect(editor.content).toBe(before.replace("<e/>", '<e name="next"/>'));
        },
    );

    it("merges a sync that carries its base however far and however large the document moved on", async () => {
        const large = `<!-- ${"x".repeat(9_000_000)} -->\n`;
        const { sync, editor } = openWithMerge();
        for (let revision = 0; revision < 20; revision++) {
            outsideChange(sync, editor, `${PEER}${large}<!-- ${revision} -->\n`);
        }

        const outcome = await sync.sync(editor.id, OURS, 0, FIRST);

        expect(outcome).toBe("merged");
        expect(editor.content === `${BOTH}${large}<!-- 19 -->\n`).toBe(true);
    });

    it("merges a second sync at the same stale revision on top of the first", async () => {
        const { sync, editor } = openWithMerge();
        outsideChange(sync, editor, PEER);
        await sync.sync(editor.id, OURS, 0, FIRST);

        const second = OURS.replace("<e/>", '<e name="ours too"/>');
        const outcome = await sync.sync(editor.id, second, 0);

        expect(outcome).toBe("merged");
        expect(editor.content).toBe(BOTH.replace("<e/>", '<e name="ours too"/>'));
    });

    it("finds a save flush of a merged sync already merged", async () => {
        const { host, sync, editor } = openWithMerge();
        outsideChange(sync, editor, PEER);
        await sync.sync(editor.id, OURS, 0, FIRST);
        const revision = host.store.currentHostDocumentRevision(editor.id);

        const outcome = await sync.sync(editor.id, OURS, 0, { via: "save" });

        expect(outcome).toBe("alreadyMerged");
        expect(editor.content).toBe(BOTH);
        expect(host.store.currentHostDocumentRevision(editor.id)).toBe(revision);
    });

    it("keeps the outside change of the same lines and names what the sync changed", async () => {
        const { rules, sync, editor } = openWithMerge();
        outsideChange(sync, editor, PEER);

        const outcome = await sync.sync(
            editor.id,
            OPENED.replace("<b/>", '<b name="ours"/>'),
            0,
            FIRST,
        );

        expect(outcome).toEqual({
            refusedMerge: "sameLines",
            editedElements: [{ elementId: "b" }],
        });
        expect(editor.content).toBe(PEER);
        expect(rules.admitted).toEqual([]);
    });

    it("refuses a merge past the line bound", async () => {
        const long = Array.from({ length: 1200 }, (_, index) => `<l${index}/>`).join("\n");
        const { sync, editor } = openWithMerge(long);
        outsideChange(sync, editor, long.replace("<l0/>", "<l0 peer/>"));

        const outcome = await sync.sync(editor.id, long.replace(/<l(\d+)\/>/g, "<m$1/>"), 0, FIRST);

        expect(outcome).toMatchObject({ refusedMerge: "lineBound" });
    });

    it.each<{ case: string; before: Array<{ revision: number; via: "sync" | "save" }> }>([
        { case: "carries none and follows no edit", before: [] },
        {
            case: "carries none and follows a sync at another revision",
            before: [{ revision: 1, via: "sync" }],
        },
        {
            case: "carries none and follows a save's flush at another revision",
            before: [{ revision: 1, via: "save" }],
        },
    ])("refuses a sync whose base is not known: it $case", async ({ before }) => {
        const { host, sync, editor } = openWithMerge();
        outsideChange(sync, editor, PEER);
        for (const { revision, via } of before) {
            await sync.sync(editor.id, PEER, revision, { via, baseContent: PEER });
        }
        outsideChange(sync, editor, `${editor.content}<!-- later -->\n`);
        const revision = host.store.currentHostDocumentRevision(editor.id);
        const document = editor.content;

        const outcome = await sync.sync(editor.id, OURS.replace("<e/>", '<e name="ours"/>'), 0);

        expect(outcome).toEqual({ refusedMerge: "noBase", editedElements: [] });
        expect(editor.content).toBe(document);
        expect(host.store.currentHostDocumentRevision(editor.id)).toBe(revision);
    });

    it("makes the page's next sync on a current sync whose write the host refused", async () => {
        const { sync, editor } = openWithMerge();
        editor.refusesWrites = true;
        const refused = OPENED.replace("<d/>", '<d name="refused"/>');
        expect(await sync.sync(editor.id, refused, 0, FIRST)).toBe("refused");
        editor.refusesWrites = false;
        outsideChange(sync, editor, PEER);

        const outcome = await sync.sync(editor.id, refused.replace("<e/>", '<e name="next"/>'), 0);

        expect(outcome).toBe("merged");
        expect(editor.content).toBe(PEER.replace("<e/>", '<e name="next"/>'));
    });

    it.each<MergedTextVerdict>(["invalidMerge", "unreadableDocument"])(
        "keeps the outside change where the gate answers %s",
        async (verdict) => {
            const { rules, sync, editor } = openWithMerge();
            rules.verdict = verdict;
            outsideChange(sync, editor, PEER);

            const outcome = await sync.sync(editor.id, OURS, 0, FIRST);

            expect(outcome).toEqual({
                refusedMerge: verdict,
                editedElements: [{ elementId: "d" }],
            });
            expect(rules.admitted).toEqual([{ merged: BOTH, ours: OURS, theirs: PEER }]);
            expect(editor.content).toBe(PEER);
        },
    );

    it("merges again when the document changed while the gate parsed, at the same revision", async () => {
        const { host, rules, sync, editor } = openWithMerge();
        outsideChange(sync, editor, PEER);
        const gate = holdNext(rules, "admitMerged");
        const later = PEER.replace("<c/>", '<c name="later"/>');

        const merging = sync.sync(editor.id, OURS, 0, FIRST);
        await gate.reached;
        editor.content = later;
        gate.release();

        expect(await merging).toBe("merged");
        expect(rules.admitted.map(({ theirs }) => theirs)).toEqual([PEER, later]);
        expect(editor.content).toBe(later.replace("<d/>", '<d name="ours"/>'));
        expect(host.store.currentHostDocumentRevision(editor.id)).toBe(2);
    });

    it("merges again when the revision moved while the gate parsed, though the text did not", async () => {
        const { host, rules, sync, editor } = openWithMerge();
        outsideChange(sync, editor, PEER);
        const gate = holdNext(rules, "admitMerged");

        const merging = sync.sync(editor.id, OURS, 0, FIRST);
        await gate.reached;
        host.store.markHostDocumentUpdated(editor.id);
        gate.release();

        expect(await merging).toBe("merged");
        expect(rules.admitted).toHaveLength(2);
        expect(host.store.currentHostDocumentRevision(editor.id)).toBe(3);
    });

    it("gives up on a document that keeps changing while the gate parses", async () => {
        const { rules, sync, editor } = openWithMerge();
        outsideChange(sync, editor, PEER);
        rules.admitMerged = async (merged, sides) => {
            rules.admitted.push({ merged, ...sides });
            editor.content = `${sides.theirs}<!-- ${rules.admitted.length} -->\n`;
            return "admitted";
        };

        const outcome = await sync.sync(editor.id, OURS, 0, FIRST);

        expect(outcome).toEqual({
            refusedMerge: "keptChanging",
            editedElements: [{ elementId: "d" }],
        });
        expect(rules.admitted).toHaveLength(3);
    });

    it("writes nothing into a session that replaced the one the sync came from", async () => {
        const { host, rules, sync, editor } = openWithMerge();
        outsideChange(sync, editor, PEER);
        const gate = holdNext(rules, "admitMerged");

        const merging = sync.sync(editor.id, OURS, 0, FIRST);
        await gate.reached;
        const reopened = host.openEditor(PATH, PEER);
        gate.release();

        expect(await merging).toBe("stale");
        expect(reopened.content).toBe(PEER);
    });

    it("leaves the revision to an outside change that landed while the merged text was written", async () => {
        const { host, sync, editor } = openWithMerge();
        outsideChange(sync, editor, PEER);
        const write = holdNext(editor, "writeContent");

        const merging = sync.sync(editor.id, OURS, 0, FIRST);
        await write.reached;
        host.store.markHostDocumentUpdated(editor.id);
        write.release();

        expect(await merging).toBe("merged");
        expect(host.store.currentHostDocumentRevision(editor.id)).toBe(2);
    });

    it("leaves the revision alone when the document holds another text after the merged write", async () => {
        const { host, sync, editor } = openWithMerge();
        outsideChange(sync, editor, PEER);
        const writeContent = editor.writeContent.bind(editor);
        vi.spyOn(editor, "writeContent").mockImplementationOnce(async (content) => {
            const outcome = await writeContent(content);
            editor.content = OPENED;
            return outcome;
        });

        expect(await sync.sync(editor.id, OURS, 0, FIRST)).toBe("merged");
        expect(host.store.currentHostDocumentRevision(editor.id)).toBe(1);
    });

    it("reports a merged write the host refused", async () => {
        const { sync, editor } = openWithMerge();
        outsideChange(sync, editor, PEER);
        editor.refusesWrites = true;

        expect(await sync.sync(editor.id, OURS, 0, FIRST)).toBe("refused");
        expect(editor.content).toBe(PEER);
    });
});

/** VS Code's order: the outside change's event reaches the core before the reply that refuses the write. */
function refuseWritesAfterOutsideChange(
    sync: EditorDocumentSync,
    editor: FakeEditorHandle,
    changeFor: (content: string) => string | undefined,
): void {
    editor.onDidChangeDocument(() => sync.read(editor.id, true));
    editor.changeDuringWrite = changeFor;
}

describe("a page sync whose write the host refused because an outside change landed during it", () => {
    it("writes an edit of another line merged at the document's new revision", async () => {
        const { host, sync, editor } = openWithMerge();
        refuseWritesAfterOutsideChange(sync, editor, (content) =>
            content === OURS ? PEER : undefined,
        );

        const outcome = await sync.sync(editor.id, OURS, 0, FIRST);

        expect(outcome).toBe<DocumentSyncOutcome>("merged");
        expect(editor.content).toBe(BOTH);
        expect(host.store.currentHostDocumentRevision(editor.id)).toBe(2);
        expect(host.notifier.logged("warning")).toEqual([]);
    });

    it("keeps the outside change of the same lines and names what the sync changed", async () => {
        const { sync, editor } = openWithMerge();
        const ours = OPENED.replace("<d/>", '<d name="ours"/>');
        const peer = OPENED.replace("<d/>", '<d name="peer"/>');
        refuseWritesAfterOutsideChange(sync, editor, () => peer);

        const outcome = await sync.sync(editor.id, ours, 0, FIRST);

        expect(outcome).toEqual({
            refusedMerge: "sameLines",
            editedElements: [{ elementId: "d" }],
        });
        expect(editor.content).toBe(peer);
    });

    it("gives up on a document that changes during every write, after three merges", async () => {
        const { host, rules, sync, editor } = openWithMerge();
        let changes = 0;
        refuseWritesAfterOutsideChange(sync, editor, () => {
            changes++;
            return editor.content.replace("<b", `<!-- ${changes} -->\n  <b`);
        });
        const writeContent = vi.spyOn(editor, "writeContent");

        const outcome = await sync.sync(editor.id, OURS, 0, FIRST);

        expect(outcome).toEqual({
            refusedMerge: "keptChanging",
            editedElements: [{ elementId: "d" }],
        });
        expect(writeContent).toHaveBeenCalledTimes(4);
        expect(rules.admitted).toHaveLength(3);
        expect(host.notifier.logged("info")).toHaveLength(4);
        expect(editor.content).not.toContain('name="ours"');
    });

    it("is answered stale without merge rules, and the document keeps the outside change", async () => {
        const host = createTestHost();
        const sync = new EditorDocumentSync(host.store, host.documents);
        const editor = host.openEditor(PATH, OPENED);
        sync.register(editor.id);
        sync.read(editor.id, false);
        refuseWritesAfterOutsideChange(sync, editor, () => PEER);

        expect(await sync.sync(editor.id, OURS, 0, FIRST)).toBe("stale");
        expect(editor.content).toBe(PEER);
    });
});

describe("a page sync that crossed an outside change, without merge rules", () => {
    it("is answered stale and writes nothing", async () => {
        const host = createTestHost();
        const sync = new EditorDocumentSync(host.store, host.documents);
        const editor = host.openEditor(PATH, OPENED);
        sync.register(editor.id);
        sync.read(editor.id, false);
        outsideChange(sync, editor, PEER);

        expect(await sync.sync(editor.id, OURS, 0, FIRST)).toBe("stale");
        expect(editor.content).toBe(PEER);
    });
});
