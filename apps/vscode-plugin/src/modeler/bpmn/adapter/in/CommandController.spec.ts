import { beforeEach, describe, expect, it, vi } from "vitest";

import {
    Command,
    ElementIdProposalsQuery,
    GetDiagramAsSVGCommand,
} from "@miragon/bpmn-modeler-shared";

// A two-language fixture keeps the picker specs independent of the shipped
// catalogue. The literal is inlined because the mock factory is hoisted above
// any top-level binding it might close over.
vi.mock("@miragon/bpmn-modeler-i18n-extras", () => ({
    supportedModelerLanguages: [
        { label: "Deutsch", locale: "de" },
        { label: "English", locale: "en" },
    ],
}));

// Hoisted because `vi.mock` is hoisted above imports; the factory closes over
// these so each test can drive the vscode surface the controller touches.
const showSaveDialogMock = vi.fn();
const executeCommandMock = vi.fn();
const clipboardWriteTextMock = vi.fn();
const configUpdateMock = vi.fn();
const configGetMock = vi.fn();
const getConfigurationMock = vi.fn((_section: string) => ({
    update: configUpdateMock,
    get: configGetMock,
}));
const fsWriteFileMock = vi.fn();
const uriFileMock = vi.fn((path: string) => ({ scheme: "file", path, fsPath: path }));
// Mutable so tests can toggle "no folder open" vs. a folder-backed default URI.
const workspaceState: { folders: readonly { uri: unknown }[] | undefined } = { folders: undefined };

/**
 * Minimal `Uri`-like fake: enough `path`/`with` surface for the new-model
 * commands, which build a save target and re-suffix it when the dialog omits
 * the extension.
 */
function fakeUri(path: string): {
    scheme: string;
    path: string;
    fsPath: string;
    with: (change: { path: string }) => ReturnType<typeof fakeUri>;
} {
    return {
        scheme: "file",
        path,
        fsPath: path,
        with: (change) => fakeUri(change.path),
    };
}

vi.mock("vscode", () => ({
    commands: {
        registerCommand: vi.fn(),
        executeCommand: (...args: unknown[]) => executeCommandMock(...args),
    },
    window: {
        showSaveDialog: (...args: unknown[]) => showSaveDialogMock(...args),
    },
    workspace: {
        get workspaceFolders() {
            return workspaceState.folders;
        },
        getConfiguration: (...args: unknown[]) => getConfigurationMock(...(args as [string])),
        fs: { writeFile: (...args: unknown[]) => fsWriteFileMock(...args) },
    },
    env: { clipboard: { writeText: (...args: unknown[]) => clipboardWriteTextMock(...args) } },
    Uri: {
        file: (path: string) => uriFileMock(path),
        joinPath: (base: { path: string }, ...segments: string[]) =>
            fakeUri(`${base.path}/${segments.join("/")}`),
    },
    ConfigurationTarget: { Global: 1, Workspace: 2, WorkspaceFolder: 3 },
}));

import { supportedModelerLanguages } from "@miragon/bpmn-modeler-i18n-extras";
import {
    BpmnLayoutService,
    ElementIdReviewService,
    FOCUS_BPMN_DIAGRAM_MESSAGE,
    FOCUS_MODELER_MESSAGE,
    getLatestVersion,
    newModelEnginePrompt,
    ModelerLanguageService,
} from "@miragon/bpmn-modeler-core";
import { createTestHost, PromptAnswers } from "@miragon/bpmn-modeler-core/testing";

import { vsCodeModelerPreferences } from "../../../../shared/adapter/out/modelerConfiguration";
import { CommandController } from "./CommandController";

/**
 * Assembles the controller over an in-memory host with `/work/diagram.bpmn` open
 * and active. The document flush reports that editor's session as safe, so a
 * test can replace the session to exercise the stale-session guard.
 */
