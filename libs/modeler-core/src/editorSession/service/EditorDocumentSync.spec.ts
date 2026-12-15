import { describe, expect, it } from "vitest";

import { BpmnFileQuery, DmnFileQuery, FormFileQuery } from "@miragon/bpmn-modeler-shared";

import { BpmnDocument } from "../../kernel/domain/BpmnDocument";
import { newModelEnginePrompt } from "../../kernel/domain/newModelEngine";
import { BpmnModelerService } from "../../modeler/bpmn/service/BpmnModelerService";
import { DmnModelerService } from "../../modeler/dmn/service/DmnModelerService";
import { JsonFormTextEdits } from "../../modeler/form/adapter/out/JsonFormTextEdits";
import { FormModelerService } from "../../modeler/form/service/FormModelerService";
import { createTestHost, holdNext, TestHost } from "../../testing";
import { DocumentFlushService } from "./DocumentFlushService";
import { ModelerDocumentService } from "./EditorDocumentSync";
import { PendingEditsFlush } from "./PendingEditsFlush";

interface ModelerKind {
    readonly name: string;
    readonly path: string;
    readonly model: string;
    readonly restoredModel: string;
    /** A model a peer or another editor wrote. */
    readonly changedModel: string;
    readonly fileQuery: (BpmnFileQuery | DmnFileQuery | FormFileQuery)["type"];
    /** Whether the core posts an emptied document, so the page can show it read-only. */
    readonly postsEmptiedDocument: boolean;
    create(host: TestHost): ModelerDocumentService;
}

const KINDS: ModelerKind[] = [
    {
        name: "BPMN",
        path: "/work/diagram.bpmn",
        model: BpmnDocument.empty("c8", "8.8.0").xml,
        restoredModel: BpmnDocument.empty("c7", "7.22.0").xml,
        changedModel: BpmnDocument.empty("c8", "8.7.0").xml,
        fileQuery: "BpmnFileQuery",
        postsEmptiedDocument: true,
        create: (host) =>
            new BpmnModelerService(
                host.store,
                host.documents,
                host.picker,
                host.statusBar,
                host.notifier,
                host.settings,
            ),
    },
    {
        name: "DMN",
        path: "/work/decision.dmn",
        model: '<?xml version="1.0"?><definitions xmlns="https://www.omg.org/spec/DMN/20191111/MODEL/" id="d"/>',
        restoredModel:
            '<?xml version="1.0"?><definitions xmlns="https://www.omg.org/spec/DMN/20191111/MODEL/" id="restored"/>',
        changedModel:
            '<?xml version="1.0"?><definitions xmlns="https://www.omg.org/spec/DMN/20191111/MODEL/" id="changed"/>',
        fileQuery: "DmnFileQuery",
        postsEmptiedDocument: false,
        create: (host) => new DmnModelerService(host.store, host.documents, host.notifier),
    },
    {
        name: "Form",
        path: "/work/request.form",
        model: '{"components":[],"type":"default","id":"Form_Request"}',
        restoredModel: '{"components":[],"type":"default","id":"Form_Restored"}',
        changedModel: '{"components":[],"type":"default","id":"Form_Changed"}',
        fileQuery: "FormFileQuery",
        postsEmptiedDocument: false,
        create: (host) => {
            const pendingEdits = new PendingEditsFlush(
                host.store,
                new DocumentFlushService(host.store, host.notifier),
                host.notifier,
                host.droppedEdits,
            );
            const service = new FormModelerService(host.store, host.documents, host.notifier, {
                picker: host.picker,
                pendingEdits,
                textEdits: new JsonFormTextEdits(),
            });
            pendingEdits.serve(".form", service);
            return service;
        },
    },
];

function openEditor(kind: ModelerKind, content: string) {
    const host = createTestHost({ promptAnswers: { newModelEngine: "c8" } });
    const editor = host.openEditor(kind.path, content);
    const service = kind.create(host);
    service.registerSession(editor.id);
    return { host, editor, service };
}

interface DocumentHost {
    readonly name: string;
    /** Whether the host reports the core's own writes back as document changes. */
    readonly readsOwnWritesBack: boolean;
    /** The line break the host's buffer turns every written one into. */
    readonly lineBreak?: "\r\n";
}

const HOSTS: DocumentHost[] = [
    { name: "VS Code, which reads its own writes back", readsOwnWritesBack: true },
    {
        name: "VS Code on a CRLF document, which reads its own writes back in CRLF",
        readsOwnWritesBack: true,
        lineBreak: "\r\n",
    },
    { name: "IntelliJ, which does not", readsOwnWritesBack: false },
];

