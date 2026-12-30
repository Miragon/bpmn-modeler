import { describe, expect, it, vi } from "vitest";

import { BpmnFileQuery, NewModelEngineDismissedQuery } from "@miragon/bpmn-modeler-shared";

import { ClosedEditorHistories } from "../../../editorSession/domain/closedEditorHistories";
import { DocumentWriteOutcome } from "../../../editorSession/domain/documentWrite";
import { PARK_ABOVE_MS } from "../../../editorSession/domain/pageImports";
import { ModdleBpmnTextParser } from "../adapter/out/moddle/ModdleBpmnTextParser";
import { BpmnCrossingEditRules } from "../adapter/out/crossingEdit/BpmnCrossingEditRules";
import { BpmnModelerService, BpmnModelerServiceOptions } from "./BpmnModelerService";
import { EngineVersionStatusBarParticipant } from "./EngineVersionStatusBarParticipant";
import { BpmnDocument } from "../../../kernel/domain/BpmnDocument";
import { engineVersionPrompt } from "../../../kernel/domain/engineVersions";
import { newModelEnginePrompt } from "../../../kernel/domain/newModelEngine";
import { DocumentFlushService } from "../../../editorSession/service/DocumentFlushService";
import { DocumentRenderParticipant } from "../../../editorSession/service/DocumentRenderParticipant";
import { PendingEditsFlush } from "../../../editorSession/service/PendingEditsFlush";
import { CrossingEditPorts } from "../../../editorSession/port/CrossingEditDocumentRules";
import {
    createTestHost,
    FakeEditorHandle,
    PromptAnswers,
    RecordingNotifier,
    TestHost,
} from "../../../testing";

const PATH = "/work/diagram.bpmn";

// Real, valid documents so detection/version extraction run the production code.
const C8_DOC = BpmnDocument.empty("c8", "8.8.0").xml;
const C7_DOC = BpmnDocument.empty("c7", "7.22.0").xml;
// Non-empty but carries no platform signal → `detectPlatform` throws.
const NO_PLATFORM_DOC =
    '<?xml version="1.0"?><bpmn:definitions xmlns:bpmn="http://x" id="d"><bpmn:process id="P"/></bpmn:definitions>';
// No `modeler:*` attributes: `detectEngine` falls back to the engine namespace.
const C7_NAMESPACE_ONLY_DOC =
    '<?xml version="1.0"?><bpmn:definitions xmlns:bpmn="http://x" xmlns:camunda="http://camunda.org/schema/1.0/bpmn" id="d"><bpmn:process id="P"/></bpmn:definitions>';
// Camunda Modeler always writes `modeler:`; another tool may bind the namespace to `cm:`.
const CUSTOM_PREFIX_C8_DOC =
    '<?xml version="1.0"?><bpmn:definitions xmlns:bpmn="http://x" xmlns:zeebe="http://camunda.org/schema/zeebe/1.0" xmlns:cm="http://camunda.org/schema/modeler/1.0" cm:executionPlatform="Camunda Cloud" cm:executionPlatformVersion="8.8.0" id="d"><bpmn:process id="P"/></bpmn:definitions>';
const VERSION_NOT_CHANGED =
    "The diagram changed while you picked a version, so its engine version was not changed. Try again.";

const MERGE_PORTS: CrossingEditPorts = {
    rules: new BpmnCrossingEditRules(new ModdleBpmnTextParser()),
    logger: new RecordingNotifier(),
};

function createServiceFor(
    host: TestHost,
    options: BpmnModelerServiceOptions = {},
): BpmnModelerService {
    return new BpmnModelerService(
        host.store,
        host.documents,
        host.picker,
        host.statusBar,
        host.notifier,
        host.settings,
        options,
    );
}

function createService(
    content: string,
    promptAnswers: PromptAnswers = {},
    options: BpmnModelerServiceOptions = {},
) {
    const host = createTestHost({ settings: { language: "de" }, promptAnswers });
    const editor = host.openEditor(PATH, content);
    const service = createServiceFor(host, options);
    service.registerSession(editor.id);
    return { service, host, editor };
}

function holdNextWrite(host: TestHost) {
    let finishWrite: (applied: boolean) => void = () => {};
    vi.spyOn(host.documents, "write").mockReturnValueOnce(
        new Promise<DocumentWriteOutcome>((resolve) => {
            finishWrite = (applied) => resolve(applied ? "applied" : "refused");
        }),
    );
    return (applied: boolean) => finishWrite(applied);
}

function holdNextChoice(host: TestHost) {
    let finishChoice: (value: unknown) => void = () => {};
    vi.spyOn(host.picker, "choose").mockImplementationOnce(
        <V>() =>
            new Promise<V | undefined>((resolve) => {
                finishChoice = (value) => resolve(value as V);
            }),
    );
    return (value: unknown) => finishChoice(value);
}

// engineVersionStatusView.spec pins the whole view; these rows pin which diagram's version shows.
function engineVersionShown(host: TestHost): string | undefined {
    return host.statusBar.views.engineVersion?.text;
}

function showEngineVersion(host: TestHost, text: string): void {
    host.statusBar.show("engineVersion", { text, tone: "neutral" });
}