function createController(promptAnswers: PromptAnswers = {}) {
    const host = createTestHost({ promptAnswers });
    const editor = host.openEditor("/work/diagram.bpmn");
    const textEditor = { toggle: vi.fn().mockResolvedValue(true) };
    const engineSelection = { changeEngineVersion: vi.fn().mockResolvedValue(true) };
    const migrationSvc = { migrateAllDiagrams: vi.fn().mockResolvedValue(true) };
    const documentFlush = {
        flushIntoDocument: vi.fn().mockResolvedValue({ status: "safe" as const, session: editor }),
        release: vi.fn(),
    };

    const controller = new CommandController(
        host.store,
        host.documents,
        host.notifier,
        textEditor as never,
        engineSelection,
        migrationSvc as never,
        host.picker,
        documentFlush as never,
        new BpmnLayoutService(host.store, host.notifier, host.picker),
        new ElementIdReviewService(host.store, host.notifier, {
            show: vi.fn(),
            close: vi.fn(),
            focus: vi.fn(),
        }),
        vsCodeModelerPreferences,
        new ModelerLanguageService(host.picker, vsCodeModelerPreferences, host.notifier),
    );

    return {
        controller,
        host,
        editor,
        notifier: host.notifier,
        textEditor,
        engineSelection,
        migrationSvc,
        picker: host.picker,
        documentFlush,
    };
}

// Builds the SVG reply the webview posts back through the subscription.
function svgReply(svg?: string): GetDiagramAsSVGCommand {
    const cmd = new GetDiagramAsSVGCommand();
    cmd.svg = svg;
    return cmd;
}

beforeEach(() => {
    vi.clearAllMocks();
    workspaceState.folders = undefined;
});

describe("CommandController.toggle", () => {
    it("toggles the text editor for the active document's path", async () => {
        const { controller, host, textEditor } = createController();
        host.openEditor("/work/other.bpmn", "", { focused: true });

        await controller.toggle();

        expect(textEditor.toggle).toHaveBeenCalledWith("/work/other.bpmn");
    });
});

describe("CommandController.reloadModeler", () => {
    it("flushes the active document before reloading its webview", async () => {
        const { controller, editor, documentFlush } = createController();
        let finishFlush: () => void = () => {};
        documentFlush.flushIntoDocument.mockReturnValue(
            new Promise((resolve) => {
                finishFlush = () => resolve({ status: "safe", session: editor });
            }),
        );

        const reloading = Promise.resolve(controller.reloadModeler());

        expect(documentFlush.flushIntoDocument).toHaveBeenCalledWith(editor.id, {
            destructive: true,
        });
        expect(editor.reloadCount).toBe(0);
        finishFlush();
        await reloading;

        expect(editor.reloadCount).toBe(1);
        expect(documentFlush.release).toHaveBeenCalledWith(editor.id, editor);
    });

    it("does not reload when the webview cannot confirm the flush", async () => {
        const { controller, editor, documentFlush } = createController();
        documentFlush.flushIntoDocument.mockResolvedValueOnce({ status: "unavailable" });

        await controller.reloadModeler();

        expect(editor.reloadCount).toBe(0);
    });

    it("does not reload a replacement session with the same editor id", async () => {
        const { controller, host, editor, documentFlush } = createController();
        const replacement = host.openEditor("/work/diagram.bpmn");

        await controller.reloadModeler();

        expect(editor.reloadCount).toBe(0);
        expect(replacement.reloadCount).toBe(0);
        expect(documentFlush.release).toHaveBeenCalledWith(editor.id, editor);
    });

    it("releases the mutation lock and reports the failure as an error when reloading throws", async () => {
        const { controller, editor, notifier, documentFlush } = createController();
        const failure = new Error("reload failed");
        vi.spyOn(editor, "reload").mockImplementation(() => {
            throw failure;
        });

        await controller.reloadModeler();

        expect(documentFlush.release).toHaveBeenCalledWith(editor.id, editor);
        expect(notifier.loggedErrors).toEqual([failure]);
        expect(notifier.infos).toEqual([]);
        expect(notifier.errors).toEqual([expect.stringContaining("reload failed")]);
    });

    it("neither flushes nor reloads a modeler whose page is kept hidden, and hints to focus one", async () => {
        const { controller, editor, notifier, documentFlush } = createController();
        editor.hidePage({ keep: true });

        await controller.reloadModeler();

        expect(documentFlush.flushIntoDocument).not.toHaveBeenCalled();
        expect(editor.reloadCount).toBe(0);
        expect(notifier.infos).toEqual([FOCUS_MODELER_MESSAGE]);
    });
});

describe("CommandController.showLogging", () => {
    it("opens the logging console", () => {
        const { controller, notifier } = createController();

        controller.showLogging();

        expect(notifier.loggingConsoleOpened).toBe(true);
    });
});

