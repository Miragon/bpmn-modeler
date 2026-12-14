import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
    UpdateOpenScriptEditorsQuery,
    UpdateScriptContentQuery,
    UpdateScriptFormatQuery,
} from "@miragon/bpmn-modeler-shared";

import { ArtifactService } from "../../kernel/service/ArtifactService";
import { createTestHost } from "../../testing/createTestHost";
import { RecordingScriptEditor } from "../../testing/RecordingScriptEditor";
import { InlineScript } from "../domain/inlineScript";
import { scriptLanguagePrompt } from "../domain/scriptLanguage";
import { ScriptUri } from "../domain/ScriptUri";
import { SCRIPT_STREAM_DEBOUNCE_MS } from "./ScriptContentStream";
import { ScriptFileStore } from "./ScriptFileStore";
import { ScriptTabService } from "./ScriptTabService";
import { ScriptTargetResolver } from "./ScriptTargetResolver";

const DIAGRAM = "/work/order.bpmn";
const OTHER_DIAGRAM = "/work/invoice.bpmn";
const BASE_DIR = "/work/.camunda/tmp/scripting";
const LANGUAGE_PROMPT = scriptLanguagePrompt("").id;

function scriptTask(fields: Partial<InlineScript> = {}): InlineScript {
    return {
        elementId: "Task_1",
        kind: "script-task",
        listenerIndex: undefined,
        eventName: undefined,
        scriptFormat: "groovy",
        content: "x = 1",
        ...fields,
    };
}

function createService() {
    const languageAnswers: Record<string, unknown> = {};
    const host = createTestHost({ folders: ["/work"], promptAnswers: languageAnswers });
    const diagram = host.openEditor(DIAGRAM);
    const otherDiagram = host.openEditor(OTHER_DIAGRAM);
    const scriptFiles = new ScriptFileStore(
        host.store,
        host.workspace,
        host.settings,
        new ArtifactService(host.workspace, host.settings),
        host.notifier,
        "/tmp",
        (path) => path,
    );
    const scriptEditor = new RecordingScriptEditor(scriptFiles);
    const scriptTabs = new ScriptTabService(
        host.store,
        scriptEditor,
        new ScriptTargetResolver(host.store, host.picker, host.notifier),
        scriptFiles,
        host.notifier,
    );
    const taskFile = `${BASE_DIR}/${ScriptUri.hashEditorId(diagram.id)}/Task_1/script-task/Task_1.groovy`;
    return { host, diagram, otherDiagram, scriptEditor, scriptTabs, languageAnswers, taskFile };
}

type Diagram = ReturnType<typeof createService>["diagram"];

const lockedScripts = (diagram: Diagram) =>
    diagram
        .postedOfType<UpdateOpenScriptEditorsQuery>("UpdateOpenScriptEditorsQuery")
        .map(({ openScripts }) => openScripts.map(({ fileName }) => fileName));

const streamedContents = (diagram: Diagram) =>
    diagram
        .postedOfType<UpdateScriptContentQuery>("UpdateScriptContentQuery")
        .map(({ content }) => content);