describe("BpmnModelerService.display", () => {
    it("renders a valid document and shows its engine version", async () => {
        const { service, host, editor } = createService(C8_DOC);
        editor.active = true;

        const rendered = await service.display(editor.id);

        expect(rendered).toBe(true);
        const [msg] = editor.postedOfType<BpmnFileQuery>("BpmnFileQuery");
        expect(msg.engine).toBe("c8");
        expect(msg.defaultMode).toBe("implement");
        expect(msg.locale).toBe("de");
        expect(engineVersionShown(host)).toBe("Camunda 8 (8.8.0)");
    });

    it.each([true, false])(
        "tells the editor whether the host shows the element ID review itself (%s)",
        async (hostElementIdReview) => {
            const { service, editor } = createService(C8_DOC, {}, { hostElementIdReview });

            await service.display(editor.id);

            const [msg] = editor.postedOfType<BpmnFileQuery>("BpmnFileQuery");
            expect(msg.hostElementIdReview).toBe(hostElementIdReview);
        },
    );

    it.each<{ options: BpmnModelerServiceOptions; modeSwitch: boolean }>([
        { options: {}, modeSwitch: true },
        { options: { modeSwitch: true }, modeSwitch: true },
        { options: { modeSwitch: false }, modeSwitch: false },
    ])(
        "tells the editor whether the host offers the mode switch ($options)",
        async ({ options, modeSwitch }) => {
            const { service, editor } = createService(C8_DOC, {}, options);

            await service.display(editor.id);

            const [msg] = editor.postedOfType<BpmnFileQuery>("BpmnFileQuery");
            expect(msg.modeSwitch).toBe(modeSwitch);
        },
    );

    it("seeds an empty document with the picked platform before rendering", async () => {
        const { service, editor } = createService("", { newModelEngine: "c7" });

        await service.display(editor.id);

        expect(new BpmnDocument(editor.content).detectEngine()).toBe("c7");
        expect(editor.saveCount).toBe(1);
        const [msg] = editor.postedOfType<BpmnFileQuery>("BpmnFileQuery");
        expect(msg.engine).toBe("c7");
        expect(msg.content).toBe(editor.content);
    });

    it("posts an emptied document at its revision, names no engine and hides the engine version", async () => {
        const { service, host, editor } = createService(C8_DOC);
        editor.active = true;
        await service.display(editor.id);

        editor.changeDocument("");
        const rendered = await service.display(editor.id, true);

        expect(rendered).toBe(true);
        const [, emptied] = editor.postedOfType<BpmnFileQuery>("BpmnFileQuery");
        expect(emptied).toMatchObject({
            content: "",
            engine: undefined,
            documentRevision: host.store.currentHostDocumentRevision(editor.id),
        });
        expect(emptied.documentRevision).toBe(1);
        expect(engineVersionShown(host)).toBeUndefined();
        expect(host.picker.prompts).toEqual([]);
        expect(editor.content).toBe("");
        expect(editor.saveCount).toBe(0);
    });

    it("routes an untagged document to an engine-neutral render without rewriting it", async () => {
        const { service, host, editor } = createService(NO_PLATFORM_DOC);
        editor.active = true;
        showEngineVersion(host, "Camunda 8 (8.8.0)");

        const rendered = await service.display(editor.id);

        expect(rendered).toBe(true);
        const [msg] = editor.postedOfType<BpmnFileQuery>("BpmnFileQuery");
        expect(msg.engine).toBeUndefined();
        expect(msg.content).toBe(NO_PLATFORM_DOC);
        expect(engineVersionShown(host)).toBeUndefined();
        // No stamp-on-open: the untagged document is never written back.
        expect(editor.content).toBe(NO_PLATFORM_DOC);
        expect(editor.saveCount).toBe(0);
    });

    it("leaves the focused editor's engine version alone when a background editor re-renders", async () => {
        const { service, host, editor } = createService(C8_DOC);
        editor.active = true;
        showEngineVersion(host, "Camunda 8 (8.8.0)");
        const background = host.openEditor("/work/other.bpmn", NO_PLATFORM_DOC);
        service.registerSession(background.id);

        const rendered = await service.display(background.id, true);

        expect(rendered).toBe(true);
        expect(background.postedOfType("BpmnFileQuery")).toHaveLength(1);
        expect(engineVersionShown(host)).toBe("Camunda 8 (8.8.0)");
    });

    it("does not report an error when the editor closes while its render is posted", async () => {
        const { service, host, editor } = createService(C8_DOC);
        editor.active = true;
        vi.spyOn(editor, "postMessage").mockImplementationOnce(async () => {
            host.store.unregister(editor.id, editor);
            return true;
        });

        const rendered = await service.display(editor.id);

        expect(rendered).toBe(true);
        expect(host.notifier.errors).toEqual([]);
        expect(engineVersionShown(host)).toBeUndefined();
    });

    it("keeps a newly focused editor's first render through the previous owner's late blur", async () => {
        const host = createTestHost();
        const participant = new EngineVersionStatusBarParticipant(host.statusBar, host.documents);
        const service = createServiceFor(host);
        const previous = await host.openSession("/work/previous.bpmn", [participant], {
            content: C7_DOC,
        });
        const next = host.openEditor(PATH, C8_DOC);
        service.registerSession(next.id);

        // The next editor's participants have not run yet when its first render lands.
        next.becomeActive();
        await service.display(next.id);
        previous.loseFocus();

        expect(engineVersionShown(host)).toBe("Camunda 8 (8.8.0)");
    });

    it("does not show a replaced session's version over its same-uri replacement", async () => {
        const { service, host, editor } = createService(C7_DOC);
        editor.active = true;
        let finishPost: (sent: boolean) => void = () => {};
        vi.spyOn(editor, "postMessage").mockReturnValueOnce(
            new Promise<boolean>((resolve) => (finishPost = resolve)),
        );
        const staleRender = service.display(editor.id);

        const replacement = host.openEditor(PATH, C8_DOC, { focused: true });
        await service.display(replacement.id);
        finishPost(true);
        await staleRender;

        expect(engineVersionShown(host)).toBe("Camunda 8 (8.8.0)");
    });

    it("scaffolds an engine-neutral document when the neutral choice is picked", async () => {
        const { service, editor } = createService("", { newModelEngine: "neutral" });

        await service.display(editor.id);

        expect(editor.content).not.toBe("");
        expect(editor.content).not.toContain("modeler:executionPlatform");
        const [msg] = editor.postedOfType<BpmnFileQuery>("BpmnFileQuery");
        expect(msg.engine).toBeUndefined();
    });

    it("returns false without notifying when the editor's page is unloaded", async () => {
        const { service, host, editor } = createService(C8_DOC);
        editor.page = "unloaded";

        const rendered = await service.display(editor.id);

        expect(rendered).toBe(false);
        expect(host.notifier.errors).toEqual([]);
    });

    it("leaves an empty document untouched and quiet when the user dismisses the platform prompt", async () => {
        const { service, host, editor } = createService("");

        const rendered = await service.display(editor.id);

        expect(rendered).toBe(false);
        expect(host.picker.prompts).toEqual([{ method: "choose", args: [newModelEnginePrompt()] }]);
        expect(editor.content).toBe("");
        expect(editor.saveCount).toBe(0);
        expect(host.notifier.errors).toEqual([]);
    });

    it("tells the page in the configured language that the platform prompt was dismissed", async () => {
        const { service, editor } = createService("");

        await service.display(editor.id);

        expect(editor.posted).toEqual([new NewModelEngineDismissedQuery("de")]);
    });

    it("asks for the platform again when the page requests the file after a dismissal", async () => {
        const answers: Record<string, unknown> = {};
        const { service, host, editor } = createService("", answers);
        await service.display(editor.id);
        answers.newModelEngine = "c8";

        await service.display(editor.id);

        expect(host.picker.prompts).toHaveLength(2);
        expect(editor.content).toContain("modeler:executionPlatform");
        const [file] = editor.postedOfType<BpmnFileQuery>("BpmnFileQuery");
        expect(file.engine).toBe("c8");
    });

    it("notifies and returns false on an unexpected error", async () => {
        const { service, host, editor } = createService(C8_DOC);
        vi.spyOn(host.documents, "getContent").mockImplementation(() => {
            throw new Error("boom");
        });

        const rendered = await service.display(editor.id);

        expect(rendered).toBe(false);
        expect(host.notifier.errors).toEqual([
            "A problem occurred while trying to display the BPMN Modeler.\nboom",
        ]);
    });

    it("skips the matching document-change echo while a sync write is pending", async () => {
        const { service, host, editor } = createService("<xml/>");

        // Hold the guard by leaving the sync write pending, then race a display.
        const finishWrite = holdNextWrite(host);
        const syncing = service.sync(editor.id, "<xml/>");

        const rendered = await service.display(editor.id);
        expect(rendered).toBe(false);
        expect(editor.posted).toEqual([]);

        finishWrite(true);
        await syncing;
    });

    it("renders and revisions a different host edit while a sync write is pending", async () => {
        const { service, host, editor } = createService("");
        const finishWrite = holdNextWrite(host);
        const syncing = service.sync(editor.id, "<webview/>", 0);
        editor.content = C8_DOC;

        expect(await service.display(editor.id, true)).toBe(true);
        expect(host.store.currentHostDocumentRevision(editor.id)).toBe(1);
        const [msg] = editor.postedOfType<BpmnFileQuery>("BpmnFileQuery");
        expect(msg.documentRevision).toBe(1);

        finishWrite(false);
        await syncing;
    });

    it("asks for the platform once when two displays of an empty document overlap", async () => {
        const { service, host, editor } = createService("");
        const pick = holdNextChoice(host);

        const firstDisplay = service.display(editor.id);

        expect(await service.display(editor.id)).toBe(false);
        pick("c8");
        expect(await firstDisplay).toBe(true);
        expect(host.picker.choose).toHaveBeenCalledOnce();
        expect(editor.postedOfType<BpmnFileQuery>("BpmnFileQuery")).toHaveLength(1);
    });

    it("does not seed an empty document after the host revision changes during the prompt", async () => {
        const { service, host, editor } = createService("");
        const finishPick = holdNextChoice(host);

        const displaying = service.display(editor.id);
        host.store.markHostDocumentUpdated(editor.id);
        finishPick("c7");

        expect(await displaying).toBe(false);
        expect(editor.content).toBe("");
        expect(editor.saveCount).toBe(0);
        expect(editor.posted).toEqual([]);
    });

    it("seeds a document a host change empties again during the prompt", async () => {
        const { service, host, editor } = createService("");
        const finishFirstPick = holdNextChoice(host);
        const firstDisplay = service.display(editor.id);

        editor.changeDocument("");
        const finishSecondPick = holdNextChoice(host);
        const secondDisplay = service.display(editor.id, true);
        finishFirstPick("c7");
        finishSecondPick("c8");

        expect(await firstDisplay).toBe(false);
        expect(await secondDisplay).toBe(true);
        expect(host.picker.choose).toHaveBeenCalledTimes(2);
        expect(new BpmnDocument(editor.content).detectEngine()).toBe("c8");
        expect(editor.saveCount).toBe(1);
    });

    it("seeds a document the host empties again under a host-owned revision during the prompt", async () => {
        const { service, host, editor } = createService("");
        const finishFirstPick = holdNextChoice(host);
        const firstDisplay = service.display(editor.id);

        // A host that owns the revision advances it before it displays the change.
        editor.changeDocument("");
        host.store.setHostDocumentRevision(editor.id, 2);
        const finishSecondPick = holdNextChoice(host);
        const secondDisplay = service.display(editor.id);
        finishFirstPick("c7");
        finishSecondPick("c8");

        expect(await firstDisplay).toBe(false);
        expect(await secondDisplay).toBe(true);
        expect(host.picker.choose).toHaveBeenCalledTimes(2);
        expect(new BpmnDocument(editor.content).detectEngine()).toBe("c8");
        expect(editor.saveCount).toBe(1);
        expect(editor.postedOfType<BpmnFileQuery>("BpmnFileQuery")).toMatchObject([
            { engine: "c8", documentRevision: 2 },
        ]);
    });

    it("does not prompt again on a webview reload after a host change superseded the prompt", async () => {
        const { service, host, editor } = createService("");
        const finishFirstPick = holdNextChoice(host);
        const firstDisplay = service.display(editor.id);
        editor.changeDocument("");
        host.store.setHostDocumentRevision(editor.id, 2);
        const finishSecondPick = holdNextChoice(host);
        const secondDisplay = service.display(editor.id);
        finishFirstPick("c7");
        expect(await firstDisplay).toBe(false);

        expect(await service.display(editor.id)).toBe(false);
        finishSecondPick("c8");

        expect(await secondDisplay).toBe(true);
        expect(host.picker.choose).toHaveBeenCalledTimes(2);
    });
});