describe("CommandController.generateElementIds", () => {
    it("asks the active diagram for the rows of the review of IDs generated from names", async () => {
        const { controller, host, editor, notifier } = createController();
        const focused = host.openEditor("/work/other.bpmn");
        host.store.setActiveEditor(focused.id);

        await controller.generateElementIds();

        expect(focused.postedOfType("ElementIdProposalsQuery")).toEqual([
            new ElementIdProposalsQuery(null),
        ]);
        expect(editor.posted).toEqual([]);
        expect(notifier.infos).toEqual([]);
    });
});

describe("CommandController layout commands", () => {
    it.each(["formatDiagram", "cleanupDiagram", "generateElementIds"] as const)(
        "%s hints to focus a diagram when none is open",
        async (command) => {
            const { controller, host, editor, notifier } = createController();
            host.store.unregister(editor.id, editor);

            await expect(controller[command]()).resolves.toBeUndefined();

            expect(notifier.logged("error")).toEqual([]);
            expect(notifier.infos).toEqual([FOCUS_BPMN_DIAGRAM_MESSAGE]);
        },
    );

    // A page kept hidden would answer from a model older than the document.
    it.each(["formatDiagram", "cleanupDiagram", "generateElementIds"] as const)(
        "%s posts nothing to a diagram whose page is kept hidden and hints to focus one",
        async (command) => {
            const { controller, editor, notifier } = createController();
            editor.hidePage({ keep: true });

            await controller[command]();

            expect(editor.posted).toEqual([]);
            expect(notifier.infos).toEqual([FOCUS_BPMN_DIAGRAM_MESSAGE]);
        },
    );
});

describe("CommandController.changeEngineVersion", () => {
    it("delegates the active editor to the required core dispatcher", async () => {
        const { controller, host, engineSelection } = createController();
        const editor = host.openEditor("/work/request.form", "{}", { focused: true });
        expect(await controller.changeEngineVersion()).toBe(true);
        expect(engineSelection.changeEngineVersion).toHaveBeenCalledExactlyOnceWith(editor.id);
        engineSelection.changeEngineVersion.mockResolvedValueOnce(false);
        expect(await controller.changeEngineVersion()).toBe(false);
    });
});

describe("CommandController.migrateAllDiagrams", () => {
    it("delegates to the migration service", async () => {
        const { controller, migrationSvc } = createController();

        await controller.migrateAllDiagrams();

        expect(migrationSvc.migrateAllDiagrams).toHaveBeenCalledOnce();
    });
});

describe("CommandController.changeLanguage", () => {
    it("offers every supported language as a label/locale pick", async () => {
        const { controller, picker } = createController();

        await controller.changeLanguage();

        const items = (picker.prompts[0].args[0] as { items: unknown[] }).items;
        expect(items).toHaveLength(supportedModelerLanguages.length);
        expect(items[0]).toEqual({
            label: supportedModelerLanguages[0].label,
            description: supportedModelerLanguages[0].locale,
            value: supportedModelerLanguages[0].locale,
        });
    });

    it("writes nothing when the user dismisses the pick", async () => {
        const { controller } = createController();

        await controller.changeLanguage();

        expect(getConfigurationMock).not.toHaveBeenCalled();
        expect(configUpdateMock).not.toHaveBeenCalled();
    });

    it("persists the picked locale for the user without an editor, even with an override", async () => {
        const { controller, editor } = createController({ modelerLanguage: "en" });
        editor.dispose();
        configGetMock.mockReturnValue("en");

        await controller.changeLanguage();

        expect(getConfigurationMock).toHaveBeenCalledWith("miragon.bpmnModeler");
        // ConfigurationTarget.Global === 1 in the mock.
        expect(configUpdateMock).toHaveBeenCalledWith("language", "en", 1);
    });
});

describe("CommandController.toggleLinting", () => {
    it.each([
        { stored: true, reads: "on", written: false },
        { stored: false, reads: "off", written: true },
        { stored: undefined, reads: "on", written: false },
        { stored: 0, reads: "on", written: false },
    ])("flips a stored $stored, which reads $reads, to $written", async ({ stored, written }) => {
        const { controller } = createController();
        configGetMock.mockReturnValue(stored);

        await controller.toggleLinting();

        expect(configGetMock).toHaveBeenCalledWith("linting.enabled");
        expect(configUpdateMock).toHaveBeenCalledWith("linting.enabled", written, 1);
    });
});