/**
 * Opens an editor whose document changes reach `display` as the render
 * participant routes them; `settled` waits for the displays a step started.
 */
function openEditorOn(documentHost: DocumentHost, kind: ModelerKind, content: string) {
    const opened = openEditor(kind, content);
    const { editor, service } = opened;
    const { lineBreak } = documentHost;
    if (lineBreak) {
        const writeContent = editor.writeContent.bind(editor);
        editor.writeContent = (content) => writeContent(content.replace(/\r\n|\r|\n/g, lineBreak));
    }
    // A synchronous initialisation fires its echo inside the display that writes it,
    // so the echo's display can start first: each display keeps the text it was for.
    const displays: { changedTo: string; rendered: Promise<boolean> }[] = [];
    if (documentHost.readsOwnWritesBack) {
        editor.onDidChangeDocument(() => {
            const changedTo = editor.content;
            displays.push({ changedTo, rendered: service.display(editor.id, true) });
        });
    }
    const settled = async <T>(step: Promise<T>): Promise<T> => {
        const result = await step;
        await Promise.all(displays.splice(0).map((display) => display.rendered));
        return result;
    };
    return {
        ...opened,
        settled,
        prompts: () => opened.host.picker.prompts.length,
        /** Plays an outside change, such as an undo, and answers whether its display rendered. */
        async changeFromOutside(changed: string): Promise<boolean> {
            editor.changeDocument(changed);
            if (!documentHost.readsOwnWritesBack) return settled(service.display(editor.id, true));
            const started = displays.find((display) => display.changedTo === changed);
            return settled(started?.rendered ?? Promise.resolve(false));
        },
    };
}

const withLf = (content: string) => content.replace(/\r\n?/g, "\n");

function fileContents(editor: ReturnType<TestHost["openEditor"]>, kind: ModelerKind): string[] {
    return editor
        .postedOfType<BpmnFileQuery | DmnFileQuery | FormFileQuery>(kind.fileQuery)
        .map((file) => file.content);
}

function lastFileRevision(
    editor: ReturnType<TestHost["openEditor"]>,
    kind: ModelerKind,
): number | undefined {
    return editor.postedOfType<BpmnFileQuery | DmnFileQuery | FormFileQuery>(kind.fileQuery).at(-1)
        ?.documentRevision;
}

/** The files the core posted after the model it read was emptied: the blank text for BPMN only. */
const afterEmptying = (kind: ModelerKind, ...before: string[]) =>
    kind.postsEmptiedDocument ? [...before, ""] : before;