describe("BpmnModelerService.sync", () => {
    it("writes the content and releases the guard so later renders proceed", async () => {
        const { service, editor } = createService(C8_DOC);

        const synced = await service.sync(editor.id, NO_PLATFORM_DOC);
        expect(synced).toBe("applied");
        expect(editor.content).toBe(NO_PLATFORM_DOC);

        // Guard must have been released in the `finally`, so display is not skipped.
        await service.display(editor.id);
        expect(editor.postedOfType("BpmnFileQuery")).toHaveLength(1);
    });

    it("notifies, answers failed, and still releases the guard on a write error", async () => {
        const { service, host, editor } = createService(C8_DOC);
        vi.spyOn(host.documents, "write").mockRejectedValueOnce(new Error("disk full"));

        const synced = await service.sync(editor.id, "<xml/>");
        expect(synced).toBe("failed");
        expect(host.notifier.errors).toEqual([
            "A problem occurred while trying to sync the BPMN file.\ndisk full",
        ]);

        // The failed write must not leave the guard stuck, or rendering would
        // be permanently skipped.
        await service.display(editor.id);
        expect(editor.postedOfType("BpmnFileQuery")).toHaveLength(1);
    });

    it("rejects content exported from an older host document revision", async () => {
        const { service, editor } = createService(C8_DOC);
        await service.display(editor.id, true);

        const [msg] = editor.postedOfType<BpmnFileQuery>("BpmnFileQuery");
        expect(msg.documentRevision).toBe(1);
        expect(await service.sync(editor.id, "<stale/>", 0)).toBe("stale");
        expect(editor.content).toBe(C8_DOC);
    });
});

