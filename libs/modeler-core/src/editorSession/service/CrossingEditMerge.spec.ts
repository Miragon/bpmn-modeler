import type {
    CrossingEditSides,
    MergedCrossingEdit,
    RoutePoint,
    RouteRelay,
} from "@miragon/bpmn-modeler-shared";
import type { FlowRouteLayoutPort } from "@miragon/bpmn-modeler-shared/crossingEdit";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createTestHost, FakeEditorHandle, holdNext, TestHost } from "../../testing";
import { DocumentSyncOutcome, EditedElement } from "../domain/documentWrite";
import { CrossingEditDocumentRules, MergedTextVerdict } from "../port/CrossingEditDocumentRules";
import { EditorDocumentSync } from "./EditorDocumentSync";

const PATH = "/work/order.bpmn";
const OPENED = "<a>\n  <b/>\n  <c/>\n  <d/>\n  <e/>\n</a>\n";
const PEER = OPENED.replace("<b/>", '<b name="peer"/>');
const OURS = OPENED.replace("<d/>", '<d name="ours"/>');
const BOTH = PEER.replace("<d/>", '<d name="ours"/>');
/** The page's first sync after it imported the opened text. */
const FIRST = OPENED;

/** Names an edited line by its tag, and admits what it is told to. */
class RecordingRules implements CrossingEditDocumentRules {
    verdict: MergedTextVerdict = "admitted";
    readonly admitted: Array<{ merged: string } & CrossingEditSides> = [];
    readonly routesNotDerived: Array<readonly string[]> = [];
    readonly routesDerived: Array<readonly string[]> = [];

