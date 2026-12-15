import { afterEach, describe, expect, it, vi } from "vitest";

import {
    ElementTemplateFileQuery,
    GetElementTemplateFileCommand,
    LogErrorCommand,
    SyncDocumentCommand,
    TEMPLATE_EDITOR_COMMAND_TYPES,
    TemplateEditorCommandType,
} from "@miragon/bpmn-modeler-shared";

import { NOTICE_DELAY_MS } from "../../../editorSession/domain/droppedEditFold";
import { MessageRoute } from "../../../editorSession/service/WebviewMessageRouter";
import { DocumentRenderParticipant } from "../../../editorSession/service/DocumentRenderParticipant";
import {
    FakeEditorHandle,
    HANDLED,
    InMemorySettings,
    RecordingNotifier,
    ScriptedActionNotifier,
} from "../../../testing";
import { ElementTemplateEditorFeature } from "./ElementTemplateEditorFeature";
import { TemplateEditorLanguageParticipant } from "../service/TemplateEditorLanguageParticipant";

const PATH = "/work/.camunda/element-templates/status.json";
const TEXT = '{"id":"status"}';

/** Every command the page may post; a new one fails to compile until it has a row. */
const ROUTES: Record<TemplateEditorCommandType, MessageRoute> = {
    GetElementTemplateFileCommand: HANDLED,
    SyncDocumentCommand: HANDLED,
    DocumentImportedCommand: HANDLED,
    DocumentFlushedCommand: HANDLED,
    LogDebugCommand: HANDLED,
    LogInfoCommand: HANDLED,
    LogWarningCommand: HANDLED,
    LogErrorCommand: HANDLED,
};

function open() {
    const notifier = new RecordingNotifier();
    const actionNotifier = new ScriptedActionNotifier();
    const feature = new ElementTemplateEditorFeature({
        settings: new InMemorySettings({ language: "de" }),
        notifier,
        actionNotifier,
    });
    const editor = new FakeEditorHandle(PATH);
    editor.content = TEXT;
    feature.store.register(editor);
    return { feature, editor, notifier, actionNotifier };
}

describe("ElementTemplateEditorFeature", () => {
    it.each(TEMPLATE_EDITOR_COMMAND_TYPES)("routes %s", (type) => {
        const { feature } = open();

        expect(feature.router.routeOf(type)).toEqual(ROUTES[type]);
    });

    it("runs the render and language participants, in that order", () => {
        const { feature } = open();

        expect(feature.participants.map((participant) => participant.constructor)).toEqual([
            DocumentRenderParticipant,
            TemplateEditorLanguageParticipant,
        ]);
    });

    it("answers the page's request with the file", async () => {
        const { feature, editor } = open();

        await feature.router.dispatch(new GetElementTemplateFileCommand(), editor.id);

        expect(editor.postedOfType("ElementTemplateFileQuery")).toEqual([
            new ElementTemplateFileQuery(TEXT, "de", 0, "status.json"),
        ]);
    });

    it("writes the page's edit into the document", async () => {
        const { feature, editor } = open();

        await feature.router.dispatch(new SyncDocumentCommand('{"id":"edited"}', 0), editor.id);

        expect(editor.content).toBe('{"id":"edited"}');
    });

    it("tags what the page logs with its file", async () => {
        const { feature, editor, notifier } = open();

        await feature.router.dispatch(new LogErrorCommand("boom"), editor.id);

        expect(notifier.logged("error")).toEqual([expect.stringContaining("status.json")]);
    });

    describe("tells the user of an edit that did not reach the file", () => {
        afterEach(() => {
            vi.useRealTimers();
        });

        it.each([
            {
                loss: "a write the editor refuses",
                command: new SyncDocumentCommand('{"id":"edited"}', 0),
                message: "Your last edit in status.json could not be written to the file.",
            },
            {
                loss: "an export the page marks documentSyncFailed",
                command: new LogErrorCommand("Failed to sync changes: boom", undefined, {
                    documentSyncFailed: true,
                }),
                message:
                    "Your last edit in status.json could not be written to the file: the editor could not export it.",
            },
        ])("$loss", async ({ command, message }) => {
            vi.useFakeTimers();
            const { feature, editor, actionNotifier } = open();
            editor.refusesWrites = true;

            await feature.router.dispatch(command, editor.id);
            await vi.advanceTimersByTimeAsync(NOTICE_DELAY_MS);

            expect(actionNotifier.notices.map((notice) => notice.message)).toEqual([message]);
        });
    });

    it("keeps its sessions out of a modeler's store", () => {
        const first = open();
        const second = open();

        expect(first.feature.store).not.toBe(second.feature.store);
    });
});