describe("BpmnModelerService.changeEngineVersion", () => {
    it("writes the picked version, updates the status bar, and re-renders", async () => {
        const { service, host, editor } = createService(C8_DOC, { c8EngineVersion: "8.5.0" });
        editor.active = true;

        await service.changeEngineVersion(editor.id);

        expect(editor.content).toContain('modeler:executionPlatformVersion="8.5.0"');
        expect(engineVersionShown(host)).toBe("Camunda 8 (8.5.0)");
        expect(editor.postedOfType("BpmnFileQuery")).toHaveLength(1);
    });

    // The host owns the revision, and the core's own sync leaves it as it is.
    it("keeps a page edit synced while the version was picked", async () => {
        const start = '<bpmn:startEvent id="StartEvent_1" />';
        const named = '<bpmn:startEvent id="StartEvent_1" name="Order received" />';
        const { service, host, editor } = createService(C8_DOC);
        await service.display(editor.id);
        const finishPick = holdNextChoice(host);

        const changing = service.changeEngineVersion(editor.id);
        await service.sync(editor.id, C8_DOC.replace(start, named), 0);
        finishPick("8.5.0");
        await changing;

        expect(editor.content).toContain(named);
    });

    it("stamps the picked version on a diagram tagged only by its namespace", async () => {
        const { service, host, editor } = createService(C7_NAMESPACE_ONLY_DOC, {
            c7EngineVersion: "7.22.0",
        });
        editor.becomeActive();

        await service.changeEngineVersion(editor.id);

        expect(editor.content).toContain('modeler:executionPlatformVersion="7.22.0"');
        expect(engineVersionShown(host)).toBe("Camunda 7 (7.22.0)");
        expect(host.notifier.infos).toEqual([]);
    });

    it("shows the picked version of a diagram that binds the modeler namespace to another prefix", async () => {
        const { service, host, editor } = createService(CUSTOM_PREFIX_C8_DOC, {
            c8EngineVersion: "8.5.0",
        });
        editor.becomeActive();

        await service.changeEngineVersion(editor.id);

        expect(editor.content).toContain('cm:executionPlatformVersion="8.5.0"');
        expect(engineVersionShown(host)).toBe("Camunda 8 (8.5.0)");
        expect(host.notifier.infos).toEqual([]);
    });

    it("tells the user when the host refuses the version write", async () => {
        const { service, host, editor } = createService(C8_DOC, { c8EngineVersion: "8.5.0" });
        vi.spyOn(host.documents, "write").mockResolvedValueOnce("refused");

        const result = await service.changeEngineVersion(editor.id);

        expect(result).toBe(false);
        expect(host.notifier.infos).toEqual([VERSION_NOT_CHANGED]);
        expect(engineVersionShown(host)).toBeUndefined();
        expect(editor.content).toBe(C8_DOC);
        expect(editor.postedOfType("BpmnFileQuery")).toEqual([]);
    });

    it("tells the user when the diagram changes while the version is picked", async () => {
        const { service, host, editor } = createService(C8_DOC);
        const finishPick = holdNextChoice(host);

        const changing = service.changeEngineVersion(editor.id);
        host.store.markHostDocumentUpdated(editor.id);
        finishPick("8.5.0");

        expect(await changing).toBe(false);
        expect(host.notifier.infos).toEqual([VERSION_NOT_CHANGED]);
        expect(engineVersionShown(host)).toBeUndefined();
        expect(editor.content).toBe(C8_DOC);
    });

    it("shows the version when the host skips a write the document already holds", async () => {
        const { service, host, editor } = createService(C8_DOC, { c8EngineVersion: "8.5.0" });
        editor.active = true;
        vi.spyOn(host.documents, "write").mockImplementationOnce(async (_editorId, content) => {
            editor.content = content;
            return "unchanged" as const;
        });

        await service.changeEngineVersion(editor.id);

        expect(host.notifier.infos).toEqual([]);
        expect(engineVersionShown(host)).toBe("Camunda 8 (8.5.0)");
        expect(editor.postedOfType("BpmnFileQuery")).toHaveLength(1);
    });

    it("stays quiet when the diagram changes after the version is written", async () => {
        const { service, host, editor } = createService(C8_DOC, { c8EngineVersion: "8.5.0" });
        vi.spyOn(host.documents, "write").mockImplementationOnce(async () => {
            host.store.markHostDocumentUpdated(editor.id);
            return "applied" as const;
        });

        const result = await service.changeEngineVersion(editor.id);

        expect(result).toBe(false);
        expect(host.notifier.infos).toEqual([]);
        expect(host.notifier.errors).toEqual([]);
    });

    it("stays quiet when the editor closes while the version is written", async () => {
        const { service, host, editor } = createService(C8_DOC, { c8EngineVersion: "8.5.0" });
        vi.spyOn(host.documents, "write").mockImplementationOnce(async () => {
            host.store.unregister(editor.id, editor);
            return "refused" as const;
        });

        const result = await service.changeEngineVersion(editor.id);

        expect(result).toBe(false);
        expect(host.notifier.errors).toEqual([]);
        expect(host.notifier.infos).toEqual([]);
    });

    it("stays quiet when the editor closes while the version is picked", async () => {
        const { service, host, editor } = createService(C8_DOC);
        const finishPick = holdNextChoice(host);

        const changing = service.changeEngineVersion(editor.id);
        host.store.unregister(editor.id, editor);
        finishPick("8.5.0");

        expect(await changing).toBe(false);
        expect(host.notifier.errors).toEqual([]);
        expect(host.notifier.infos).toEqual([]);
        expect(editor.content).toBe(C8_DOC);
    });

    it("leaves a diagram already at the picked version untouched and quiet", async () => {
        const { service, host, editor } = createService(C8_DOC, { c8EngineVersion: "8.8.0" });

        const result = await service.changeEngineVersion(editor.id);

        expect(result).toBe(false);
        expect(host.notifier.infos).toEqual([]);
        expect(host.notifier.errors).toEqual([]);
        expect(editor.content).toBe(C8_DOC);
    });

    it("writes the picked version but leaves the focused diagram's engine item alone", async () => {
        // The command targets the store's pointer, which can sit on a blurred diagram.
        const { service, host, editor } = createService(C8_DOC, { c8EngineVersion: "8.5.0" });
        host.openEditor(
            "/work/focused.bpmn",
            BpmnDocument.empty("c7", "7.22.0").xml,
        ).becomeActive();
        showEngineVersion(host, "Camunda 7 (7.22.0)");

        await service.changeEngineVersion(editor.id);

        expect(editor.content).toContain('modeler:executionPlatformVersion="8.5.0"');
        expect(engineVersionShown(host)).toBe("Camunda 7 (7.22.0)");
    });

    it("informs and returns false for an untagged diagram with no engine version", async () => {
        const { service, host, editor } = createService(NO_PLATFORM_DOC);

        const result = await service.changeEngineVersion(editor.id);

        expect(result).toBe(false);
        expect(host.notifier.infos).toHaveLength(1);
        expect(host.picker.prompts).toEqual([]);
        expect(editor.content).toBe(NO_PLATFORM_DOC);
    });

    it("leaves the diagram untouched and quiet when the user dismisses the version prompt", async () => {
        const { service, host, editor } = createService(C8_DOC);

        const result = await service.changeEngineVersion(editor.id);

        expect(result).toBe(false);
        expect(host.picker.prompts).toEqual([
            { method: "choose", args: [engineVersionPrompt("c8")] },
        ]);
        expect(editor.content).toBe(C8_DOC);
        expect(editor.posted).toEqual([]);
        expect(host.notifier.errors).toEqual([]);
        expect(host.notifier.infos).toEqual([]);
    });

    it("does not apply a picked version to a replacement same-uri session", async () => {
        const { service, host, editor } = createService(C8_DOC);
        const finishPick = holdNextChoice(host);

        const changing = service.changeEngineVersion(editor.id);
        const replacement = host.openEditor(PATH, C8_DOC);
        finishPick("8.5.0");

        expect(await changing).toBe(false);
        expect(editor.content).toBe(C8_DOC);
        expect(replacement.content).toBe(C8_DOC);
        expect(engineVersionShown(host)).toBeUndefined();
    });
});

describe("BpmnModelerService.changeEngineVersion where the core counts the revisions", () => {
    const START = '<bpmn:startEvent id="StartEvent_1" />';
    const NAMED_START = '<bpmn:startEvent id="StartEvent_1" name="Order received" />';
    const merging: BpmnModelerServiceOptions = {
        crossingEdits: MERGE_PORTS,
    };

    it("advances the revision past its write and shows the migrated text", async () => {
        const { service, host, editor } = createService(
            C8_DOC,
            { c8EngineVersion: "8.5.0" },
            merging,
        );
        await service.display(editor.id);

        expect(await service.changeEngineVersion(editor.id)).toBe(true);

        expect(host.store.currentHostDocumentRevision(editor.id)).toBe(1);
        expect(
            editor
                .postedOfType<BpmnFileQuery>("BpmnFileQuery")
                .map((query) => query.documentRevision),
        ).toEqual([0, 1]);
    });

    it("keeps a page edit synced while the version was picked", async () => {
        const { service, host, editor } = createService(C8_DOC, {}, merging);
        await service.display(editor.id);
        const finishPick = holdNextChoice(host);

        const changing = service.changeEngineVersion(editor.id);
        expect(await service.sync(editor.id, C8_DOC.replace(START, NAMED_START), 0)).toBe(
            "applied",
        );
        finishPick("8.5.0");

        expect(await changing).toBe(true);
        expect(editor.content).toContain(NAMED_START);
        expect(editor.content).toContain('modeler:executionPlatformVersion="8.5.0"');
    });

    it("merges a page edit made before the version write into the new version", async () => {
        const { service, host, editor } = createService(
            C8_DOC,
            { c8EngineVersion: "8.5.0" },
            merging,
        );
        await service.display(editor.id);
        await service.changeEngineVersion(editor.id);

        const outcome = await service.sync(
            editor.id,
            C8_DOC.replace(START, NAMED_START),
            0,
            C8_DOC,
        );

        expect(outcome).toBe("merged");
        expect(editor.content).toContain(NAMED_START);
        expect(editor.content).toContain('modeler:executionPlatformVersion="8.5.0"');
        expect(host.store.currentHostDocumentRevision(editor.id)).toBe(2);
    });

    it("migrates a peer's change that came in while the version was picked", async () => {
        const { service, host, editor } = createService(C8_DOC, {}, merging);
        await service.display(editor.id);
        const finishPick = holdNextChoice(host);

        const changing = service.changeEngineVersion(editor.id);
        editor.content = C8_DOC.replace(START, NAMED_START);
        await service.display(editor.id, true);
        finishPick("8.5.0");

        expect(await changing).toBe(true);
        expect(host.notifier.infos).toEqual([]);
        expect(editor.content).toContain(NAMED_START);
        expect(editor.content).toContain('modeler:executionPlatformVersion="8.5.0"');
    });

    it("tells the user when the diagram became another engine's while the version was picked", async () => {
        const { service, host, editor } = createService(C8_DOC, {}, merging);
        const finishPick = holdNextChoice(host);

        const changing = service.changeEngineVersion(editor.id);
        editor.content = C7_DOC;
        finishPick("8.5.0");

        expect(await changing).toBe(false);
        expect(host.notifier.infos).toEqual([VERSION_NOT_CHANGED]);
        expect(editor.content).toBe(C7_DOC);
    });

    it("tells the user when the host refuses the version write", async () => {
        const { service, host, editor } = createService(
            C8_DOC,
            { c8EngineVersion: "8.5.0" },
            merging,
        );
        editor.refusesWrites = true;

        expect(await service.changeEngineVersion(editor.id)).toBe(false);
        expect(host.notifier.infos).toEqual([VERSION_NOT_CHANGED]);
        expect(host.store.currentHostDocumentRevision(editor.id)).toBe(0);
    });

    it("leaves the revision to an outside change that landed while the version was written", async () => {
        const { service, host, editor } = createService(
            C8_DOC,
            { c8EngineVersion: "8.5.0" },
            merging,
        );
        vi.spyOn(host.documents, "write").mockImplementationOnce(async (_editorId, content) => {
            editor.content = content;
            host.store.markHostDocumentUpdated(editor.id);
            return "applied" as const;
        });

        expect(await service.changeEngineVersion(editor.id)).toBe(false);
        expect(host.store.currentHostDocumentRevision(editor.id)).toBe(1);
        expect(host.notifier.infos).toEqual([]);
    });

    it("leaves the revision alone when the document holds another text after the version write", async () => {
        const { service, host, editor } = createService(
            C8_DOC,
            { c8EngineVersion: "8.5.0" },
            merging,
        );
        vi.spyOn(host.documents, "write").mockImplementationOnce(async () => {
            editor.content = C8_DOC.replace(START, NAMED_START);
            return "applied" as const;
        });

        expect(await service.changeEngineVersion(editor.id)).toBe(false);
        expect(host.store.currentHostDocumentRevision(editor.id)).toBe(0);
    });

    it("stays quiet when the editor closes while the version is picked", async () => {
        const { service, host, editor } = createService(C8_DOC, {}, merging);
        const finishPick = holdNextChoice(host);

        const changing = service.changeEngineVersion(editor.id);
        host.store.unregister(editor.id, editor);
        finishPick("8.5.0");

        expect(await changing).toBe(false);
        expect(host.notifier.errors).toEqual([]);
        expect(host.notifier.infos).toEqual([]);
        expect(editor.content).toBe(C8_DOC);
    });

    it("does nothing in a session that replaced the one the version was picked for", async () => {
        const { service, host, editor } = createService(C8_DOC, {}, merging);
        const finishPick = holdNextChoice(host);

        const changing = service.changeEngineVersion(editor.id);
        const reopened = host.openEditor(PATH, C8_DOC);
        finishPick("8.5.0");

        expect(await changing).toBe(false);
        expect(reopened.content).toBe(C8_DOC);
    });

    it("leaves a diagram already at the picked version untouched", async () => {
        const { service, host, editor } = createService(
            C8_DOC,
            { c8EngineVersion: "8.8.0" },
            merging,
        );

        expect(await service.changeEngineVersion(editor.id)).toBe(false);
        expect(host.store.currentHostDocumentRevision(editor.id)).toBe(0);
        expect(editor.content).toBe(C8_DOC);
    });

    it("informs and returns false for an untagged diagram", async () => {
        const { service, host, editor } = createService(NO_PLATFORM_DOC, {}, merging);

        expect(await service.changeEngineVersion(editor.id)).toBe(false);
        expect(host.notifier.infos).toEqual([
            "This diagram has no execution platform, so there is no engine version to change.",
        ]);
    });
});