describe.each(KINDS)("an emptied open $name document", (kind) => {
    it("writes, saves and asks nothing when an outside change empties the model it read", async () => {
        const { host, editor, service } = openEditor(kind, kind.model);
        await service.display(editor.id);

        editor.changeDocument("");
        const rendered = await service.display(editor.id, true);

        expect(rendered).toBe(kind.postsEmptiedDocument);
        expect(fileContents(editor, kind)).toEqual(afterEmptying(kind, kind.model));
        expect(lastFileRevision(editor, kind)).toBe(kind.postsEmptiedDocument ? 1 : 0);
        expect(editor.posted).toHaveLength(afterEmptying(kind, kind.model).length);
        expect(editor.content).toBe("");
        expect(editor.saveCount).toBe(0);
        expect(host.picker.prompts).toEqual([]);
        expect(host.notifier.errors).toEqual([]);
    });

    it("writes, saves and asks nothing when the page of a re-shown tab asks for the emptied file", async () => {
        const { host, editor, service } = openEditor(kind, kind.model);
        await service.display(editor.id);
        editor.page = "unloaded";
        editor.changeDocument("");
        await service.display(editor.id, true);
        editor.page = "shown";

        const rendered = await service.display(editor.id);

        expect(rendered).toBe(kind.postsEmptiedDocument);
        expect(fileContents(editor, kind)).toEqual(afterEmptying(kind, kind.model));
        expect(editor.posted).toHaveLength(afterEmptying(kind, kind.model).length);
        expect(editor.content).toBe("");
        expect(editor.saveCount).toBe(0);
        expect(host.picker.prompts).toEqual([]);
    });

    it("sends the restored text after an outside change emptied the model", async () => {
        const { editor, service } = openEditor(kind, kind.model);
        await service.display(editor.id);
        editor.changeDocument("");
        await service.display(editor.id, true);

        editor.changeDocument(kind.restoredModel);
        const rendered = await service.display(editor.id, true);

        expect(rendered).toBe(true);
        expect(fileContents(editor, kind)).toEqual([
            ...afterEmptying(kind, kind.model),
            kind.restoredModel,
        ]);
        expect(editor.content).toBe(kind.restoredModel);
        expect(editor.saveCount).toBe(0);
    });

    it.each(HOSTS)(
        "initialises the file again when the model it initialised itself is emptied, as by an undo ($name)",
        async (host) => {
            const { editor, service, settled, changeFromOutside } = openEditorOn(host, kind, "");
            await settled(service.display(editor.id));
            const initialized = editor.content;

            const rendered = await changeFromOutside("");

            expect(rendered).toBe(true);
            expect(editor.content.trim()).not.toBe("");
            expect(editor.saveCount).toBe(2);
            expect(fileContents(editor, kind).map(withLf)).toEqual(
                [initialized, editor.content].map(withLf),
            );
        },
    );

    it.each(HOSTS)(
        "leaves the document empty once the user edited the model it initialised itself ($name)",
        async (host) => {
            const { editor, service, settled, prompts, changeFromOutside } = openEditorOn(
                host,
                kind,
                "",
            );
            await settled(service.display(editor.id));
            const [file] = editor.postedOfType<BpmnFileQuery | DmnFileQuery | FormFileQuery>(
                kind.fileQuery,
            );
            const initialized = file.content;
            await settled(service.sync(editor.id, kind.restoredModel, file.documentRevision));

            const rendered = await changeFromOutside("");

            expect(rendered).toBe(kind.postsEmptiedDocument);
            expect(editor.content).toBe("");
            expect(editor.saveCount).toBe(1);
            expect(fileContents(editor, kind)).toEqual(afterEmptying(kind, initialized));
            expect(editor.posted).toHaveLength(afterEmptying(kind, initialized).length);
            expect(prompts()).toBe(kind.fileQuery === "BpmnFileQuery" ? 1 : 0);
        },
    );

    it.each(HOSTS)(
        "leaves the document empty when the user's undo steps back over its initialisation to empty, and edits again after the redo ($name)",
        async (host) => {
            const opened = openEditorOn(host, kind, "");
            const { editor, service, settled, prompts, changeFromOutside } = opened;
            await settled(service.display(editor.id));
            const [file] = editor.postedOfType<BpmnFileQuery | DmnFileQuery | FormFileQuery>(
                kind.fileQuery,
            );
            const initialized = editor.content;
            await settled(service.sync(editor.id, kind.restoredModel, file.documentRevision));

            await changeFromOutside(initialized);
            const rendered = await changeFromOutside("");
            const emptiedAt = opened.host.store.currentHostDocumentRevision(editor.id);

            expect(rendered).toBe(kind.postsEmptiedDocument);
            expect(editor.content).toBe("");
            expect(editor.saveCount).toBe(1);
            expect(prompts()).toBe(kind.fileQuery === "BpmnFileQuery" ? 1 : 0);
            expect(fileContents(editor, kind).map(withLf)).toEqual(
                afterEmptying(kind, file.content, initialized).map(withLf),
            );
            expect(lastFileRevision(editor, kind)).toBe(
                kind.postsEmptiedDocument ? emptiedAt : emptiedAt - 1,
            );

            await changeFromOutside(initialized);
            const redoneAt = opened.host.store.currentHostDocumentRevision(editor.id);
            const outcome = await settled(service.sync(editor.id, kind.changedModel, redoneAt));

            expect(withLf(fileContents(editor, kind).at(-1)!)).toBe(withLf(initialized));
            expect(outcome).toBe("applied");
            expect(withLf(editor.content)).toBe(withLf(kind.changedModel));
            expect(prompts()).toBe(kind.fileQuery === "BpmnFileQuery" ? 1 : 0);
        },
    );

    it("initialises an empty file again in a session opened anew", async () => {
        const { host, editor, service } = openEditor(kind, kind.model);
        await service.display(editor.id);
        editor.changeDocument("");
        await service.display(editor.id, true);
        const reopened = host.openEditor(kind.path, "");
        service.registerSession(reopened.id);

        const rendered = await service.display(reopened.id);

        expect(rendered).toBe(true);
        expect(reopened.content).not.toBe("");
        expect(reopened.saveCount).toBe(1);
        expect(fileContents(reopened, kind)).toEqual([reopened.content]);
    });
});

