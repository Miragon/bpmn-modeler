import { describe, expect, it } from "vitest";

import { BpmnFileQuery, DmnFileQuery, FormFileQuery } from "@miragon/bpmn-modeler-shared";

import { BpmnDocument } from "../../kernel/domain/BpmnDocument";
import { newModelEnginePrompt } from "../../kernel/domain/newModelEngine";
import { BpmnModelerService } from "../../modeler/bpmn/service/BpmnModelerService";
import { DmnModelerService } from "../../modeler/dmn/service/DmnModelerService";
import { JsonFormTextEdits } from "../../modeler/form/adapter/out/JsonFormTextEdits";
import { FormModelerService } from "../../modeler/form/service/FormModelerService";
import { createTestHost, TestHost } from "../../testing";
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

    it("leaves a model it initialised itself empty when an outside change empties it", async () => {
        const { host, editor, service } = openEditor(kind, "");
        await service.display(editor.id);
        const prompts = host.picker.prompts.length;

        editor.changeDocument("");
        const rendered = await service.display(editor.id, true);

        expect(rendered).toBe(false);
        expect(editor.content).toBe("");
        expect(editor.saveCount).toBe(1);
        expect(host.picker.prompts).toHaveLength(prompts);
    });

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
    it("asks for the platform from the page's retry after a dismissal, and not once the file held a model", async () => {
        const answers: Record<string, unknown> = {};
        const host = createTestHost({ promptAnswers: answers });
        const editor = host.openEditor("/work/diagram.bpmn", "");
        const service = KINDS[0].create(host);
        service.registerSession(editor.id);
        await service.display(editor.id);
        answers.newModelEngine = "c7";

        expect(await service.display(editor.id)).toBe(true);
        editor.changeDocument("");
        expect(await service.display(editor.id, true)).toBe(false);

        expect(host.picker.prompts).toEqual([
            { method: "choose", args: [newModelEnginePrompt()] },
            { method: "choose", args: [newModelEnginePrompt()] },
        ]);
        expect(editor.content).toBe("");
        expect(editor.postedOfType("NewModelEngineDismissedQuery")).toHaveLength(1);
    });
});