describe("BpmnModelerService rewriting the current text where the core counts the revisions", () => {
    const START = '<bpmn:startEvent id="StartEvent_1" />';
    const RECEIVED = '<bpmn:startEvent id="StartEvent_1" name="Order received" />';
    const PEER = C8_DOC.replace("8.8.0", "8.7.0");
    const merging: BpmnModelerServiceOptions = {
        crossingEdits: MERGE_PORTS,
    };

    async function openRendered() {
        const opened = createService(C8_DOC, {}, merging);
        await opened.service.display(opened.editor.id);
        return opened;
    }

    /** Names the start event of each text it is given, and records the texts. */
    function namingStart() {
        const seen: string[] = [];
        const rewrite = async (text: string) => {
            seen.push(text);
            return { text: text.replace(START, RECEIVED), result: "named" };
        };
        return { seen, rewrite };
    }

    function renderedRevisions(editor: ReturnType<typeof createService>["editor"]) {
        return editor
            .postedOfType<BpmnFileQuery>("BpmnFileQuery")
            .map((query) => query.documentRevision);
    }

    it("writes at the snapshot's revision, advances it and renders the result", async () => {
        const { service, host, editor } = await openRendered();
        const { seen, rewrite } = namingStart();

        const rewritten = await service.rewriteCurrentText(editor.id, rewrite);

        expect(rewritten).toEqual({ write: "written", result: "named" });
        expect(seen).toEqual([C8_DOC]);
        expect(editor.content).toBe(C8_DOC.replace(START, RECEIVED));
        expect(host.store.currentHostDocumentRevision(editor.id)).toBe(1);
        expect(renderedRevisions(editor)).toEqual([0, 1]);
        expect(editor.postedOfType<BpmnFileQuery>("BpmnFileQuery").at(-1)?.content).toBe(
            editor.content,
        );
    });

    it("leaves the document and its revision alone when the rewrite gives no text", async () => {
        const { service, host, editor } = await openRendered();

        const rewritten = await service.rewriteCurrentText(editor.id, async () => ({
            result: "kept",
        }));

        expect(rewritten).toEqual({ write: "unchanged", result: "kept" });
        expect(editor.content).toBe(C8_DOC);
        expect(host.store.currentHostDocumentRevision(editor.id)).toBe(0);
        expect(renderedRevisions(editor)).toEqual([0]);
    });

    it("advances the revision of a torn-down page, which reads the text when it boots", async () => {
        const { service, host, editor } = await openRendered();
        editor.hidePage({ keep: false });

        const rewritten = await service.rewriteCurrentText(editor.id, namingStart().rewrite);

        expect(rewritten.write).toBe("written");
        expect(host.store.currentHostDocumentRevision(editor.id)).toBe(1);
        expect(renderedRevisions(editor)).toEqual([0]);
    });

    it("runs the rewrite again on the newer text when an outside change lands during the write", async () => {
        const { service, host, editor } = await openRendered();
        const { seen, rewrite } = namingStart();
        vi.spyOn(host.documents, "write").mockImplementationOnce(async () => {
            editor.content = PEER;
            host.store.markHostDocumentUpdated(editor.id);
            return "stale" as const;
        });

        const rewritten = await service.rewriteCurrentText(editor.id, rewrite);

        expect(rewritten).toEqual({ write: "written", result: "named" });
        expect(seen).toEqual([C8_DOC, PEER]);
        expect(editor.content).toBe(PEER.replace(START, RECEIVED));
        expect(host.store.currentHostDocumentRevision(editor.id)).toBe(2);
    });

    it("runs the rewrite again when an outside change replaced its write", async () => {
        const { service, host, editor } = await openRendered();
        const { seen, rewrite } = namingStart();
        vi.spyOn(host.documents, "write").mockImplementationOnce(async () => {
            editor.content = PEER;
            return "applied" as const;
        });

        await service.rewriteCurrentText(editor.id, rewrite);

        expect(seen).toEqual([C8_DOC, PEER]);
        expect(editor.content).toBe(PEER.replace(START, RECEIVED));
    });

    it("gives up after three writes the document moved past", async () => {
        const { service, host, editor } = await openRendered();
        const { seen, rewrite } = namingStart();
        vi.spyOn(host.documents, "write").mockImplementation(async () => {
            host.store.markHostDocumentUpdated(editor.id);
            return "stale" as const;
        });

        const rewritten = await service.rewriteCurrentText(editor.id, rewrite);

        expect(rewritten).toEqual({ write: "refused", result: "named" });
        expect(seen).toHaveLength(3);
    });

    it("answers refused and keeps the revision when the host refuses the write", async () => {
        const { service, host, editor } = await openRendered();
        editor.refusesWrites = true;

        const rewritten = await service.rewriteCurrentText(editor.id, namingStart().rewrite);

        expect(rewritten).toEqual({ write: "refused", result: "named" });
        expect(editor.content).toBe(C8_DOC);
        expect(host.store.currentHostDocumentRevision(editor.id)).toBe(0);
    });

    it("waits for the work queued before it in the editor queue", async () => {
        const { service, host, editor } = await openRendered();
        const { seen, rewrite } = namingStart();
        let finishSync: () => void = () => undefined;
        void host.store.runInEditorQueue(
            editor.id,
            () => new Promise<void>((resolve) => (finishSync = resolve)),
        );

        const rewriting = service.rewriteCurrentText(editor.id, rewrite);
        await Promise.resolve();
        expect(seen).toEqual([]);
        finishSync();

        expect((await rewriting).write).toBe("written");
    });

    it("answers closed and rewrites nothing for an editor that closed", async () => {
        const { service, host, editor } = await openRendered();
        const { seen, rewrite } = namingStart();
        host.store.unregister(editor.id, editor);

        expect(await service.rewriteCurrentText(editor.id, rewrite)).toEqual({ write: "closed" });
        expect(seen).toEqual([]);
    });

    type Rendered = Awaited<ReturnType<typeof openRendered>>;
    const overtakenBy = ({ host, editor }: Rendered, peer: string) =>
        vi.spyOn(host.documents, "write").mockImplementationOnce(async () => {
            editor.content = peer;
            host.store.markHostDocumentUpdated(editor.id);
            return "stale" as const;
        });

    // The core decided a page's edit on that text: a page that did not import it would sync the next one over it.
    it.each<{ rewrite: string; run: (opened: Rendered) => Promise<unknown>; revision: number }>([
        {
            rewrite: "written",
            run: ({ service, editor }) =>
                service.rewriteCurrentText(editor.id, namingStart().rewrite),
            revision: 1,
        },
        {
            rewrite: "that gives no text",
            run: ({ service, editor }) =>
                service.rewriteCurrentText(editor.id, async () => ({ result: "kept" })),
            revision: 0,
        },
        {
            rewrite: "written on the text of an outside change that overtook it",
            run: (opened) => {
                overtakenBy(opened, PEER);
                return opened.service.rewriteCurrentText(opened.editor.id, namingStart().rewrite);
            },
            revision: 2,
        },
        {
            rewrite: "that gives no text after an outside change overtook it",
            run: (opened) => {
                overtakenBy(opened, PEER.replace(START, RECEIVED));
                return opened.service.rewriteCurrentText(opened.editor.id, async (text) =>
                    text.includes(RECEIVED) ? { result: "held" } : namingStart().rewrite(text),
                );
            },
            revision: 1,
        },
        {
            rewrite: "the host refused",
            run: (opened) => {
                opened.editor.refusesWrites = true;
                return opened.service.rewriteCurrentText(opened.editor.id, namingStart().rewrite);
            },
            revision: 0,
        },
        {
            rewrite: "given up after three outside changes overtook it",
            run: (opened) => {
                vi.spyOn(opened.host.documents, "write").mockImplementation(async () => {
                    opened.host.store.markHostDocumentUpdated(opened.editor.id);
                    return "stale" as const;
                });
                return opened.service.rewriteCurrentText(opened.editor.id, namingStart().rewrite);
            },
            revision: 3,
        },
        {
            rewrite: "that threw",
            run: ({ service, editor }) =>
                service.rewriteCurrentText(editor.id, () =>
                    Promise.reject(new Error("unparsable")),
                ),
            revision: 0,
        },
        {
            rewrite: "whose write threw",
            run: (opened) => {
                vi.spyOn(opened.host.documents, "write").mockRejectedValueOnce(new Error("disk"));
                return opened.service.rewriteCurrentText(opened.editor.id, namingStart().rewrite);
            },
            revision: 0,
        },
    ])(
        "has the page take edits only once it imported the text a rewrite $rewrite left",
        async ({ run, revision }) => {
            const opened = await openRendered();
            const { host, editor } = opened;

            await run(opened).catch(() => undefined);
            const beforeImport = await host.pageTakesEdit(editor.id);
            host.store.pageImported(editor.id, revision - 1, 100);
            const afterOlderImport = await host.pageTakesEdit(editor.id);
            host.store.pageImported(editor.id, revision, 100);

            expect({
                revision: host.store.currentHostDocumentRevision(editor.id),
                beforeImport,
                afterOlderImport,
                afterImport: await host.pageTakesEdit(editor.id),
            }).toEqual({
                revision,
                beforeImport: false,
                afterOlderImport: false,
                afterImport: true,
            });
        },
    );
});