describe("CommandController.toggleAutomaticFormPreview", () => {
    it("serializes rapid toggles against the persisted preference", async () => {
        const { controller } = createController();
        let stored = true;
        let finish!: () => void;
        configGetMock.mockImplementation(() => stored);
        configUpdateMock
            .mockImplementationOnce(
                (_key: string, value: boolean) =>
                    new Promise<void>((resolve) => {
                        finish = () => {
                            stored = value;
                            resolve();
                        };
                    }),
            )
            .mockImplementation(async (_key: string, value: boolean) => {
                stored = value;
            });
        const first = controller.toggleAutomaticFormPreview();
        const second = controller.toggleAutomaticFormPreview();
        await vi.waitFor(() => expect(configUpdateMock).toHaveBeenCalledOnce());
        finish();
        await Promise.all([first, second]);
        expect(configUpdateMock.mock.calls.map((call) => call[1])).toEqual([false, true]);
        expect(stored).toBe(true);
    });

    it("logs a failed preference write and permits the next toggle", async () => {
        const { controller, notifier } = createController();
        const failure = new Error("read-only settings");
        configGetMock.mockReturnValue(true);
        configUpdateMock.mockRejectedValueOnce(failure).mockResolvedValue(undefined);
        await expect(controller.toggleAutomaticFormPreview()).rejects.toBe(failure);
        expect(notifier.logged("error")).toEqual([failure.stack]);
        await controller.toggleAutomaticFormPreview();
        expect(configUpdateMock).toHaveBeenCalledTimes(2);
    });
    it.each([true, false, undefined, "false"])(
        "persists the opposite of %s globally without an active editor",
        async (stored) => {
            const { controller, host, editor } = createController();
            host.store.unregister(editor.id, editor);
            let preference: unknown = stored;
            configGetMock.mockImplementation((key: string) =>
                key === "formPreview.automatic" ? preference : undefined,
            );
            configUpdateMock.mockImplementation(async (key: string, value: unknown) => {
                if (key === "formPreview.automatic") preference = value;
            });
            await controller.toggleAutomaticFormPreview();
            const expected = stored === false;
            expect(configUpdateMock).toHaveBeenLastCalledWith("formPreview.automatic", expected, 1);
            await controller.toggleAutomaticFormPreview();
            expect(configUpdateMock).toHaveBeenLastCalledWith(
                "formPreview.automatic",
                !expected,
                1,
            );
            expect(editor.posted).toEqual([]);
        },
    );
});

