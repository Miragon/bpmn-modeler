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
    readonly fileQuery: (BpmnFileQuery | DmnFileQuery | FormFileQuery)["type"];
    create(host: TestHost): ModelerDocumentService;
}

const KINDS: ModelerKind[] = [
    {
        name: "BPMN",
        path: "/work/diagram.bpmn",
        model: BpmnDocument.empty("c8", "8.8.0").xml,
        restoredModel: BpmnDocument.empty("c7", "7.22.0").xml,
        fileQuery: "BpmnFileQuery",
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
        fileQuery: "DmnFileQuery",
        create: (host) => new DmnModelerService(host.store, host.documents, host.notifier),
    },
    {
        name: "Form",
        path: "/work/request.form",
        model: '{"components":[],"type":"default","id":"Form_Request"}',
        restoredModel: '{"components":[],"type":"default","id":"Form_Restored"}',
        fileQuery: "FormFileQuery",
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

describe.each(KINDS)("an emptied open $name document", (kind) => {
    it("writes, saves and posts nothing and asks nothing when an outside change empties the model it read", async () => {
        const { host, editor, service } = openEditor(kind, kind.model);
        await service.display(editor.id);

        editor.changeDocument("");
        const rendered = await service.display(editor.id, true);

        expect(rendered).toBe(false);
        expect(editor.content).toBe("");
        expect(editor.saveCount).toBe(0);
        expect(editor.posted).toHaveLength(1);
        expect(host.picker.prompts).toEqual([]);
        expect(host.notifier.errors).toEqual([]);
    });

    it("writes, saves and posts nothing and asks nothing when the page of a re-shown tab asks for the emptied file", async () => {
        const { host, editor, service } = openEditor(kind, kind.model);
        await service.display(editor.id);
        editor.hidden = true;
        editor.changeDocument("");
        await service.display(editor.id, true);
        editor.hidden = false;

        const rendered = await service.display(editor.id);

        expect(rendered).toBe(false);
        expect(editor.content).toBe("");
        expect(editor.saveCount).toBe(0);
        expect(editor.posted).toHaveLength(1);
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
        expect(fileContents(editor, kind)).toEqual([kind.model, kind.restoredModel]);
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
            await settled(service.sync(editor.id, kind.restoredModel, file.documentRevision));

            const rendered = await changeFromOutside("");

            expect(rendered).toBe(false);
            expect(editor.content).toBe("");
            expect(editor.saveCount).toBe(1);
            expect(editor.posted).toHaveLength(1);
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