describe("BpmnModelerService session lifecycle", () => {
    it("does not skip rendering for a disposed session", async () => {
        const { service, editor } = createService(C8_DOC);
        service.disposeSession(editor.id);

        await service.display(editor.id);

        expect(editor.postedOfType("BpmnFileQuery")).toHaveLength(1);
    });
});

describe("BpmnModelerService with a page kept alive behind another tab", () => {
    const START = '<bpmn:startEvent id="StartEvent_1" />';
    const RECEIVED = '<bpmn:startEvent id="StartEvent_1" name="Order received" />';
    const PLACED = '<bpmn:startEvent id="StartEvent_1" name="Order placed" />';
    const merging: BpmnModelerServiceOptions = {
        crossingEdits: MERGE_PORTS,
    };

    async function openHiddenEditor(options: BpmnModelerServiceOptions = {}) {
        const host = createTestHost();
        const service = createServiceFor(host, options);
        const editor = await host.openSession(PATH, [
            new DocumentRenderParticipant(service, ".bpmn", host.notifier),
        ]);
        editor.content = C8_DOC;
        await service.display(editor.id);
        editor.posted.length = 0;
        editor.hidePage({ keep: true });
        return { host, service, editor };
    }

    function renders(editor: { postedOfType: (type: "BpmnFileQuery") => BpmnFileQuery[] }) {
        return editor
            .postedOfType("BpmnFileQuery")
            .map(({ content, documentRevision, hidden }) => ({
                bpmn: content,
                documentRevision,
                hidden,
            }));
    }

    it("posts an outside change to the hidden page marked hidden, and once more unmarked on show", async () => {
        const { host, editor } = await openHiddenEditor();
        const received = C8_DOC.replace(START, RECEIVED);

        editor.changeDocument(received);
        await vi.waitFor(() => expect(renders(editor)).toHaveLength(1));
        editor.showPage();

        await vi.waitFor(() =>
            expect(renders(editor)).toEqual([
                { bpmn: received, documentRevision: 1, hidden: true },
                { bpmn: received, documentRevision: 1, hidden: undefined },
            ]),
        );
        expect(host.notifier.errors).toEqual([]);
    });

    it("posts every outside change made while hidden, marked, and only the newest unmarked on show", async () => {
        const { editor } = await openHiddenEditor();

        editor.changeDocument(C8_DOC.replace(START, RECEIVED));
        editor.changeDocument(C8_DOC.replace(START, PLACED));
        await vi.waitFor(() => expect(renders(editor)).toHaveLength(2));
        editor.showPage();

        await vi.waitFor(() =>
            expect(renders(editor)).toEqual([
                { bpmn: C8_DOC.replace(START, RECEIVED), documentRevision: 1, hidden: true },
                { bpmn: C8_DOC.replace(START, PLACED), documentRevision: 2, hidden: true },
                { bpmn: C8_DOC.replace(START, PLACED), documentRevision: 2, hidden: undefined },
            ]),
        );
    });

    it("answers a page that asks for its document while hidden at once, and again unmarked on show", async () => {
        const { service, editor } = await openHiddenEditor();

        await service.display(editor.id);
        editor.showPage();

        await vi.waitFor(() =>
            expect(renders(editor)).toEqual([
                { bpmn: C8_DOC, documentRevision: 0, hidden: true },
                { bpmn: C8_DOC, documentRevision: 0, hidden: undefined },
            ]),
        );
    });

    it("merges a page edit that crossed an outside change made while hidden, and posts the merge marked hidden", async () => {
        const { host, service, editor } = await openHiddenEditor(merging);
        const PEER_PROCESS = '<bpmn:process id="Process_0vf1lkj" isExecutable="true" name="Peer">';
        editor.changeDocument(C8_DOC.replace(/<bpmn:process [^>]*>/, PEER_PROCESS));
        await vi.waitFor(() => expect(host.store.currentHostDocumentRevision(editor.id)).toBe(1));

        const outcome = await service.sync(editor.id, C8_DOC.replace(START, RECEIVED), 0, C8_DOC);

        expect(outcome).toBe("merged");
        const merged = renders(editor).at(-1);
        expect(merged?.bpmn).toContain(RECEIVED);
        expect(merged?.bpmn).toContain(PEER_PROCESS);
        expect(merged?.hidden).toBe(true);
        expect(merged?.documentRevision).toBe(host.store.currentHostDocumentRevision(editor.id));
    });

    it("imports nothing on a show when nothing changed while hidden", async () => {
        const { editor } = await openHiddenEditor();

        editor.showPage();
        await Promise.resolve();

        expect(editor.posted).toEqual([]);
    });
});