describe("an empty BPMN file at open", () => {
    it("asks for the platform from the page's retry after a dismissal", async () => {
        const answers: Record<string, unknown> = {};
        const host = createTestHost({ promptAnswers: answers });
        const editor = host.openEditor("/work/diagram.bpmn", "");
        const service = KINDS[0].create(host);
        service.registerSession(editor.id);
        await service.display(editor.id);
        answers.newModelEngine = "c7";

        expect(await service.display(editor.id)).toBe(true);

        expect(host.picker.prompts).toEqual([
            { method: "choose", args: [newModelEnginePrompt()] },
            { method: "choose", args: [newModelEnginePrompt()] },
        ]);
        expect(editor.content).toContain("Camunda Platform");
        expect(editor.postedOfType("NewModelEngineDismissedQuery")).toHaveLength(1);
    });

    it("reports no dismissal when the user dismisses the pick after a peer filled the file", async () => {
        const host = createTestHost({});
        const editor = host.openEditor("/work/diagram.bpmn", "");
        const service = KINDS[0].create(host);
        service.registerSession(editor.id);
        const pick = holdNext(host.picker, "choose");
        const firstDisplay = service.display(editor.id);
        await pick.reached;
        const peerModel = BpmnDocument.empty("c7", "7.22.0").xml;

        editor.changeDocument(peerModel);
        await service.display(editor.id, true);
        pick.release();

        expect(await firstDisplay).toBe(false);
        expect(editor.posted.map((message) => message.type)).toEqual(["BpmnFileQuery"]);
        expect(fileContents(editor, KINDS[0])).toEqual([peerModel]);
        expect(editor.content).toBe(peerModel);
        expect(host.notifier.errors).toEqual([]);
    });
});

function textAt(opened: ReturnType<typeof openEditor>, revision: number): string | undefined {
    const { host, editor } = opened;
    const session = host.store.captureEditorSession(editor.id)!;
    return host.store.textAtRevision(editor.id, session, revision);
}

const pageEdit = (kind: ModelerKind) => kind.restoredModel;
const outsideChange = (kind: ModelerKind) => kind.changedModel;