describe("CommandController SVG request lifecycle", () => {
    it("posts a GetDiagramAsSVGCommand and subscribes to the active editor", () => {
        const { controller, editor } = createController();

        void controller.writeToClipboard();

        expect(editor.posted.map((message) => message.type)).toEqual(["GetDiagramAsSVGCommand"]);
        editor.receive(svgReply("<svg/>"));
        expect(clipboardWriteTextMock).toHaveBeenCalledWith("<svg/>");
    });

    it("reports a rejected SVG request as an error, not with the focus hint", async () => {
        const { controller, editor, notifier } = createController();
        const failure = new Error("Webview disposed");
        vi.spyOn(editor, "postMessage").mockRejectedValue(failure);

        await controller.writeToClipboard();

        expect(notifier.loggedErrors).toEqual([failure]);
        expect(notifier.infos).toEqual([]);
        expect(notifier.errors).toEqual([expect.stringContaining("Webview disposed")]);
    });

    it("drops the reply subscription when posting the SVG request rejects", async () => {
        const { controller, editor } = createController();
        vi.spyOn(editor, "postMessage").mockRejectedValueOnce(new Error("Webview disposed"));

        await controller.writeToClipboard();
        editor.receive(svgReply("<svg/>"));

        expect(clipboardWriteTextMock).not.toHaveBeenCalled();
    });

    it.each(["writeToClipboard", "writeToFile"] as const)(
        "%s asks a diagram whose page is kept hidden for nothing and hints to focus one",
        async (command) => {
            const { controller, editor, notifier } = createController();
            editor.hidePage({ keep: true });

            await controller[command]();

            expect(editor.postedOfType("GetDiagramAsSVGCommand")).toEqual([]);
            expect(notifier.infos).toEqual([FOCUS_BPMN_DIAGRAM_MESSAGE]);
        },
    );

    it("hints to focus a diagram when none is open", async () => {
        const { controller, host, editor, notifier } = createController();
        host.store.unregister(editor.id, editor);

        await expect(controller.writeToClipboard()).resolves.toBeUndefined();

        expect(notifier.infos).toEqual([FOCUS_BPMN_DIAGRAM_MESSAGE]);
    });

    it("takes the reply of the diagram it asked after the target moves to another", async () => {
        const { controller, host, editor } = createController();
        await controller.writeToClipboard();

        const other = host.openEditor("/work/other.bpmn", "", { focused: true });
        other.receive(svgReply("<svg id='other'/>"));
        editor.receive(svgReply("<svg/>"));

        expect(clipboardWriteTextMock).toHaveBeenCalledExactlyOnceWith("<svg/>");
    });

    it("disposes the prior subscription before re-subscribing", () => {
        const { controller, editor } = createController();

        void controller.writeToClipboard();
        void controller.writeToClipboard();
        editor.receive(svgReply("<svg/>"));

        // A leaked first subscription would copy the reply a second time.
        expect(clipboardWriteTextMock).toHaveBeenCalledOnce();
    });

    it("ignores messages that are not a GetDiagramAsSVGCommand", () => {
        const { controller, editor } = createController();
        void controller.writeToClipboard();

        editor.receive({ type: "SomeOtherCommand" } as Command);

        expect(clipboardWriteTextMock).not.toHaveBeenCalled();
        // Still subscribed: the matching reply has not arrived yet.
        editor.receive(svgReply("<svg/>"));
        expect(clipboardWriteTextMock).toHaveBeenCalledWith("<svg/>");
    });

    it("ignores a GetDiagramAsSVGCommand carrying an empty svg but still disposes", () => {
        const { controller, editor } = createController();
        void controller.writeToClipboard();

        editor.receive(svgReply(""));

        expect(clipboardWriteTextMock).not.toHaveBeenCalled();
        // The response arrived, so the subscription is torn down regardless of payload.
        editor.receive(svgReply("<svg/>"));
        expect(clipboardWriteTextMock).not.toHaveBeenCalled();
    });
});

describe("CommandController.writeToClipboard", () => {
    it("writes the received svg to the clipboard and disposes the subscription", () => {
        const { controller, editor } = createController();
        void controller.writeToClipboard();

        editor.receive(svgReply("<svg/>"));
        editor.receive(svgReply("<svg/>"));

        expect(clipboardWriteTextMock).toHaveBeenCalledExactlyOnceWith("<svg/>");
    });

    it("logs a denied clipboard write", async () => {
        const { controller, editor, notifier } = createController();
        const failure = new Error("denied");
        clipboardWriteTextMock.mockRejectedValueOnce(failure);
        void controller.writeToClipboard();

        editor.receive(svgReply("<svg/>"));
        await Promise.resolve();
        await Promise.resolve();

        expect(notifier.loggedErrors).toEqual([failure]);
    });
});

describe("CommandController.writeToFile", () => {
    it("writes the svg to a sibling .svg file and logs the export path", async () => {
        const { controller, editor, notifier } = createController();
        void controller.writeToFile();

        editor.receive(svgReply("<svg/>"));
        // The write + info log run on a microtask chain; flush before asserting.
        await Promise.resolve();
        await Promise.resolve();

        expect(uriFileMock).toHaveBeenCalledWith("/work/diagram.svg");
        const [uriArg, bufferArg] = fsWriteFileMock.mock.calls[0];
        expect((uriArg as { path: string }).path).toBe("/work/diagram.svg");
        expect(Buffer.isBuffer(bufferArg)).toBe(true);
        expect((bufferArg as Buffer).toString()).toBe("<svg/>");
        expect(notifier.logged("info")).toEqual(["Diagram SVG exported to /work/diagram.svg"]);
    });

    it("writes the svg next to the diagram it was requested from when focus moves before the reply", async () => {
        const { controller, host, editor, notifier } = createController();
        void controller.writeToFile();

        host.openEditor("/work/other.bpmn", "", { focused: true });
        editor.receive(svgReply("<svg/>"));
        await Promise.resolve();
        await Promise.resolve();

        const [uriArg] = fsWriteFileMock.mock.calls[0];
        expect((uriArg as { path: string }).path).toBe("/work/diagram.svg");
        expect(notifier.logged("info")).toEqual(["Diagram SVG exported to /work/diagram.svg"]);
    });

    it("logs an error when the file write rejects", async () => {
        const { controller, editor, notifier } = createController();
        const failure = new Error("EACCES");
        fsWriteFileMock.mockRejectedValueOnce(failure);
        void controller.writeToFile();

        editor.receive(svgReply("<svg/>"));
        await Promise.resolve();
        await Promise.resolve();

        expect(notifier.logged("error")).toEqual([failure.stack]);
        expect(notifier.logged("info")).toEqual([]);
    });

    it("does not write a file when the svg payload is empty", () => {
        const { controller, editor } = createController();
        void controller.writeToFile();

        editor.receive(svgReply(""));

        expect(fsWriteFileMock).not.toHaveBeenCalled();
    });
});

