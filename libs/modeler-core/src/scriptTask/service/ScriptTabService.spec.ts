import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
    UpdateOpenScriptEditorsQuery,
    UpdateScriptContentQuery,
    UpdateScriptFormatQuery,
} from "@miragon/bpmn-modeler-shared";

import { EditedElement } from "../../editorSession/domain/documentWrite";
import { ScriptLossCause } from "../../editorSession/domain/droppedEdit";
import { CurrentTextWriter } from "../../editorSession/port/CurrentTextWriter";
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

    describe("a page that takes no edit", () => {
        const scripted = (script: string) => `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="Definitions_1" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:process id="Process_1" isExecutable="true">
    <bpmn:scriptTask id="Task_1" name="Check order" scriptFormat="groovy">
      <bpmn:script>${script}</bpmn:script>
    </bpmn:scriptTask>
  </bpmn:process>
</bpmn:definitions>`;
        const WITHOUT_TASK = scripted("x = 1").replace(
            /<bpmn:scriptTask[\s\S]*<\/bpmn:scriptTask>/,
            "",
        );
        const scriptOf = (xml: string) => /<bpmn:script>([^<]*)<\/bpmn:script>/.exec(xml)?.[1];

        /** A service whose writes land in the diagram's text, as the BPMN editor's own writer does. */
        function createWritingService({ serves = true } = {}) {
            const setup = createService();
            setup.diagram.content = scripted("x = 1");
            const reports: Array<{
                editorId: string;
                element: EditedElement;
                cause: ScriptLossCause;
            }> = [];
            /** How the writer fails: the host refuses the write, or the rewrite throws. */
            const writes: { refuse?: boolean; failure?: Error } = {};
            const writer: CurrentTextWriter = {
                rewriteCurrentText: async (editorId, rewrite) => {
                    if (writes.failure) throw writes.failure;
                    const editor =
                        editorId === setup.diagram.id ? setup.diagram : setup.otherDiagram;
                    const { text, result } = await rewrite(editor.content);
                    if (text === undefined) return { write: "unchanged", result };
                    if (writes.refuse) return { write: "refused", result };
                    editor.content = text;
                    return { write: "written", result };
                },
            };
            setup.scriptTabs.serveDocument(
                {
                    reportUnwrittenScript: (editorId, element, cause) =>
                        reports.push({ editorId, element, cause }),
                },
                serves ? writer : undefined,
            );
            return { ...setup, reports, writes };
        }

        /** Types and pauses; the core's write it starts may still run. */
        async function typedOnly(
            { scriptEditor, taskFile }: ReturnType<typeof createWritingService>,
            content: string,
        ): Promise<void> {
            scriptEditor.typeByUser(taskFile, content);
            await vi.advanceTimersByTimeAsync(SCRIPT_STREAM_DEBOUNCE_MS);
        }

        /** Types, pauses, and waits for the core's write, which parses the XML in real time. */
        async function typed(
            {
                scriptEditor,
                scriptTabs,
                diagram,
                taskFile,
            }: ReturnType<typeof createWritingService>,
            content: string,
        ): Promise<void> {
            scriptEditor.typeByUser(taskFile, content);
            await vi.advanceTimersByTimeAsync(SCRIPT_STREAM_DEBOUNCE_MS);
            await scriptTabs.drain(diagram.id);
        }

        it("writes the edit into the document", async () => {
            const setup = createWritingService();
            await setup.scriptTabs.open(setup.diagram.id, scriptTask());
            setup.diagram.page = "unloaded";

            await typed(setup, "typed while torn down");

            expect(scriptOf(setup.diagram.content)).toBe("typed while torn down");
            expect(setup.reports).toEqual([]);
        });

        it("keeps a script that changed outside, shows it in the tab and reports the edit", async () => {
            const setup = createWritingService();
            await setup.scriptTabs.open(setup.diagram.id, scriptTask());
            setup.diagram.page = "unloaded";
            setup.diagram.content = scripted("theirs");

            await typed(setup, "mine");

            expect(scriptOf(setup.diagram.content)).toBe("theirs");
            expect(setup.scriptEditor.contentUpdates).toEqual([
                { tabPath: setup.taskFile, content: "theirs" },
            ]);
            expect(setup.reports).toEqual([
                {
                    editorId: setup.diagram.id,
                    element: { elementId: "Task_1", elementName: "Check order" },
                    cause: "scriptRefused",
                },
            ]);
            expect(setup.host.notifier.logged("warning")).toEqual([
                "order.bpmn: an edit from a script tab was not written: the document's script of Task_1 changed since the tab last matched it; the tab now shows the document's script.",
            ]);
        });

        it("writes the next edit over the script it showed after a refusal", async () => {
            const setup = createWritingService();
            await setup.scriptTabs.open(setup.diagram.id, scriptTask());
            setup.diagram.page = "unloaded";
            setup.diagram.content = scripted("theirs");
            await typed(setup, "mine");

            await typed(setup, "theirs and mine");

            expect(scriptOf(setup.diagram.content)).toBe("theirs and mine");
            expect(setup.reports).toHaveLength(1);
        });

        it("writes each edit over the one it wrote before", async () => {
            const setup = createWritingService();
            await setup.scriptTabs.open(setup.diagram.id, scriptTask());
            setup.diagram.page = "unloaded";

            await typed(setup, "first");
            await typed(setup, "second");

            expect(scriptOf(setup.diagram.content)).toBe("second");
            expect(setup.reports).toEqual([]);
        });

        it("writes over an edit the page took but never synced before it was torn down", async () => {
            const setup = createWritingService();
            await setup.scriptTabs.open(setup.diagram.id, scriptTask());
            await typed(setup, "taken");
            setup.diagram.page = "unloaded";

            await typed(setup, "written");

            expect(streamedContents(setup.diagram)).toEqual(["taken"]);
            expect(scriptOf(setup.diagram.content)).toBe("written");
            expect(setup.reports).toEqual([]);
        });

        it("writes over the script of a model change the tab took", async () => {
            const setup = createWritingService();
            await setup.scriptTabs.open(setup.diagram.id, scriptTask());
            await setup.scriptTabs.applyModelChange(setup.diagram.id, {
                ...scriptTask(),
                content: "undone",
            });
            setup.diagram.content = scripted("undone");
            setup.diagram.page = "unloaded";

            await typed(setup, "after the undo");

            expect(scriptOf(setup.diagram.content)).toBe("after the undo");
        });

        it("closes the tab of a script gone from the document and says so in the log", async () => {
            const setup = createWritingService();
            await setup.scriptTabs.open(setup.diagram.id, scriptTask());
            setup.diagram.page = "unloaded";
            setup.diagram.content = WITHOUT_TASK;

            await typed(setup, "orphaned");

            expect(setup.diagram.content).toBe(WITHOUT_TASK);
            expect(setup.scriptEditor.closedTabs).toEqual([setup.taskFile]);
            expect(setup.scriptTabs.editorOfTab(setup.taskFile)).toBeUndefined();
            expect(setup.reports).toEqual([]);
            expect(setup.host.notifier.logged("warning")).toEqual([
                "order.bpmn: an edit from a script tab was not written: the document has no script of Task_1 any more; its tab was closed.",
            ]);
        });

        it("writes the edit of an adopted file over whatever script the document holds", async () => {
            const setup = createWritingService();
            await setup.scriptTabs.materialize(setup.diagram.id, scriptTask());
            await setup.scriptEditor.openFileByUser(setup.taskFile);
            setup.diagram.page = "unloaded";
            setup.diagram.content = scripted("theirs");

            await typed(setup, "adopted");

            expect(scriptOf(setup.diagram.content)).toBe("adopted");
            expect(setup.reports).toEqual([]);
        });

        it("writes the last edit of a closed tab, then forgets the tab", async () => {
            const setup = createWritingService();
            await setup.scriptTabs.open(setup.diagram.id, scriptTask());
            setup.diagram.page = "unloaded";
            setup.scriptEditor.typeByUser(setup.taskFile, "last");

            await setup.scriptEditor.closeTabByUser(setup.taskFile);

            expect(scriptOf(setup.diagram.content)).toBe("last");
            expect(setup.scriptTabs.editorOfTab(setup.taskFile)).toBeUndefined();
        });

        const TRIED_AGAIN = "it is tried again when the page loads and before a save or deploy";

        it("reports an edit whose write the document refused, keeps the tab and writes the edit before a save", async () => {
            const setup = createWritingService();
            await setup.scriptTabs.open(setup.diagram.id, scriptTask());
            setup.diagram.page = "unloaded";
            setup.writes.refuse = true;
            await typedOnly(setup, "refused once");
            await vi.waitFor(() => expect(setup.reports).toHaveLength(1));

            setup.writes.refuse = false;
            await setup.scriptTabs.drain(setup.diagram.id);

            expect(scriptOf(setup.diagram.content)).toBe("refused once");
            expect(setup.scriptTabs.editorOfTab(setup.taskFile)).toBe(setup.diagram.id);
            expect(setup.reports).toEqual([
                {
                    editorId: setup.diagram.id,
                    element: { elementId: "Task_1", elementName: "Check order" },
                    cause: "scriptUnwritten",
                },
            ]);
            expect(setup.host.notifier.logged("warning")).toEqual([
                `order.bpmn: an edit from a script tab was not written: the document did not take the write; ${TRIED_AGAIN}.`,
            ]);
        });

        it("reports a write that threw and posts the edit to the page once it loads again, once", async () => {
            const setup = createWritingService();
            const failure = new Error("unparsable content");
            await setup.scriptTabs.open(setup.diagram.id, scriptTask());
            setup.diagram.page = "unloaded";
            setup.writes.failure = failure;
            await typedOnly(setup, "lost for now");

            setup.writes.failure = undefined;
            setup.diagram.page = "shown";
            await setup.scriptTabs.resync(setup.diagram.id);
            await vi.advanceTimersByTimeAsync(SCRIPT_STREAM_DEBOUNCE_MS);
            await setup.scriptTabs.resync(setup.diagram.id);
            await setup.scriptTabs.drain(setup.diagram.id);

            expect(streamedContents(setup.diagram)).toEqual(["lost for now"]);
            expect(setup.host.notifier.loggedErrors).toEqual([failure]);
            expect(setup.reports).toEqual([
                {
                    editorId: setup.diagram.id,
                    element: { elementId: "Task_1" },
                    cause: "scriptUnwritten",
                },
            ]);
            expect(setup.host.notifier.logged("warning")).toEqual([
                `order.bpmn: an edit from a script tab was not written: the write failed; ${TRIED_AGAIN}.`,
            ]);
        });

        it("tries no edit it could not write again over a newer one of the tab", async () => {
            const setup = createWritingService();
            await setup.scriptTabs.open(setup.diagram.id, scriptTask());
            setup.diagram.page = "unloaded";
            setup.writes.failure = new Error("unparsable content");
            await typedOnly(setup, "older");

            setup.writes.failure = undefined;
            setup.diagram.page = "shown";
            setup.scriptEditor.typeByUser(setup.taskFile, "newer");
            await setup.scriptTabs.resync(setup.diagram.id);
            await setup.scriptTabs.drain(setup.diagram.id);
            await vi.advanceTimersByTimeAsync(SCRIPT_STREAM_DEBOUNCE_MS);

            expect(streamedContents(setup.diagram)).toEqual(["newer"]);
        });

        it("tries no edit again that a model change replaced in the tab", async () => {
            const setup = createWritingService();
            await setup.scriptTabs.open(setup.diagram.id, scriptTask());
            setup.diagram.page = "unloaded";
            setup.writes.failure = new Error("unparsable content");
            await typedOnly(setup, "replaced");

            setup.writes.failure = undefined;
            await setup.scriptTabs.applyModelChange(setup.diagram.id, {
                ...scriptTask(),
                content: "undone",
            });
            setup.diagram.content = scripted("undone");
            await setup.scriptTabs.drain(setup.diagram.id);

            expect(scriptOf(setup.diagram.content)).toBe("undone");
            expect(setup.reports).toHaveLength(1);
        });

        it("reports an edit no page took where the core writes no document, and posts it once the page loads", async () => {
            const setup = createWritingService({ serves: false });
            await setup.scriptTabs.open(setup.diagram.id, scriptTask());
            setup.diagram.page = "unloaded";

            await typedOnly(setup, "lost");
            setup.diagram.page = "shown";
            await setup.scriptTabs.resync(setup.diagram.id);
            await vi.advanceTimersByTimeAsync(SCRIPT_STREAM_DEBOUNCE_MS);

            expect(scriptOf(setup.diagram.content)).toBe("x = 1");
            expect(streamedContents(setup.diagram)).toEqual(["lost"]);
            expect(setup.reports).toEqual([
                {
                    editorId: setup.diagram.id,
                    element: { elementId: "Task_1" },
                    cause: "scriptUnwritten",
                },
            ]);
            expect(setup.host.notifier.logged("warning")).toEqual([
                `order.bpmn: an edit from a script tab was not written: no editor page took it, and the core writes no script into this document; ${TRIED_AGAIN}.`,
            ]);
        });

        it("drains every tab of the editor into the document without waiting for the pause", async () => {
            const setup = createWritingService();
            await setup.scriptTabs.open(setup.diagram.id, scriptTask());
            await setup.scriptTabs.open(setup.otherDiagram.id, scriptTask());
            setup.diagram.page = "unloaded";
            setup.scriptEditor.typeByUser(setup.taskFile, "last keystroke");

            await setup.scriptTabs.drain(setup.diagram.id);

            expect(scriptOf(setup.diagram.content)).toBe("last keystroke");
            expect(setup.host.notifier.logged("debug")).toEqual([
                "order.bpmn: drained the script tabs in 0 ms",
            ]);
        });
    });

    describe("a page's report of a script, by the revision it was made on", () => {
        const scripted = (script: string) => `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="Definitions_1" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:process id="Process_1" isExecutable="true">
    <bpmn:scriptTask id="Task_1" name="Check order" scriptFormat="groovy">
      <bpmn:script>${script}</bpmn:script>
    </bpmn:scriptTask>
  </bpmn:process>
</bpmn:definitions>`;
        const scriptOf = (xml: string) => /<bpmn:script>([^<]*)<\/bpmn:script>/.exec(xml)?.[1];

        /** A service whose writes advance the revision and hold the page's edits back, as the BPMN editor's own writer does. */
        function createCountingService({
            beforeWrite = () => Promise.resolve(),
        }: { beforeWrite?: () => Promise<void> } = {}) {
            const setup = createService();
            const { host, diagram, scriptTabs } = setup;
            diagram.content = scripted("x = 1");
            const writer: CurrentTextWriter = {
                rewriteCurrentText: async (editorId, rewrite) => {
                    const session = host.store.captureEditorSession(editorId)!;
                    await beforeWrite();
                    try {
                        const { text, result } = await rewrite(diagram.content);
                        if (text === undefined) return { write: "unchanged", result };
                        diagram.content = text;
                        host.store.markHostDocumentUpdated(editorId);
                        return { write: "written", result };
                    } finally {
                        host.store.coreHandledEdit(editorId, session);
                    }
                },
            };
            scriptTabs.serveDocument({ reportUnwrittenScript: () => undefined }, writer);
            return setup;
        }

        const reported = (content: string | undefined, documentRevision?: number) => ({
            ...scriptTask(),
            content,
            documentRevision,
        });

        async function typed(
            { scriptEditor, taskFile }: ReturnType<typeof createService>,
            content: string,
        ) {
            scriptEditor.typeByUser(taskFile, content);
            await vi.advanceTimersByTimeAsync(SCRIPT_STREAM_DEBOUNCE_MS);
        }

        it("shows an outside change back to the script the tab opened on, reported while the page is behind the core", async () => {
            const setup = createCountingService();
            const { host, diagram, scriptEditor, scriptTabs, taskFile } = setup;
            await scriptTabs.open(diagram.id, scriptTask());
            // The page takes the tab's edit and syncs it at revision 0.
            await typed(setup, "taken");
            diagram.content = scripted("taken");
            host.store.pageImported(diagram.id, 0, 1200);
            // The core handles another tab's edit while the page is parked: revision 1.
            host.store.markHostDocumentUpdated(diagram.id);
            host.store.coreHandledEdit(diagram.id, host.store.captureEditorSession(diagram.id)!);
            const behind = !(await host.pageTakesEdit(diagram.id));
            // File: Revert returns the script to what the tab opened on; the page imports it.
            diagram.content = scripted("x = 1");
            host.store.markHostDocumentUpdated(diagram.id);

            await scriptTabs.applyModelChange(diagram.id, reported("x = 1", 2));
            host.store.pageImported(diagram.id, 2, 1200);
            const shown = [...scriptEditor.contentUpdates];
            // The user types on over the script the tab shows now.
            await typed(setup, "x = 1, more");

            expect(behind).toBe(true);
            expect({
                shown,
                streamed: streamedContents(diagram),
                notices: host.notifier.logged("warning"),
            }).toEqual({
                shown: [{ tabPath: taskFile, content: "x = 1" }],
                streamed: ["taken", "x = 1, more"],
                notices: [],
            });
        });

        it("shows the same report from a page that takes edits", async () => {
            const setup = createCountingService();
            const { host, diagram, scriptEditor, scriptTabs, taskFile } = setup;
            await scriptTabs.open(diagram.id, scriptTask());
            await typed(setup, "taken");
            diagram.content = scripted("x = 1");
            host.store.markHostDocumentUpdated(diagram.id);

            await scriptTabs.applyModelChange(diagram.id, reported("x = 1", 1));

            expect(scriptEditor.contentUpdates).toEqual([{ tabPath: taskFile, content: "x = 1" }]);
        });

        it("ignores a report made on a text older than the core's write of the tab's edit, and keeps a keystroke waiting", async () => {
            const setup = createCountingService();
            const { diagram, scriptEditor, scriptTabs } = setup;
            await scriptTabs.open(diagram.id, scriptTask());
            diagram.page = "unloaded";
            await typed(setup, "written");
            await scriptTabs.drain(diagram.id);
            diagram.page = "shown";
            scriptEditor.typeByUser(setup.taskFile, "written, more");

            await scriptTabs.applyModelChange(diagram.id, reported("x = 1", 0));
            await scriptTabs.applyModelChange(diagram.id, reported("written", 1));
            setup.host.store.pageImported(diagram.id, 1, 1200);
            await vi.advanceTimersByTimeAsync(SCRIPT_STREAM_DEBOUNCE_MS);

            expect(scriptEditor.contentUpdates).toEqual([]);
            expect(streamedContents(diagram)).toEqual(["written, more"]);
        });

        it("judges a report that arrives while the core writes the tab's edit once the write is done", async () => {
            let release = (): void => undefined;
            const gate = new Promise<void>((resolve) => (release = resolve));
            const setup = createCountingService({ beforeWrite: () => gate });
            const { diagram, scriptEditor, scriptTabs } = setup;
            await scriptTabs.open(diagram.id, scriptTask());
            diagram.page = "unloaded";
            scriptEditor.typeByUser(setup.taskFile, "written");
            await vi.advanceTimersByTimeAsync(SCRIPT_STREAM_DEBOUNCE_MS);

            const judged = scriptTabs.applyModelChange(diagram.id, reported("y = 2", 0));
            release();
            await judged;

            expect(scriptOf(diagram.content)).toBe("written");
            expect(scriptEditor.contentUpdates).toEqual([]);
        });

        it("closes no tab for a removal reported on a text older than the core's write", async () => {
            const setup = createCountingService();
            const { diagram, scriptEditor, scriptTabs } = setup;
            await scriptTabs.open(diagram.id, scriptTask());
            diagram.page = "unloaded";
            await typed(setup, "written");
            await scriptTabs.drain(diagram.id);

            await scriptTabs.applyModelChange(diagram.id, reported(undefined, 0));

            expect(scriptEditor.closedTabs).toEqual([]);
            expect(scriptTabs.editorOfTab(setup.taskFile)).toBe(diagram.id);
        });

        // The page reports only what changed against the script it held; it never held the core's write.
        it("shows the script a page held through an import of a newer text that reported no change", async () => {
            const setup = createCountingService();
            const { diagram, scriptEditor, scriptTabs, taskFile } = setup;
            await scriptTabs.open(diagram.id, scriptTask());
            diagram.page = "unloaded";
            await typed(setup, "written");
            await scriptTabs.drain(diagram.id);
            diagram.page = "shown";
            diagram.content = scripted("x = 1");
            setup.host.store.markHostDocumentUpdated(diagram.id);

            await scriptTabs.pageImported(diagram.id, 2);

            expect(scriptOf(diagram.content)).toBe("x = 1");
            expect(scriptEditor.contentUpdates).toEqual([{ tabPath: taskFile, content: "x = 1" }]);
        });

        it("leaves the tab for an import of the core's write that reported no change", async () => {
            const setup = createCountingService();
            const { diagram, scriptEditor, scriptTabs } = setup;
            await scriptTabs.open(diagram.id, scriptTask());
            diagram.page = "unloaded";
            await typed(setup, "written");
            await scriptTabs.drain(diagram.id);
            diagram.page = "shown";
            await scriptTabs.applyModelChange(diagram.id, reported("written", 1));

            await scriptTabs.pageImported(diagram.id, 1);
            await scriptTabs.pageImported(diagram.id, 2);

            expect(scriptEditor.contentUpdates).toEqual([]);
        });

        it("reads nothing into the import of a page that loaded again until it reports a script", async () => {
            const setup = createCountingService();
            const { diagram, scriptEditor, scriptTabs } = setup;
            await scriptTabs.open(diagram.id, scriptTask());
            diagram.page = "unloaded";
            await typed(setup, "written");
            await scriptTabs.drain(diagram.id);
            diagram.page = "shown";

            scriptTabs.pageBooted(diagram.id);
            await scriptTabs.pageImported(diagram.id, 1);

            expect(scriptEditor.contentUpdates).toEqual([]);
        });
    });

    it("locks the open scripts of a page that loaded again", async () => {
        const { diagram, scriptTabs } = createService();
        await scriptTabs.open(diagram.id, scriptTask());
        diagram.posted.length = 0;

        await scriptTabs.resync(diagram.id);

        expect(streamedContents(diagram)).toEqual([]);
        expect(lockedScripts(diagram)).toEqual([["Task_1.groovy"]]);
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