    async admitMerged(
        { text: merged, routesNotDerived, routesDerived }: MergedCrossingEdit,
        sides: CrossingEditSides,
    ): Promise<MergedTextVerdict> {
        this.admitted.push({ merged, ...sides });
        this.routesNotDerived.push(routesNotDerived);
        this.routesDerived.push(routesDerived);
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

/** Lays a crossed route as `route`, and a move alone on the base route as `alone` lays it. */
class RecordingLayout implements FlowRouteLayoutPort {
    readonly relays: RouteRelay[] = [];

    constructor(
        private readonly route: readonly RoutePoint[] | undefined,
        private readonly alone: (relay: RouteRelay) => readonly RoutePoint[] | undefined = () =>
            undefined,
    ) {}

    relaidRoute(relay: RouteRelay): readonly RoutePoint[] | undefined {
        this.relays.push(relay);
        const alone = JSON.stringify(relay.keptRoute) === JSON.stringify(relay.baseRoute);
        return alone ? this.alone(relay) : this.route;
    }
}

function openWithMerge(content = OPENED, routes?: FlowRouteLayoutPort) {
    const host = createTestHost();
    const rules = new RecordingRules();
    const sync = new EditorDocumentSync(host.store, host.documents, {
        rules,
        routes,
        logger: host.notifier,
    });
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

const mergesLogged = (host: TestHost) =>
    host.notifier.logged("info").filter((line) => line.includes("crossing merge took"));
const refusedWritesLogged = (host: TestHost) =>
    host.notifier.logged("info").filter((line) => line.includes("the editor refused a write"));

describe("merging a page sync that crossed an outside change", () => {
    it("writes an edit of another line merged at the current revision and advances the revision", async () => {
        const { host, sync, editor } = openWithMerge();
        outsideChange(sync, editor, PEER);

        const outcome = await sync.sync(editor.id, OURS, 0, FIRST);

        expect(outcome).toBe<DocumentSyncOutcome>("merged");
        expect(editor.content).toBe(BOTH);
        expect(host.store.currentHostDocumentRevision(editor.id)).toBe(2);
    });

    it.each<{ case: string; first: string; gate?: MergedTextVerdict }>([
        { case: "a sync there it merged", first: OURS },
        {
            case: "a sync there it refused for the same lines",
            first: OPENED.replace("<b/>", '<b name="ours"/>'),
        },
        { case: "a sync there it refused by the gate", first: OURS, gate: "invalidMerge" },
    ])(
        "makes the page's next sync at a revision on the content of $case",
        async ({ first, gate }) => {
            const { rules, sync, editor } = openWithMerge();
            outsideChange(sync, editor, PEER);
            if (gate) rules.verdict = gate;
            await sync.sync(editor.id, first, 0, FIRST);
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

        const outcome = await sync.sync(editor.id, OURS, 0);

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

    it.each<{ case: string; before: number[] }>([
        { case: "carries none and follows no edit", before: [] },
        { case: "carries none and follows an edit at another revision", before: [1] },
    ])("refuses a sync whose base is not known: it $case", async ({ before }) => {
        const { host, sync, editor } = openWithMerge();
        outsideChange(sync, editor, PEER);
        for (const revision of before) await sync.sync(editor.id, PEER, revision, PEER);
        outsideChange(sync, editor, `${editor.content}<!-- later -->\n`);
        const revision = host.store.currentHostDocumentRevision(editor.id);
        const document = editor.content;

        const outcome = await sync.sync(editor.id, OURS.replace("<e/>", '<e name="ours"/>'), 0);

        expect(outcome).toEqual({ refusedMerge: "noBase", editedElements: [] });
        expect(editor.content).toBe(document);
        expect(host.store.currentHostDocumentRevision(editor.id)).toBe(revision);
    });

    it("never takes a current sync whose write the host refused as the base", async () => {
        const { sync, editor } = openWithMerge();
        editor.refusesWrites = true;
        const refused = OPENED.replace("<d/>", '<d name="refused"/>');
        expect(await sync.sync(editor.id, refused, 0, FIRST)).toBe("refused");
        editor.refusesWrites = false;
        outsideChange(sync, editor, PEER);

        const outcome = await sync.sync(editor.id, refused.replace("<e/>", '<e name="next"/>'), 0);

        expect(outcome).toBe("merged");
        expect(editor.content).toBe(
            PEER.replace("<d/>", '<d name="refused"/>').replace("<e/>", '<e name="next"/>'),
        );
    });

    it.each<MergedTextVerdict>(["invalidMerge", "sameProperty", "unreadableDocument"])(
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
            expect(rules.admitted).toEqual([
                { merged: BOTH, base: OPENED, ours: OURS, theirs: PEER },
            ]);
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
        rules.admitMerged = async ({ text: merged }, sides) => {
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
        expect(refusedWritesLogged(host)).toHaveLength(4);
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

const shapes = (source: number, target: number) => `<bpmn:definitions>
  <bpmn:process id="Process_1">
    <bpmn:task id="Task_A" />
    <bpmn:task id="Task_B" />
    <bpmn:sequenceFlow id="Flow_1" sourceRef="Task_A" targetRef="Task_B" />
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_1">
    <bpmndi:BPMNPlane id="BPMNPlane_1" bpmnElement="Process_1">
      <bpmndi:BPMNShape id="Task_A_di" bpmnElement="Task_A">
        <dc:Bounds x="100" y="${source}" width="100" height="80" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_B_di" bpmnElement="Task_B">
        <dc:Bounds x="300" y="${target}" width="100" height="80" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNEdge id="Flow_1_di" bpmnElement="Flow_1">
ROUTE
      </bpmndi:BPMNEdge>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>
`;

const drawn = (source: number, target: number, ...route: [number, number][]) =>
    shapes(source, target).replace(
        "ROUTE",
        route.map(([x, y]) => `        <di:waypoint x="${x}" y="${y}" />`).join("\n"),
    );

const ROUTE_OPENED = drawn(100, 100, [200, 140], [300, 140]);
// The page moved Task_A down 80, the peer Task_B up 80; bpmn-js re-laid Flow_1 on each.
const MOVED_SOURCE: [number, number][] = [
    [200, 220],
    [250, 220],
    [250, 140],
    [300, 140],
];
const MOVED_TARGET: [number, number][] = [
    [200, 140],
    [250, 140],
    [250, 60],
    [300, 60],
];
const ROUTE_OURS = drawn(180, 100, ...MOVED_SOURCE);
const ROUTE_PEER = drawn(100, 20, ...MOVED_TARGET);
const points = (route: [number, number][]) => route.map(([x, y]) => ({ x, y }));
const LAID: [number, number][] = [
    [200, 220],
    [250, 220],
    [250, 60],
    [300, 60],
];

describe("merging a page sync that crossed an outside change, with a route layout", () => {
    it("hands the gate the route the layout laid for a flow both sides re-drew", async () => {
        const layout = new RecordingLayout(points(LAID), (relay) =>
            points(relay.source.movedBy ? MOVED_SOURCE : MOVED_TARGET),
        );
        const { rules, sync, editor } = openWithMerge(ROUTE_OPENED, layout);
        outsideChange(sync, editor, ROUTE_PEER);

        const outcome = await sync.sync(editor.id, ROUTE_OURS, 0, ROUTE_OPENED);

        expect(outcome).toBe("merged");
        expect(layout.relays.map((relay) => relay.flowId)).toEqual(["Flow_1", "Flow_1", "Flow_1"]);
        expect(rules.routesNotDerived).toEqual([[]]);
        expect(rules.routesDerived).toEqual([["Flow_1"]]);
        expect(editor.content).toBe(drawn(180, 20, ...LAID));
    });

    it("names the flow the layout could not lay to the gate", async () => {
        const { rules, sync, editor } = openWithMerge(ROUTE_OPENED, new RecordingLayout(undefined));
        outsideChange(sync, editor, ROUTE_PEER);
        rules.verdict = "invalidMerge";

        const outcome = await sync.sync(editor.id, ROUTE_OURS, 0, ROUTE_OPENED);

        expect(outcome).toMatchObject({ refusedMerge: "invalidMerge" });
        expect(rules.routesNotDerived).toEqual([["Flow_1"]]);
        expect(editor.content).toBe(ROUTE_PEER);
    });

    it("merges the routes by line without a layout", async () => {
        const { rules, sync, editor } = openWithMerge(ROUTE_OPENED);
        outsideChange(sync, editor, ROUTE_PEER);

        await sync.sync(editor.id, ROUTE_OURS, 0, ROUTE_OPENED);

        expect(rules.routesNotDerived).toEqual([[]]);
        expect(rules.routesDerived).toEqual([[]]);
        expect(rules.admitted[0]?.merged).not.toBe(drawn(180, 20, ...LAID));
    });
});

const SCRIPTED = `<definitions id="Definitions_1">
  <process id="Process_1">
    <task id="Task_A" name="a" />
    <scriptTask id="Task_S">
      <script>x</script>
    </scriptTask>
    <task id="Task_C" />
    <task id="Task_D" />
  </process>
</definitions>
`;
function withScript(text: string, script: string): string {
    const start = text.indexOf("<script>") + "<script>".length;
    return text.slice(0, start) + script + text.slice(text.indexOf("</script>", start));
}
const named = (text: string, id: string, name: string) =>
    text.replace(
        new RegExp(`<task id="${id}"( name="[^"]*")? />`),
        `<task id="${id}" name="${name}" />`,
    );
/** A peer renamed Task_A. */
const RENAMED = named(SCRIPTED, "Task_A", "peer");
/** The page's sync of a script-tab keystroke and a canvas edit, made on the opened text. */
const FIRST_KEYSTROKE = named(withScript(SCRIPTED, "x1"), "Task_C", "ours");

/**
 * The page synced its first keystroke, imported the peer's rename before the
 * core merged that sync with it, and synced the next keystroke on the rename.
 */
async function secondKeystrokeOnThePeersText(
    between?: (text: string) => string,
    gate: MergedTextVerdict = "admitted",
) {
    const opened = openWithMerge(SCRIPTED);
    const { rules, sync, editor } = opened;
    outsideChange(sync, editor, RENAMED);
    expect(await sync.sync(editor.id, FIRST_KEYSTROKE, 0, SCRIPTED)).toBe("merged");
    if (between) outsideChange(sync, editor, between(editor.content));
    rules.verdict = gate;
    const outcome = await sync.sync(editor.id, withScript(RENAMED, "x12"), 1, RENAMED);
    return { ...opened, outcome };
}

describe("a page sync made on the outside change its own earlier sync was merged with", () => {
    it("lets the page's newer script win over its own merged one and keeps the rest of that one", async () => {
        const { outcome, editor } = await secondKeystrokeOnThePeersText();

        expect(outcome).toBe("merged");
        expect(editor.content).toBe(named(withScript(RENAMED, "x12"), "Task_C", "ours"));
    });

    it("merges over a peer's change of another element that landed after its own merge", async () => {
        const { outcome, editor } = await secondKeystrokeOnThePeersText((text) =>
            named(text, "Task_D", "later"),
        );

        expect(outcome).toBe("merged");
        expect(editor.content).toBe(
            named(named(withScript(RENAMED, "x12"), "Task_C", "ours"), "Task_D", "later"),
        );
    });

    it("keeps a peer's change of the script that landed after its own merge", async () => {
        const { outcome, editor } = await secondKeystrokeOnThePeersText((text) =>
            withScript(text, "peer"),
        );

        expect(outcome).toMatchObject({ refusedMerge: "sameLines" });
        expect(editor.content).toBe(named(withScript(RENAMED, "peer"), "Task_C", "ours"));
    });

    it("keeps a peer's change of the script that its own sync was not merged with", async () => {
        const { sync, editor } = openWithMerge(SCRIPTED);
        outsideChange(sync, editor, RENAMED);
        const peerScript = withScript(RENAMED, "peer");
        outsideChange(sync, editor, peerScript);
        expect(await sync.sync(editor.id, FIRST_KEYSTROKE, 0, SCRIPTED)).toMatchObject({
            partRefused: "sameLines",
        });

        const outcome = await sync.sync(editor.id, withScript(RENAMED, "x12"), 1, RENAMED);

        expect(outcome).toMatchObject({ refusedMerge: "sameLines" });
        expect(editor.content).toBe(named(peerScript, "Task_C", "ours"));
    });

    it("hands the gate the merge over its own edit against the text the edit was made on, then the one into the change since", async () => {
        const { rules, editor } = await secondKeystrokeOnThePeersText((text) =>
            named(text, "Task_D", "later"),
        );
        const own = named(withScript(RENAMED, "x1"), "Task_C", "ours");
        const overOwn = named(withScript(RENAMED, "x12"), "Task_C", "ours");

        expect(rules.admitted.slice(1)).toEqual([
            {
                merged: overOwn,
                base: RENAMED,
                ours: withScript(RENAMED, "x12"),
                theirs: own,
            },
            {
                merged: editor.content,
                base: own,
                ours: overOwn,
                theirs: named(own, "Task_D", "later"),
            },
        ]);
    });

    it("keeps the document and names the first refusal where the gate refuses the merge over its own edit", async () => {
        const { outcome, editor } = await secondKeystrokeOnThePeersText(undefined, "sameProperty");

        expect(outcome).toEqual({
            refusedMerge: "sameLines",
            editedElements: [{ elementId: "script" }],
        });
        expect(editor.content).toBe(named(withScript(RENAMED, "x1"), "Task_C", "ours"));
    });

    it("merges over each of its own merges since the text it was made on", async () => {
        const { sync, editor } = openWithMerge(SCRIPTED);
        outsideChange(sync, editor, RENAMED);
        expect(await sync.sync(editor.id, FIRST_KEYSTROKE, 0, SCRIPTED)).toBe("merged");
        const again = named(withScript(SCRIPTED, "x1"), "Task_C", "ours again");
        expect(await sync.sync(editor.id, again, 0)).toBe("merged");

        const outcome = await sync.sync(editor.id, withScript(RENAMED, "x12"), 1, RENAMED);

        expect(outcome).toBe("merged");
        expect(editor.content).toBe(named(withScript(RENAMED, "x12"), "Task_C", "ours again"));
    });

    it("merges its next edit on the text it made that edit on", async () => {
        const { sync, editor } = await secondKeystrokeOnThePeersText();

        const outcome = await sync.sync(editor.id, withScript(RENAMED, "x123"), 1);

        expect(outcome).toBe("merged");
        expect(editor.content).toBe(named(withScript(RENAMED, "x123"), "Task_C", "ours"));
    });

    it("merges no edit over its own merged one where an outside change landed while that was written", async () => {
        const { host, sync, editor } = openWithMerge(SCRIPTED);
        outsideChange(sync, editor, RENAMED);
        const write = holdNext(editor, "writeContent");
        const merging = sync.sync(editor.id, FIRST_KEYSTROKE, 0, SCRIPTED);
        await write.reached;
        host.store.markHostDocumentUpdated(editor.id);
        write.release();
        expect(await merging).toBe("merged");

        const outcome = await sync.sync(editor.id, withScript(RENAMED, "x12"), 1, RENAMED);

        expect(outcome).toMatchObject({ refusedMerge: "sameLines" });
    });
});

const process = (tasks: Readonly<Record<string, string>>) =>
    [
        '<definitions id="Definitions_1">',
        '  <process id="Process_1">',
        ...Object.entries(tasks).map(([id, name]) => `    <task id="${id}" name="${name}" />`),
        "  </process>",
        "</definitions>",
        "",
    ].join("\n");
const TASKS = { A: "a", B: "b", C: "c" };

describe("merging a page sync of several edits one of which clashes", () => {
    function openTasks(tasks: Readonly<Record<string, string>> = TASKS) {
        const opened = openWithMerge(process(tasks));
        opened.rules.elementsEditedBetween = (base, edited) =>
            edited
                .split("\n")
                .filter((line) => !base.split("\n").includes(line))
                .map((line) => ({ elementId: /id="(\w+)"/.exec(line)![1] }));
        return opened;
    }

    it("writes the rest at the current revision and names only the clashing edit", async () => {
        const { host, sync, editor } = openTasks();
        outsideChange(sync, editor, process({ ...TASKS, A: "peer" }));

        const outcome = await sync.sync(
            editor.id,
            process({ A: "ours", B: "ours", C: "ours" }),
            0,
            process(TASKS),
        );

        expect(outcome).toEqual({ partRefused: "sameLines", editedElements: [{ elementId: "A" }] });
        expect(editor.content).toBe(process({ A: "peer", B: "ours", C: "ours" }));
        expect(host.store.currentHostDocumentRevision(editor.id)).toBe(2);
    });

    it("does not bring the dropped edit back with the page's next one", async () => {
        const { sync, editor } = openTasks();
        outsideChange(sync, editor, process({ ...TASKS, A: "peer" }));
        await sync.sync(editor.id, process({ ...TASKS, A: "ours", B: "ours" }), 0, process(TASKS));

        const outcome = await sync.sync(
            editor.id,
            process({ A: "ours", B: "ours", C: "next" }),
            0,
            process(TASKS),
        );

        expect(outcome).toBe("merged");
        expect(editor.content).toBe(process({ A: "peer", B: "ours", C: "next" }));
    });

    it("writes nothing and names only the clashing edit where the document holds the rest", async () => {
        const { host, sync, editor } = openTasks();
        const theirs = process({ ...TASKS, A: "peer", B: "both" });
        outsideChange(sync, editor, theirs);

        const outcome = await sync.sync(
            editor.id,
            process({ ...TASKS, A: "ours", B: "both" }),
            0,
            process(TASKS),
        );

        expect(outcome).toEqual({
            refusedMerge: "sameLines",
            editedElements: [{ elementId: "A" }],
        });
        expect(editor.content).toBe(theirs);
        expect(host.store.currentHostDocumentRevision(editor.id)).toBe(1);
    });

    it("drops the edit the gate refuses alone and names its reason", async () => {
        const { rules, sync, editor } = openTasks();
        rules.admitMerged = async ({ text }) =>
            text.includes('name="broken"') ? "invalidMerge" : "admitted";
        const theirs = process({ ...TASKS, A: 'a" priority="1' });
        outsideChange(sync, editor, theirs);

        const outcome = await sync.sync(
            editor.id,
            process({ A: "broken", B: "ours", C: "c" }),
            0,
            process(TASKS),
        );

        expect(outcome).toEqual({
            partRefused: "invalidMerge",
            editedElements: [{ elementId: "A" }],
        });
        expect(editor.content).toBe(theirs.replace('name="b"', 'name="ours"'));
    });

    it("drops the whole sync where the gate refuses the rest", async () => {
        const { rules, sync, editor } = openTasks();
        rules.admitMerged = async ({ text }) =>
            text.match(/name="ours"/g)!.length > 1 ? "invalidMerge" : "admitted";
        const theirs = process({ ...TASKS, A: "peer" });
        outsideChange(sync, editor, theirs);

        const outcome = await sync.sync(
            editor.id,
            process({ A: "ours", B: "ours", C: "ours" }),
            0,
            process(TASKS),
        );

        expect(outcome).toEqual({
            refusedMerge: "sameLines",
            editedElements: [{ elementId: "A" }, { elementId: "B" }, { elementId: "C" }],
        });
        expect(editor.content).toBe(theirs);
    });
});

describe("the log line of a merge", () => {
    beforeEach(() => vi.useFakeTimers({ toFake: ["performance"] }));
    afterEach(() => vi.useRealTimers());

    const line = (ms: string, counts: string, document: string, outcome: string) =>
        `order.bpmn: crossing merge took ${ms} ms (${counts}, document ${document.length} characters): ${outcome}`;

    it("says what a merge cost, without the time its write took", async () => {
        const { host, rules, sync, editor } = openWithMerge();
        outsideChange(sync, editor, PEER);
        rules.admitMerged = async () => {
            vi.advanceTimersByTime(40);
            return "admitted";
        };
        const writeContent = editor.writeContent.bind(editor);
        vi.spyOn(editor, "writeContent").mockImplementationOnce((content) => {
            vi.advanceTimersByTime(500);
            return writeContent(content);
        });

        await sync.sync(editor.id, OURS, 0, FIRST);

        expect(mergesLogged(host)).toEqual([
            line("40.0", "attempts 1, units tried 0, gate runs 1", PEER, "merged"),
        ]);
    });

    it("counts each unit once and each gate run of an edit taken apart", async () => {
        const { host, rules, sync, editor } = openWithMerge(process(TASKS));
        rules.admitMerged = async ({ text }) =>
            text.includes('name="broken"') ? "invalidMerge" : "admitted";
        const theirs = process({ ...TASKS, A: 'a" priority="1', B: 'b" priority="1' });
        outsideChange(sync, editor, theirs);

        await sync.sync(editor.id, process({ A: "broken", B: "ours", C: "c" }), 0, process(TASKS));

        expect(mergesLogged(host)).toEqual([
            line(
                "0.0",
                "attempts 1, units tried 2, gate runs 4",
                theirs,
                "merged in part, dropped: invalidMerge",
            ),
        ]);
    });

    it("sums the attempts of a document that changed while the gate parsed", async () => {
        const { host, rules, sync, editor } = openWithMerge();
        outsideChange(sync, editor, PEER);
        const later = `${PEER}<!-- later -->\n`;
        rules.admitMerged = async () => {
            vi.advanceTimersByTime(10);
            editor.content = later;
            return "admitted";
        };

        await sync.sync(editor.id, OURS, 0, FIRST);

        expect(mergesLogged(host)).toEqual([
            line("20.0", "attempts 2, units tried 0, gate runs 2", later, "merged"),
        ]);
    });

    it("says why a merge was refused", async () => {
        const { host, sync, editor } = openWithMerge();
        outsideChange(sync, editor, PEER);

        await sync.sync(editor.id, OPENED.replace("<b/>", '<b name="ours"/>'), 0, FIRST);

        expect(mergesLogged(host)).toEqual([
            line("0.0", "attempts 1, units tried 0, gate runs 0", PEER, "refused: sameLines"),
        ]);
    });

    it("logs a merge whose write threw", async () => {
        const { host, sync, editor } = openWithMerge();
        outsideChange(sync, editor, PEER);
        vi.spyOn(editor, "writeContent").mockRejectedValueOnce(new Error("disk full"));

        await expect(sync.sync(editor.id, OURS, 0, FIRST)).rejects.toThrow("disk full");

        expect(mergesLogged(host)).toEqual([
            line("0.0", "attempts 1, units tried 0, gate runs 1", PEER, "failed"),
        ]);
    });

    it("logs none for a sync whose base is not known, as nothing was merged", async () => {
        const { host, sync, editor } = openWithMerge();
        outsideChange(sync, editor, PEER);

        await sync.sync(editor.id, OURS, 0);

        expect(mergesLogged(host)).toEqual([]);
    });
});