describe("CommandController command error surfacing", () => {
    it("logs and rethrows when changeLanguage's config update rejects", async () => {
        const { controller, notifier } = createController({ modelerLanguage: "en" });
        const failure = new Error("update denied");
        configUpdateMock.mockRejectedValueOnce(failure);

        await expect(controller.changeLanguage()).rejects.toThrow(failure);
        expect(notifier.logged("error")).toEqual([failure.stack]);
    });

    it("logs and rethrows when changeEngineVersion rejects", async () => {
        const { controller, engineSelection, notifier } = createController();
        const failure = new Error("engine change failed");
        engineSelection.changeEngineVersion.mockRejectedValueOnce(failure);

        await expect(controller.changeEngineVersion()).rejects.toThrow(failure);
        expect(notifier.logged("error")).toEqual([failure.stack]);
    });
});

describe("CommandController new model save prompts", () => {
    it.each([
        ["newBpmnModel", "New BPMN Model", "BPMN", "bpmn", "new-diagram.bpmn"],
        ["newDmnModel", "New DMN Model", "DMN", "dmn", "new-diagram.dmn"],
        ["newFormModel", "New Camunda Form", "Camunda Form", "form", "new-form.form"],
    ] as const)(
        "renders the exact %s prompt and cancels without side effects",
        async (command, title, filterLabel, extension, filename) => {
            const { controller, picker } = createController();
            showSaveDialogMock.mockResolvedValue(undefined);
            await controller[command]();
            expect(showSaveDialogMock).toHaveBeenLastCalledWith({
                title,
                filters: { [filterLabel]: [extension] },
                defaultUri: undefined,
            });
            workspaceState.folders = [
                { uri: fakeUri("/work/first") },
                { uri: fakeUri("/work/second") },
            ];
            await controller[command]();
            expect(showSaveDialogMock).toHaveBeenLastCalledWith({
                title,
                filters: { [filterLabel]: [extension] },
                defaultUri: expect.objectContaining({ path: `/work/first/${filename}` }),
            });
            expect(picker.prompts).toEqual([]);
            expect(fsWriteFileMock).not.toHaveBeenCalled();
            expect(executeCommandMock).not.toHaveBeenCalled();
        },
    );
});