describe.each(KINDS)("the text of recent revisions of an open $name document", (kind) => {
    describe.each(HOSTS)("on $name", (documentHost) => {
        it("remembers the loaded text at revision 0", async () => {
            const opened = openEditorOn(documentHost, kind, kind.model);

            await opened.settled(opened.service.display(opened.editor.id));

            expect(textAt(opened, 0)).toBe(kind.model);
        });

        it("remembers an outside change at its revision and keeps the older revision's text", async () => {
            const opened = openEditorOn(documentHost, kind, kind.model);
            await opened.settled(opened.service.display(opened.editor.id));

            await opened.changeFromOutside(outsideChange(kind));

            expect(textAt(opened, 0)).toBe(kind.model);
            expect(textAt(opened, 1)).toBe(outsideChange(kind));
        });

        it("replaces the text at a revision with an accepted page sync, and its echo adds no revision", async () => {
            const opened = openEditorOn(documentHost, kind, kind.model);
            await opened.settled(opened.service.display(opened.editor.id));

            const outcome = await opened.settled(
                opened.service.sync(opened.editor.id, pageEdit(kind), 0),
            );

            expect(outcome).toBe("applied");
            expect(textAt(opened, 0)).toBe(pageEdit(kind));
            expect(textAt(opened, 1)).toBeUndefined();
            expect(opened.host.store.currentHostDocumentRevision(opened.editor.id)).toBe(0);
        });

        it("keeps nothing of a sync answered stale", async () => {
            const opened = openEditorOn(documentHost, kind, kind.model);
            await opened.settled(opened.service.display(opened.editor.id));
            await opened.changeFromOutside(outsideChange(kind));

            const outcome = await opened.settled(
                opened.service.sync(opened.editor.id, pageEdit(kind), 0),
            );

            expect(outcome).toBe("stale");
            expect(textAt(opened, 0)).toBe(kind.model);
            expect(textAt(opened, 1)).toBe(outsideChange(kind));
        });

        // A page that never reports its imports says by the sync alone which revision it imported.
        it("keeps the text a sync answered stale was made against past the limits", async () => {
            const opened = openEditorOn(documentHost, kind, kind.model);
            await opened.settled(opened.service.display(opened.editor.id));
            await opened.changeFromOutside(outsideChange(kind));

            await opened.settled(opened.service.sync(opened.editor.id, pageEdit(kind), 0));
            for (let change = 1; change <= 20; change++) {
                await opened.changeFromOutside(`${outsideChange(kind)}${" ".repeat(change)}`);
            }

            expect(textAt(opened, 0)).toBe(kind.model);
        });

        it("records a write that resolves after an outside change at the revision it was made against", async () => {
            const opened = openEditorOn(documentHost, kind, kind.model);
            await opened.settled(opened.service.display(opened.editor.id));
            const write = holdNext(opened.editor, "writeContent");
            const syncing = opened.service.sync(opened.editor.id, pageEdit(kind), 0);
            await write.reached;

            await opened.changeFromOutside(outsideChange(kind));
            write.release();
            await opened.settled(syncing);

            expect(textAt(opened, 0)).toBe(pageEdit(kind));
            expect(textAt(opened, 1)).toBe(outsideChange(kind));
        });

        it("remembers the model it initialised an empty file with at the snapshot's revision", async () => {
            const opened = openEditorOn(documentHost, kind, "");

            await opened.settled(opened.service.display(opened.editor.id));

            expect(opened.editor.content.trim()).not.toBe("");
            expect(withLf(textAt(opened, 0)!)).toBe(withLf(opened.editor.content));
        });
    });

    it.each([{ outcome: "refused" as const }, { outcome: "stale" as const }])(
        "keeps nothing of a page sync the host answers $outcome",
        async ({ outcome }) => {
            const opened = openEditor(kind, kind.model);
            await opened.service.display(opened.editor.id);
            opened.editor.writeContent = async () => outcome;

            expect(await opened.service.sync(opened.editor.id, pageEdit(kind), 0)).toBe(outcome);

            expect(textAt(opened, 0)).toBe(kind.model);
        },
    );

    it("records nothing in a replacement for a write of the session it replaced", async () => {
        const opened = openEditor(kind, kind.model);
        await opened.service.display(opened.editor.id);
        const write = holdNext(opened.editor, "writeContent");
        const syncing = opened.service.sync(opened.editor.id, pageEdit(kind), 0);
        await write.reached;
        const reopened = opened.host.openEditor(kind.path, kind.model);
        opened.service.registerSession(reopened.id);

        write.release();
        await syncing;

        expect(textAt(opened, 0)).toBeUndefined();
    });

    it("records an initialisation that resolves after an outside change at the snapshot's revision", async () => {
        const opened = openEditor(kind, "");
        const { editor, service } = opened;
        const write = holdNext(editor, "writeContent");
        const initializing = service.display(editor.id);
        await write.reached;
        editor.changeDocument(outsideChange(kind));
        const outsideDisplay = service.display(editor.id, true);

        write.release();
        await Promise.all([initializing, outsideDisplay]);

        expect(opened.host.store.currentHostDocumentRevision(editor.id)).toBe(1);
        expect(textAt(opened, 0)).toBe(editor.content);
        expect(textAt(opened, 1)).toBe(outsideChange(kind));
    });

    it("keeps the loaded empty text when the host refuses the initialisation", async () => {
        const opened = openEditor(kind, "");
        opened.editor.refusesWrites = true;

        await opened.service.display(opened.editor.id).catch(() => undefined);

        expect(opened.editor.content).toBe("");
        expect(textAt(opened, 0)).toBe("");
    });

    it("records nothing in a replacement for an initialisation of the session it replaced", async () => {
        const opened = openEditor(kind, "");
        const write = holdNext(opened.editor, "writeContent");
        const initializing = opened.service.display(opened.editor.id);
        await write.reached;
        const reopened = opened.host.openEditor(kind.path, "");
        opened.service.registerSession(reopened.id);

        write.release();
        await initializing.catch(() => undefined);

        expect(textAt(opened, 0)).toBeUndefined();
    });

    it("remembers a text at the revision a bridge seeds and advances", async () => {
        const opened = openEditor(kind, kind.model);
        const { host, editor, service } = opened;
        host.store.setHostDocumentRevision(editor.id, 5);
        await service.display(editor.id);

        editor.content = outsideChange(kind);
        host.store.setHostDocumentRevision(editor.id, 9);
        await service.display(editor.id, false);

        expect([5, 6, 9].map((revision) => textAt(opened, revision))).toEqual([
            kind.model,
            undefined,
            outsideChange(kind),
        ]);
    });

    it("answers a stale sync stale without merge rules, writes nothing and posts nothing although it holds its base", async () => {
        const opened = openEditor(kind, kind.model);
        const { editor, service } = opened;
        await service.display(editor.id);
        editor.changeDocument(outsideChange(kind));
        await service.display(editor.id, true);
        const posted = [...editor.posted];

        const outcome = await service.sync(editor.id, pageEdit(kind), 0);

        expect(textAt(opened, 0)).toBe(kind.model);
        expect(outcome).toBe("stale");
        expect(editor.content).toBe(outsideChange(kind));
        expect(editor.posted).toEqual(posted);
    });
});