describe("ScriptTabService", () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    describe("opening a script", () => {
        it("writes its file, opens its tab and locks its field in the webview", async () => {
            const { diagram, scriptEditor, scriptTabs, host, taskFile } = createService();

            await scriptTabs.open(diagram.id, scriptTask());

            expect(host.workspace.files.get(taskFile)).toBe("x = 1");
            expect(scriptEditor.opened.map(({ script }) => script.elementId)).toEqual(["Task_1"]);
            expect(lockedScripts(diagram)).toEqual([["Task_1.groovy"]]);
            expect(scriptTabs.editorOfTab(taskFile)).toBe(diagram.id);
        });

        it("reveals the open tab of a script opened again, and writes nothing", async () => {
            const { diagram, scriptEditor, scriptTabs, host, taskFile } = createService();
            await scriptTabs.open(diagram.id, scriptTask({ content: "in the tab" }));

            await scriptTabs.open(diagram.id, scriptTask({ content: "revealed" }));

            expect(scriptEditor.revealed).toEqual([taskFile]);
            expect(scriptEditor.opened).toHaveLength(1);
            expect(host.workspace.files.get(taskFile)).toBe("in the tab");
        });

        it("asks for a language the model lacks, writes the pick back and opens the tab in it", async () => {
            const { diagram, scriptEditor, scriptTabs, host, languageAnswers } = createService();
            languageAnswers[LANGUAGE_PROMPT] = "python";

            await scriptTabs.open(diagram.id, scriptTask({ scriptFormat: "kotlin" }));

            expect(host.picker.prompts).toEqual([
                { method: "choose", args: [scriptLanguagePrompt("kotlin")] },
            ]);
            expect(diagram.postedOfType("UpdateScriptFormatQuery")).toEqual([
                new UpdateScriptFormatQuery("Task_1", "script-task", undefined, "python"),
            ]);
            expect(lockedScripts(diagram)).toEqual([["Task_1.py"]]);
            expect(scriptEditor.opened).toHaveLength(1);
        });

        it("opens nothing when the language prompt is dismissed", async () => {
            const { diagram, scriptEditor, scriptTabs } = createService();

            await scriptTabs.open(diagram.id, scriptTask({ scriptFormat: "" }));

            expect(scriptEditor.opened).toEqual([]);
            expect(lockedScripts(diagram)).toEqual([]);
        });

        it("reveals a script opened again only once the host has opened its tab", async () => {
            const { diagram, scriptEditor, scriptTabs, taskFile } = createService();
            let showTab = (): void => undefined;
            const tabShown = new Promise<void>((resolve) => (showTab = resolve));
            const steps: string[] = [];
            vi.spyOn(scriptEditor, "openTab").mockImplementation(async () => {
                await tabShown;
                steps.push("opened");
            });
            vi.spyOn(scriptEditor, "revealTab").mockImplementation(async () => {
                steps.push("revealed");
            });

            const firstOpen = scriptTabs.open(diagram.id, scriptTask());
            const secondOpen = scriptTabs.open(diagram.id, scriptTask());
            await vi.advanceTimersByTimeAsync(0);
            showTab();
            await Promise.all([firstOpen, secondOpen]);

            expect(steps).toEqual(["opened", "revealed"]);
            expect(scriptTabs.editorOfTab(taskFile)).toBe(diagram.id);
        });

        it("opens a script opened again itself when the host failed the first open", async () => {
            const { diagram, scriptEditor, scriptTabs, taskFile } = createService();
            let failFirstOpen = (_error: Error): void => undefined;
            const firstOpenFails = new Promise<void>((_, reject) => (failFirstOpen = reject));
            vi.spyOn(scriptEditor, "openTab")
                .mockImplementationOnce(() => firstOpenFails)
                .mockImplementationOnce(async () => undefined);

            const firstOpen = scriptTabs.open(diagram.id, scriptTask());
            const secondOpen = scriptTabs.open(diagram.id, scriptTask());
            await vi.advanceTimersByTimeAsync(0);
            failFirstOpen(new Error("EACCES"));

            await expect(firstOpen).rejects.toThrow("EACCES");
            await secondOpen;
            expect(scriptEditor.openTab).toHaveBeenCalledTimes(2);
            expect(scriptEditor.revealed).toEqual([]);
            expect(scriptTabs.editorOfTab(taskFile)).toBe(diagram.id);
        });

        it("rejects, tracks nothing and locks nothing when the host cannot open the tab", async () => {
            const { diagram, scriptEditor, scriptTabs, taskFile } = createService();
            scriptEditor.openFailure = new Error("EACCES");

            await expect(scriptTabs.open(diagram.id, scriptTask())).rejects.toThrow("EACCES");

            expect(scriptTabs.editorOfTab(taskFile)).toBeUndefined();
            expect(lockedScripts(diagram)).toEqual([]);
        });

        it("streams no edit the host reported while the open it then failed was in flight", async () => {
            const { diagram, scriptEditor, scriptTabs, taskFile } = createService();
            vi.spyOn(scriptEditor, "openTab").mockImplementation(async () => {
                scriptEditor.typeByUser(taskFile, "typed while opening");
                throw new Error("EACCES");
            });

            await expect(scriptTabs.open(diagram.id, scriptTask())).rejects.toThrow("EACCES");
            await vi.advanceTimersByTimeAsync(SCRIPT_STREAM_DEBOUNCE_MS);

            expect(streamedContents(diagram)).toEqual([]);
        });

        it("counts the tab as open while the host still opens it, so its report is no user open", async () => {
            const { diagram, scriptEditor, scriptTabs, taskFile } = createService();
            let reportedOpen: Promise<void> = Promise.resolve();
            vi.spyOn(scriptEditor, "openTab").mockImplementation(async () => {
                reportedOpen = scriptEditor.openFileByUser(taskFile);
            });

            await scriptTabs.open(diagram.id, scriptTask());
            await reportedOpen;

            expect(scriptEditor.adopted).toEqual([]);
            expect(lockedScripts(diagram)).toEqual([["Task_1.groovy"]]);
        });

        it("adopts no own tab the host reports after the model already removed its script", async () => {
            const { diagram, scriptEditor, scriptTabs, taskFile } = createService();
            let reportedOpen: Promise<void> = Promise.resolve();
            vi.spyOn(scriptEditor, "openTab").mockImplementation(async () => {
                reportedOpen = scriptEditor.openFileByUser(taskFile);
            });
            await scriptTabs.open(diagram.id, scriptTask());

            await scriptTabs.applyModelChange(diagram.id, { ...scriptTask(), content: undefined });
            await reportedOpen;

            expect(scriptEditor.adopted).toEqual([]);
            expect(scriptTabs.editorOfTab(taskFile)).toBeUndefined();
        });
    });

    describe("writing a script without a tab", () => {
        it("answers written and writes the model's content", async () => {
            const { diagram, scriptTabs, host, taskFile } = createService();

            await expect(scriptTabs.materialize(diagram.id, scriptTask())).resolves.toEqual({
                kind: "written",
            });
            expect(host.workspace.files.get(taskFile)).toBe("x = 1");
            expect(lockedScripts(diagram)).toEqual([]);
        });

        it("answers cancelled when the language prompt is dismissed, and writes nothing", async () => {
            const { diagram, scriptEditor, scriptTabs } = createService();

            await expect(
                scriptTabs.materialize(diagram.id, scriptTask({ scriptFormat: "" })),
            ).resolves.toEqual({ kind: "cancelled" });
            expect(scriptEditor.written).toEqual([]);
        });

        it("answers alreadyOpen and leaves the file to the tab that owns the script", async () => {
            const { diagram, scriptEditor, scriptTabs } = createService();
            await scriptTabs.open(diagram.id, scriptTask());

            await expect(
                scriptTabs.materialize(diagram.id, scriptTask({ content: "regenerated" })),
            ).resolves.toEqual({ kind: "alreadyOpen" });
            expect(scriptEditor.written).toEqual([]);
        });
    });

    describe("a model change to a script", () => {
        it("replaces what its tab holds and drops the edit still waiting to stream", async () => {
            const { diagram, scriptEditor, scriptTabs, taskFile } = createService();
            await scriptTabs.open(diagram.id, scriptTask());
            scriptEditor.typeByUser(taskFile, "stale");

            await scriptTabs.applyModelChange(diagram.id, { ...scriptTask(), content: "undone" });
            await vi.advanceTimersByTimeAsync(SCRIPT_STREAM_DEBOUNCE_MS);

            expect(scriptEditor.contentUpdates).toEqual([{ tabPath: taskFile, content: "undone" }]);
            expect(streamedContents(diagram)).toEqual([]);
        });

        it("closes the tab of a script the model removed and unlocks its field", async () => {
            const { diagram, scriptEditor, scriptTabs, taskFile } = createService();
            await scriptTabs.open(diagram.id, scriptTask());
            scriptEditor.typeByUser(taskFile, "stale");

            await scriptTabs.applyModelChange(diagram.id, { ...scriptTask(), content: undefined });
            await vi.advanceTimersByTimeAsync(SCRIPT_STREAM_DEBOUNCE_MS);

            expect(scriptEditor.closedTabs).toEqual([taskFile]);
            expect(lockedScripts(diagram).at(-1)).toEqual([]);
            expect(streamedContents(diagram)).toEqual([]);
            expect(scriptTabs.editorOfTab(taskFile)).toBeUndefined();
        });

        it.each([
            { change: "a script with no tab", editor: "diagram", elementId: "Task_2" },
            {
                change: "the same script of another diagram",
                editor: "otherDiagram",
                elementId: "Task_1",
            },
        ] as const)("leaves the tabs alone for $change", async ({ editor, elementId }) => {
            const setup = createService();
            await setup.scriptTabs.open(setup.diagram.id, scriptTask());

            await setup.scriptTabs.applyModelChange(setup[editor].id, {
                ...scriptTask({ elementId }),
                content: undefined,
            });

            expect(setup.scriptEditor.closedTabs).toEqual([]);
            expect(setup.scriptEditor.contentUpdates).toEqual([]);
        });
    });

    describe("what the user does in a tab", () => {
        it("streams a burst of typing into the model as one update", async () => {
            const { diagram, scriptEditor, scriptTabs, taskFile } = createService();
            await scriptTabs.open(diagram.id, scriptTask());

            scriptEditor.typeByUser(taskFile, "a");
            scriptEditor.typeByUser(taskFile, "ab");
            await vi.advanceTimersByTimeAsync(SCRIPT_STREAM_DEBOUNCE_MS);

            expect(streamedContents(diagram)).toEqual(["ab"]);
        });

        it("streams nothing from a tab it does not track", async () => {
            const { diagram, scriptEditor, taskFile } = createService();

            scriptEditor.typeByUser(taskFile, "a");
            await vi.advanceTimersByTimeAsync(SCRIPT_STREAM_DEBOUNCE_MS);

            expect(streamedContents(diagram)).toEqual([]);
        });

        it("streams the last edit of a closed tab, then forgets the tab and unlocks its field", async () => {
            const { diagram, scriptEditor, scriptTabs, taskFile } = createService();
            await scriptTabs.open(diagram.id, scriptTask());
            scriptEditor.typeByUser(taskFile, "last");

            await scriptEditor.closeTabByUser(taskFile);

            expect(streamedContents(diagram)).toEqual(["last"]);
            expect(lockedScripts(diagram).at(-1)).toEqual([]);
            await expect(scriptTabs.materialize(diagram.id, scriptTask())).resolves.toEqual({
                kind: "written",
            });
        });

        it("adopts a script file the user opens from its editor's script folder", async () => {
            const { diagram, scriptEditor, scriptTabs, taskFile } = createService();
            await scriptTabs.materialize(diagram.id, scriptTask());

            await scriptEditor.openFileByUser(taskFile);
            scriptEditor.typeByUser(taskFile, "typed");
            await vi.advanceTimersByTimeAsync(SCRIPT_STREAM_DEBOUNCE_MS);

            expect(scriptEditor.adopted).toEqual([taskFile]);
            expect(lockedScripts(diagram)).toEqual([["Task_1.groovy"]]);
            expect(streamedContents(diagram)).toEqual(["typed"]);
        });

        it.each([
            {
                file: "outside the script folder",
                folder: "/work/docs/tmp/scripting",
                hashOf: DIAGRAM,
            },
            { file: "of no live editor", folder: BASE_DIR, hashOf: "file:///work/closed.bpmn" },
        ])("ignores a file $file", async ({ folder, hashOf }) => {
            const { diagram, scriptEditor, host } = createService();
            const hash = ScriptUri.hashEditorId(hashOf.startsWith("/") ? diagram.id : hashOf);
            const filePath = `${folder}/${hash}/Task_1/script-task/Task_1.groovy`;
            await host.workspace.writeFile(filePath, "x");

            await scriptEditor.openFileByUser(filePath);

            expect(scriptEditor.adopted).toEqual([]);
            expect(lockedScripts(diagram)).toEqual([]);
        });

        it("adopts no file whose script already has a tab", async () => {
            const { diagram, scriptEditor, scriptTabs, taskFile } = createService();
            await scriptTabs.open(diagram.id, scriptTask());

            await scriptEditor.openFileByUser(taskFile);

            expect(scriptEditor.adopted).toEqual([]);
            expect(lockedScripts(diagram)).toEqual([["Task_1.groovy"]]);
        });

        it("streams no edit the host reported while the adoption it then failed was in flight", async () => {
            const { diagram, scriptEditor, scriptTabs, taskFile } = createService();
            await scriptTabs.materialize(diagram.id, scriptTask());
            vi.spyOn(scriptEditor, "adoptTab").mockImplementation(async () => {
                scriptEditor.typeByUser(taskFile, "typed while adopting");
                throw new Error("unreadable");
            });

            await scriptEditor.openFileByUser(taskFile);
            await vi.advanceTimersByTimeAsync(SCRIPT_STREAM_DEBOUNCE_MS);

            expect(streamedContents(diagram)).toEqual([]);
        });

        it("logs a file the host cannot adopt and tracks nothing", async () => {
            const { diagram, scriptEditor, scriptTabs, host, taskFile } = createService();
            await scriptTabs.materialize(diagram.id, scriptTask());
            scriptEditor.adoptFailure = new Error("unreadable");

            await scriptEditor.openFileByUser(taskFile);

            expect(host.notifier.loggedErrors.map((error) => error.message)).toEqual([
                "unreadable",
            ]);
            expect(scriptTabs.editorOfTab(taskFile)).toBeUndefined();
            expect(lockedScripts(diagram)).toEqual([]);
        });
    });

    describe("a webview that was unloaded", () => {
        async function typeWhileHidden() {
            const setup = createService();
            await setup.scriptTabs.open(setup.diagram.id, scriptTask());
            setup.diagram.page = "unloaded";
            setup.scriptEditor.typeByUser(setup.taskFile, "typed while hidden");
            await vi.advanceTimersByTimeAsync(SCRIPT_STREAM_DEBOUNCE_MS);
            setup.diagram.page = "shown";
            setup.diagram.posted.length = 0;
            return setup;
        }

        it("gets the edits it missed on its reload, then locks its open scripts again", async () => {
            const { diagram, scriptTabs } = await typeWhileHidden();

            await scriptTabs.resync(diagram.id);

            expect(streamedContents(diagram)).toEqual(["typed while hidden"]);
            expect(lockedScripts(diagram).at(-1)).toEqual(["Task_1.groovy"]);
        });

        it("only locks its open scripts again on a reload with nothing missed", async () => {
            const { diagram, scriptTabs } = createService();
            await scriptTabs.open(diagram.id, scriptTask());
            diagram.posted.length = 0;

            await scriptTabs.resync(diagram.id);

            expect(streamedContents(diagram)).toEqual([]);
            expect(lockedScripts(diagram)).toEqual([["Task_1.groovy"]]);
        });

        it("keeps a tab closed meanwhile until the reload replayed it, then forgets it", async () => {
            const { diagram, scriptEditor, scriptTabs, taskFile } = await typeWhileHidden();
            await scriptEditor.closeTabByUser(taskFile);
            expect(scriptTabs.editorOfTab(taskFile)).toBe(diagram.id);

            await scriptTabs.resync(diagram.id);

            expect(streamedContents(diagram)).toEqual(["typed while hidden"]);
            expect(scriptTabs.editorOfTab(taskFile)).toBeUndefined();
            expect(lockedScripts(diagram).at(-1)).toEqual([]);
        });

        it("keeps a tab whose closing flush found it unloaded until the reload replayed it", async () => {
            const { diagram, scriptEditor, scriptTabs, taskFile } = createService();
            await scriptTabs.open(diagram.id, scriptTask());
            diagram.page = "unloaded";
            scriptEditor.typeByUser(taskFile, "typed");

            await scriptEditor.closeTabByUser(taskFile);
            expect(scriptTabs.editorOfTab(taskFile)).toBe(diagram.id);
            diagram.page = "shown";
            diagram.posted.length = 0;
            await scriptTabs.resync(diagram.id);

            expect(streamedContents(diagram)).toEqual(["typed"]);
            expect(scriptTabs.editorOfTab(taskFile)).toBeUndefined();
        });

        it("sends no duplicate of an edit still waiting to stream when the replay carried it", async () => {
            const { diagram, scriptEditor, scriptTabs, taskFile } = await typeWhileHidden();
            scriptEditor.typeByUser(taskFile, "pending");

            await scriptTabs.resync(diagram.id);
            await vi.advanceTimersByTimeAsync(SCRIPT_STREAM_DEBOUNCE_MS);

            expect(streamedContents(diagram)).toEqual(["pending"]);
        });

        it("replays again on the next reload when it hid again before the replay", async () => {
            const { diagram, scriptTabs } = await typeWhileHidden();
            diagram.page = "unloaded";
            await scriptTabs.resync(diagram.id);
            diagram.page = "shown";

            await scriptTabs.resync(diagram.id);

            expect(streamedContents(diagram)).toEqual(["typed while hidden"]);
        });
    });

    describe("a page kept hidden and owed its document", () => {
        const DOCUMENT = new UpdateOpenScriptEditorsQuery([]);

        async function hiddenWithTab({ owedDocument = true } = {}) {
            const setup = createService();
            const { host, diagram, scriptTabs } = setup;
            const paid: string[] = [];
            host.store.subscribeToOwedPostEvent(diagram.id, "document", () => {
                paid.push("document");
                void host.store.postDocumentRender(diagram.id, DOCUMENT);
            });
            host.store.subscribeToOwedPostEvent(diagram.id, "scriptEdits", () => {
                paid.push("scriptEdits");
                void scriptTabs.replayHeldEdits(diagram.id);
            });
            await scriptTabs.open(diagram.id, scriptTask());
            diagram.hidePage({ keep: true });
            if (owedDocument) await host.store.postDocumentRender(diagram.id, DOCUMENT);
            diagram.posted.length = 0;
            return { ...setup, paid };
        }

        async function typeTwice({
            scriptEditor,
            taskFile,
        }: {
            scriptEditor: RecordingScriptEditor;
            taskFile: string;
        }) {
            scriptEditor.typeByUser(taskFile, "first");
            await vi.advanceTimersByTimeAsync(SCRIPT_STREAM_DEBOUNCE_MS);
            scriptEditor.typeByUser(taskFile, "second");
            await vi.advanceTimersByTimeAsync(SCRIPT_STREAM_DEBOUNCE_MS);
        }

        it("holds the edits while hidden and replays the tab once after the document when shown", async () => {
            const setup = await hiddenWithTab();
            const { diagram, paid } = setup;
            await typeTwice(setup);
            const whileHidden = streamedContents(diagram);

            diagram.showPage();
            await vi.advanceTimersByTimeAsync(0);

            expect({ whileHidden, paid, posted: diagram.posted.map(({ type }) => type) }).toEqual({
                whileHidden: [],
                paid: ["document", "scriptEdits"],
                posted: ["UpdateOpenScriptEditorsQuery", "UpdateScriptContentQuery"],
            });
            expect(streamedContents(diagram)).toEqual(["second"]);
        });

        it("streams the edits as they come when the page is owed no document", async () => {
            const setup = await hiddenWithTab({ owedDocument: false });
            await typeTwice(setup);

            expect(streamedContents(setup.diagram)).toEqual(["first", "second"]);
        });

        it("keeps a tab closed meanwhile until the replay, then forgets it", async () => {
            const setup = await hiddenWithTab();
            const { diagram, scriptEditor, scriptTabs, taskFile } = setup;
            scriptEditor.typeByUser(taskFile, "typed");
            await scriptEditor.closeTabByUser(taskFile);
            expect(scriptTabs.editorOfTab(taskFile)).toBe(diagram.id);

            diagram.showPage();
            await vi.advanceTimersByTimeAsync(0);

            expect(streamedContents(diagram)).toEqual(["typed"]);
            expect(scriptTabs.editorOfTab(taskFile)).toBeUndefined();
        });

        it("sends no duplicate of an edit still waiting to stream when the replay carried it", async () => {
            const setup = await hiddenWithTab();
            const { diagram, scriptEditor, taskFile } = setup;
            await typeTwice(setup);
            scriptEditor.typeByUser(taskFile, "pending");

            diagram.showPage();
            await vi.advanceTimersByTimeAsync(SCRIPT_STREAM_DEBOUNCE_MS);

            expect(streamedContents(diagram)).toEqual(["pending"]);
        });

        it("logs a tab it cannot read", async () => {
            const setup = await hiddenWithTab();
            const { diagram, host, scriptEditor } = setup;
            await typeTwice(setup);
            const failure = new Error("tab gone");
            vi.spyOn(scriptEditor, "readTabContent").mockRejectedValueOnce(failure);

            diagram.showPage();
            await vi.advanceTimersByTimeAsync(0);

            expect(streamedContents(diagram)).toEqual([]);
            expect(host.notifier.loggedErrors).toEqual([failure]);
        });
    });

    it("hands the editor's changed process variables to its own tabs", async () => {
        const { diagram, otherDiagram, scriptEditor, scriptTabs, taskFile } = createService();
        await scriptTabs.open(diagram.id, scriptTask());
        await scriptTabs.open(otherDiagram.id, scriptTask());

        scriptTabs.variablesChanged(diagram.id);

        expect(scriptEditor.variablePushes).toEqual([
            { editorId: diagram.id, tabPaths: [taskFile] },
        ]);
    });

    describe("a closed editor", () => {
        it("closes its own tabs and forgets them, and keeps another editor's", async () => {
            const { diagram, otherDiagram, scriptEditor, scriptTabs, taskFile } = createService();
            await scriptTabs.open(diagram.id, scriptTask());
            await scriptTabs.open(otherDiagram.id, scriptTask());

            scriptTabs.disposeEditor(diagram.id);

            expect(scriptEditor.closedEditors).toEqual([diagram.id]);
            expect(scriptTabs.editorOfTab(taskFile)).toBeUndefined();
            await expect(scriptTabs.materialize(otherDiagram.id, scriptTask())).resolves.toEqual({
                kind: "alreadyOpen",
            });
        });

        it("drops the edit still waiting to stream", async () => {
            const { diagram, scriptEditor, scriptTabs, taskFile } = createService();
            await scriptTabs.open(diagram.id, scriptTask());
            scriptEditor.typeByUser(taskFile, "last");

            scriptTabs.disposeEditor(diagram.id);
            await vi.advanceTimersByTimeAsync(SCRIPT_STREAM_DEBOUNCE_MS);

            expect(streamedContents(diagram)).toEqual([]);
        });
    });
});