describe("BpmnModelerService answering the page's syncs", () => {
    const START = '<bpmn:startEvent id="StartEvent_1" />';
    const named = (name: string, text = C8_DOC) =>
        text.replace(START, `<bpmn:startEvent id="StartEvent_1" name="${name}" />`);
    const withPeer = (text = C8_DOC) =>
        text.replace(
            /<bpmn:process [^>]*>/,
            '<bpmn:process id="P" isExecutable="true" name="Peer">',
        );
    const merging: BpmnModelerServiceOptions = {
        crossingEdits: MERGE_PORTS,
    };

    async function open(options: BpmnModelerServiceOptions = merging) {
        const host = createTestHost();
        const service = createServiceFor(host, options);
        const participant = new DocumentRenderParticipant(service, ".bpmn", host.notifier);
        const editor = await host.openSession(PATH, [participant]);
        editor.content = C8_DOC;
        await service.display(editor.id);
        const posts = () =>
            editor
                .postedOfType<BpmnFileQuery>("BpmnFileQuery")
                .map(({ content, documentRevision, settledSync }) => ({
                    peer: content.includes('name="Peer"'),
                    own: /StartEvent_1" name="(\w+)"/.exec(content)?.[1],
                    documentRevision,
                    settledSync,
                }));
        const outsideChange = async (text: string) => {
            const before = posts().length;
            editor.changeDocument(text);
            await vi.waitFor(() => expect(posts()).toHaveLength(before + 1));
        };
        return { host, service, editor, posts, outsideChange };
    }

    /** Plays `meanwhile` once the host applied the next write, before the core hears its answer. */
    function duringNextWrite(host: TestHost, meanwhile: () => void): void {
        const write = host.documents.write.bind(host.documents);
        vi.spyOn(host.documents, "write").mockImplementationOnce(async (...args) => {
            const outcome = await write(...args);
            meanwhile();
            return outcome;
        });
    }

    it("names no sync in the first post of a session", async () => {
        const { posts } = await open();

        expect(posts()).toEqual([
            { peer: false, own: undefined, documentRevision: 0, settledSync: null },
        ]);
    });

    it("leaves the field out and answers nothing where the core merges no edit", async () => {
        const { service, editor, posts, outsideChange } = await open({});
        await outsideChange(withPeer());

        expect(await service.sync(editor.id, named("Mine"), 0, C8_DOC, "page:1")).toBe("stale");

        expect(posts()).toHaveLength(2);
        expect(posts().map((post) => post.settledSync)).toEqual([undefined, undefined]);
    });

    it("posts the peer's text without the crossing sync and the merged text with it", async () => {
        const { service, editor, posts, outsideChange } = await open();
        await outsideChange(withPeer());

        expect(await service.sync(editor.id, named("Mine"), 0, C8_DOC, "page:1")).toBe("merged");

        expect(posts().slice(1)).toEqual([
            { peer: true, own: undefined, documentRevision: 1, settledSync: null },
            { peer: true, own: "Mine", documentRevision: 2, settledSync: "page:1" },
        ]);
    });

    it("answers nothing for a sync that crossed nothing, and names it in the next post", async () => {
        const { service, editor, posts, outsideChange } = await open();

        await service.sync(editor.id, named("Mine"), 0, C8_DOC, "page:1");
        expect(posts()).toHaveLength(1);
        await outsideChange(withPeer(named("Mine")));

        expect(posts().at(-1)).toMatchObject({ peer: true, own: "Mine", settledSync: "page:1" });
    });

    it.each([
        { outcome: { refusedMerge: "sameLines" }, theirs: "Theirs", because: "refused" },
        { outcome: "alreadyMerged", theirs: "Mine", because: "already held" },
    ])(
        "answers a crossing sync the document $because with the document again",
        async ({ outcome, theirs }) => {
            const { service, editor, posts, outsideChange } = await open();
            await outsideChange(named(theirs));

            const synced = await service.sync(editor.id, named("Mine"), 0, C8_DOC, "page:1");

            if (typeof outcome === "string") expect(synced).toBe(outcome);
            else expect(synced).toMatchObject(outcome);
            const shown = { peer: false, own: theirs, documentRevision: 1 };
            expect(posts().slice(1)).toEqual([
                { ...shown, settledSync: null },
                { ...shown, settledSync: "page:1" },
            ]);
        },
    );

    it.each([
        { because: "refused", fails: false, outcome: "refused" },
        { because: "threw", fails: true, outcome: "failed" },
    ])(
        "answers a crossing sync whose merged write the host $because",
        async ({ fails, outcome }) => {
            const { host, service, editor, posts, outsideChange } = await open();
            await outsideChange(withPeer());
            const write = vi.spyOn(host.documents, "write");
            if (fails) write.mockRejectedValueOnce(new Error("disk full"));
            else write.mockResolvedValueOnce("refused");

            const synced = await service.sync(editor.id, named("Mine"), 0, C8_DOC, "page:1");

            expect(synced).toBe(outcome);
            expect(posts().slice(2)).toEqual([
                { peer: true, own: undefined, documentRevision: 1, settledSync: "page:1" },
            ]);
        },
    );

    it("counts a refused write that crossed nothing as settled, without an answer", async () => {
        const { host, service, editor, posts, outsideChange } = await open();
        vi.spyOn(host.documents, "write").mockResolvedValueOnce("refused");

        expect(await service.sync(editor.id, named("Mine"), 0, C8_DOC, "page:1")).toBe("refused");
        expect(posts()).toHaveLength(1);
        await outsideChange(withPeer());

        expect(posts().at(-1)?.settledSync).toBe("page:1");
    });

    it("posts a change again that landed while the page's write was being confirmed", async () => {
        const { host, service, editor, posts } = await open();
        duringNextWrite(host, () => editor.changeDocument(withPeer(named("Mine"))));

        await service.sync(editor.id, named("Mine"), 0, C8_DOC, "page:1");

        const shown = { peer: true, own: "Mine", documentRevision: 1 };
        expect(posts().slice(1)).toEqual([
            { ...shown, settledSync: null },
            { ...shown, settledSync: "page:1" },
        ]);
    });

    it("names the syncs of one run one after the other", async () => {
        const { service, editor, posts, outsideChange } = await open();
        await outsideChange(withPeer());

        await service.sync(editor.id, named("One"), 0, C8_DOC, "page:1");
        await service.sync(editor.id, named("Two"), 0, undefined, "page:2");

        expect(posts().slice(2)).toMatchObject([
            { own: "One", settledSync: "page:1" },
            { own: "Two", settledSync: "page:2" },
        ]);
    });

    it("keeps naming the last sync after a save flush, which names none", async () => {
        const { service, editor, posts, outsideChange } = await open();
        await service.sync(editor.id, named("One"), 0, C8_DOC, "page:1");
        await outsideChange(withPeer(named("One")));

        await service.sync(editor.id, named("Two"), 0);

        expect(posts().at(-1)).toMatchObject({ own: "Two", settledSync: "page:1" });
    });

    it("echoes the id of an earlier page load unchanged to the page that replaced it", async () => {
        const { host, service, editor, posts } = await open();
        await service.sync(editor.id, named("Mine"), 0, C8_DOC, "old page:7");

        host.store.pageAskedForDocument(editor.id);
        await service.display(editor.id);

        expect(posts().at(-1)).toMatchObject({ own: "Mine", settledSync: "old page:7" });
    });

    it.each([
        { because: "closed", opensAnother: false },
        { because: "was replaced", opensAnother: true },
    ])(
        "answers nothing and shows no error for an editor that $because while its sync was written",
        async ({ opensAnother }) => {
            const { host, service, editor, posts } = await open();
            const successors: FakeEditorHandle[] = [];
            duringNextWrite(host, () => {
                editor.changeDocument(withPeer(named("Mine")));
                if (opensAnother) {
                    successors.push(host.openEditor(PATH, withPeer()));
                    // The successor's document moved on too, so only its session tells it apart.
                    host.store.markHostDocumentUpdated(editor.id);
                } else host.store.unregister(editor.id, editor);
            });

            await service.sync(editor.id, named("Mine"), 0, C8_DOC, "page:1");

            expect(posts()).toHaveLength(2);
            expect(successors.flatMap((successor) => successor.posted)).toEqual([]);
            expect(host.notifier.errors).toEqual([]);
        },
    );

    it("owes a page hidden meanwhile no document for an answer that repeats the text it was shown", async () => {
        const { host, service, editor, posts, outsideChange } = await open();
        await outsideChange(named("Theirs"));
        editor.hidePage({ keep: true });

        await service.sync(editor.id, named("Mine"), 0, C8_DOC, "page:1");
        expect(posts()).toHaveLength(3);
        expect(host.store.owesDocument(editor.id)).toBe(false);
        editor.showPage();
        await Promise.resolve();

        expect(posts()).toHaveLength(3);
    });

    it("does not park a heavy hidden page for an answer that wrote nothing", async () => {
        const host = createTestHost();
        const flushes = new DocumentFlushService(host.store, host.notifier);
        const pendingEdits = new PendingEditsFlush(
            host.store,
            flushes,
            host.notifier,
            host.droppedEdits,
        );
        const service = createServiceFor(host, {
            ...merging,
            hiddenPages: { flushes, pendingEdits },
        });
        const editor = await host.openSession(PATH, [
            new DocumentRenderParticipant(service, ".bpmn", host.notifier),
        ]);
        editor.content = C8_DOC;
        await service.display(editor.id);
        editor.changeDocument(named("Theirs"));
        await vi.waitFor(() => expect(editor.postedOfType("BpmnFileQuery")).toHaveLength(2));
        host.store.pageImported(editor.id, 1, PARK_ABOVE_MS + 1);
        editor.hidePage({ keep: true });

        await service.sync(editor.id, named("Mine"), 0, C8_DOC, "page:1");

        const answer = editor.postedOfType<BpmnFileQuery>("BpmnFileQuery").at(-1);
        expect(answer).toMatchObject({ settledSync: "page:1", hidden: true });
        expect(editor.postedOfType("FlushDocumentQuery")).toEqual([]);
    });
});