describe("CommandController.newBpmnModel", () => {
    it("writes and opens nothing when the save dialog is dismissed", async () => {
        const { controller, picker } = createController();
        showSaveDialogMock.mockResolvedValue(undefined);

        await controller.newBpmnModel();

        expect(picker.prompts).toEqual([]);
        expect(fsWriteFileMock).not.toHaveBeenCalled();
        expect(executeCommandMock).not.toHaveBeenCalled();
    });

    it("scaffolds a c7 model at the chosen target and opens it in the bpmn editor", async () => {
        const { controller } = createController({ newModelEngine: "c7" });
        const target = fakeUri("/work/new-diagram.bpmn");
        showSaveDialogMock.mockResolvedValue(target);

        await controller.newBpmnModel();

        expect(fsWriteFileMock).toHaveBeenCalledOnce();
        const [uriArg, bufferArg] = fsWriteFileMock.mock.calls[0];
        expect(uriArg).toBe(target);
        const xml = (bufferArg as Buffer).toString();
        // Namespace + latest-version marker prove the c7 template was seeded.
        expect(xml).toContain("xmlns:camunda");
        expect(xml).toContain(`modeler:executionPlatformVersion="${getLatestVersion("c7")}"`);
        expect(executeCommandMock).toHaveBeenCalledWith(
            "vscode.openWith",
            target,
            "bpmn-modeler.bpmn",
        );
    });

    it("scaffolds an engine-neutral model when the neutral choice is picked", async () => {
        const { controller } = createController({ newModelEngine: "neutral" });
        const target = fakeUri("/work/new-diagram.bpmn");
        showSaveDialogMock.mockResolvedValue(target);

        await controller.newBpmnModel();

        expect(fsWriteFileMock).toHaveBeenCalledOnce();
        const xml = (fsWriteFileMock.mock.calls[0][1] as Buffer).toString();
        expect(xml).not.toContain("modeler:executionPlatform");
        expect(xml).toContain('isExecutable="false"');
        expect(executeCommandMock).toHaveBeenCalledWith(
            "vscode.openWith",
            target,
            "bpmn-modeler.bpmn",
        );
    });

    it("creates nothing and does not rethrow when the engine pick is cancelled", async () => {
        const { controller, picker } = createController();
        showSaveDialogMock.mockResolvedValue(fakeUri("/work/new-diagram.bpmn"));

        await expect(controller.newBpmnModel()).resolves.toBeUndefined();
        expect(picker.prompts).toEqual([{ method: "choose", args: [newModelEnginePrompt()] }]);
        expect(fsWriteFileMock).not.toHaveBeenCalled();
        expect(executeCommandMock).not.toHaveBeenCalled();
    });
});

describe("CommandController.newDmnModel", () => {
    it("scaffolds a dmn model at the chosen target and opens it in the dmn editor", async () => {
        const { controller } = createController();
        const target = fakeUri("/work/new-diagram.dmn");
        showSaveDialogMock.mockResolvedValue(target);

        await controller.newDmnModel();

        const xml = (fsWriteFileMock.mock.calls[0][1] as Buffer).toString();
        expect(xml).toContain("DMN/20191111/MODEL");
        expect(executeCommandMock).toHaveBeenCalledWith(
            "vscode.openWith",
            target,
            "bpmn-modeler.dmn",
        );
    });

    it("appends the extension when the dialog returns a path without one", async () => {
        const { controller } = createController();
        showSaveDialogMock.mockResolvedValue(fakeUri("/work/new-diagram"));

        await controller.newDmnModel();

        const [uriArg] = fsWriteFileMock.mock.calls[0];
        expect((uriArg as { path: string }).path).toBe("/work/new-diagram.dmn");
    });
});

describe("CommandController.newFormModel", () => {
    it("writes a valid default form and opens it in the form editor", async () => {
        const { controller } = createController();
        const target = fakeUri("/work/new-form.form");
        showSaveDialogMock.mockResolvedValue(target);

        await controller.newFormModel();

        const form = JSON.parse((fsWriteFileMock.mock.calls[0][1] as Buffer).toString()) as {
            id: string;
        };
        expect(form.id).toMatch(/^Form_[A-Za-z0-9]{8}$/);
        expect(form).toMatchObject({
            executionPlatform: "Camunda Cloud",
            executionPlatformVersion: "8.10.0",
        });
        expect(executeCommandMock).toHaveBeenCalledWith(
            "vscode.openWith",
            target,
            "bpmn-modeler.form",
        );
    });

    it("creates nothing when the save dialog is dismissed", async () => {
        const { controller } = createController();
        showSaveDialogMock.mockResolvedValue(undefined);

        await controller.newFormModel();

        expect(fsWriteFileMock).not.toHaveBeenCalled();
        expect(executeCommandMock).not.toHaveBeenCalled();
    });

    it("uses new-form.form as the workspace default", async () => {
        const { controller } = createController();
        workspaceState.folders = [{ uri: fakeUri("/work") }];
        showSaveDialogMock.mockResolvedValue(undefined);

        await controller.newFormModel();

        expect(showSaveDialogMock).toHaveBeenCalledWith(
            expect.objectContaining({
                defaultUri: expect.objectContaining({ path: "/work/new-form.form" }),
            }),
        );
    });
});