describe("a BPMN editor reopened after one of its file closed", () => {
    async function openEditor(host: TestHost, service: BpmnModelerService) {
        const editor = await host.openSession(PATH, [
            new DocumentRenderParticipant(service, ".bpmn", host.notifier),
        ]);
        editor.content = C8_DOC;
        return editor;
    }

    async function closedWithEdit(options: BpmnModelerServiceOptions) {
        const host = createTestHost({});
        const service = createServiceFor(host, options);
        const closing = await openEditor(host, service);
        await service.sync(closing.id, C7_DOC);
        closing.dispose();
        return { host, service };
    }

    async function firstRender(host: TestHost, service: BpmnModelerService) {
        const reopened = await openEditor(host, service);
        await service.display(reopened.id);
        return reopened.postedOfType<BpmnFileQuery>("BpmnFileQuery")[0];
    }

    it.each([
        { options: { closedHistories: new ClosedEditorHistories() }, told: true },
        { options: {}, told: false },
    ])(
        "tells the page the closed editor held undo history ($options)",
        async ({ options, told }) => {
            const { host, service } = await closedWithEdit(options);

            const query = await firstRender(host, service);

            expect(query.reopenedWithoutHistory).toBe(told);
        },
    );

    it("tells the page nothing at a first open", async () => {
        const host = createTestHost({});
        const service = createServiceFor(host, { closedHistories: new ClosedEditorHistories() });

        const query = await firstRender(host, service);

        expect(query.reopenedWithoutHistory).toBe(false);
    });

    it.each<{ case: string; content: string; outcome: DocumentWriteOutcome }>([
        { case: "refused", content: C7_DOC, outcome: "refused" },
        { case: "stale", content: C7_DOC, outcome: "stale" },
    ])("counts no page edit the host $case", async ({ content, outcome }) => {
        const host = createTestHost({});
        const service = createServiceFor(host, { closedHistories: new ClosedEditorHistories() });
        const closing = await openEditor(host, service);
        vi.spyOn(host.documents, "write").mockResolvedValueOnce(outcome);
        await service.sync(closing.id, content);
        closing.dispose();

        const query = await firstRender(host, service);

        expect(query.reopenedWithoutHistory).toBe(false);
    });

    it("counts a page edit the core merged into a crossing outside change", async () => {
        const host = createTestHost({});
        const service = createServiceFor(host, {
            closedHistories: new ClosedEditorHistories(),
            crossingEdits: MERGE_PORTS,
        });
        const closing = await openEditor(host, service);
        await service.display(closing.id);
        closing.changeDocument(
            C8_DOC.replace(/<bpmn:process [^>]*>/, '<bpmn:process id="Process_1" name="Peer">'),
        );
        await vi.waitFor(() => expect(host.store.currentHostDocumentRevision(closing.id)).toBe(1));
        const named = C8_DOC.replace(
            '<bpmn:startEvent id="StartEvent_1" />',
            '<bpmn:startEvent id="StartEvent_1" name="Order received" />',
        );
        expect(await service.sync(closing.id, named, 0, C8_DOC)).toBe("merged");
        closing.dispose();

        const query = await firstRender(host, service);

        expect(query.reopenedWithoutHistory).toBe(true);
    });

    it("tells every render of the reopened editor, as a page rebuilt later starts empty too", async () => {
        const { host, service } = await closedWithEdit({
            closedHistories: new ClosedEditorHistories(),
        });
        const reopened = await openEditor(host, service);
        await service.display(reopened.id);

        await service.display(reopened.id);

        expect(
            reopened
                .postedOfType<BpmnFileQuery>("BpmnFileQuery")
                .map((query) => query.reopenedWithoutHistory),
        ).toEqual([true, true]);
    });

    it("hands the history's end to an editor that replaces the open one", async () => {
        const host = createTestHost({});
        const service = createServiceFor(host, { closedHistories: new ClosedEditorHistories() });
        const replaced = await openEditor(host, service);
        await service.sync(replaced.id, C7_DOC);

        const query = await firstRender(host, service);

        expect(query.reopenedWithoutHistory).toBe(true);
    });
});
