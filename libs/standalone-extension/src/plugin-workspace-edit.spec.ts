import { describe, expect, it, vi } from "vitest";

// Monaco and Lumino probe these at import; jsdom lacks them.
vi.hoisted(() => {
    document.queryCommandSupported = () => false;
    window.matchMedia = () =>
        ({ matches: false, addEventListener: () => undefined }) as unknown as MediaQueryList;
    Object.defineProperty(globalThis, "DragEvent", {
        configurable: true,
        value: class extends Event {},
    });
});

import * as monaco from "@theia/monaco-editor-core";
import { ResourceEdit } from "@theia/monaco-editor-core/esm/vs/editor/browser/services/bulkEditService.js";
import { MonacoWorkspace } from "@theia/monaco/lib/browser/monaco-workspace";
import { toMonacoWorkspaceEdit } from "@theia/plugin-ext/lib/main/browser/languages-main";

// The path a plugin's `workspace.applyEdit` takes in the frontend: the DTO from the
// plugin host, `$tryApplyWorkspaceEdit`'s conversion, then Theia's bulk edit.
async function applyPluginEdit(
    model: monaco.editor.ITextModel,
    builtOnVersion: number,
    text: string,
): Promise<boolean> {
    const document = { textEditorModel: model };
    const workspace = Object.assign(Object.create(MonacoWorkspace.prototype), {
        textModelService: {
            get: () => document,
            createModelReference: async () => ({ object: document, dispose: () => undefined }),
        },
        editorManager: { all: [] },
        editorPreferences: { get: () => false },
        logger: { error: vi.fn() },
    }) as MonacoWorkspace;
    const workspaceEdit = toMonacoWorkspaceEdit({
        edits: [
            {
                resource: model.uri,
                modelVersionId: builtOnVersion,
                textEdit: { range: model.getFullModelRange(), text },
            },
        ],
    });
    const { isApplied } = await workspace.applyBulkEdit(ResourceEdit.convert(workspaceEdit));
    return isApplied;
}

describe("a plugin's workspace edit", () => {
    it("applies when the document is still at the version the edit was built on", async () => {
        const model = monaco.editor.createModel("page", undefined, monaco.Uri.file("/a.bpmn"));

        expect(await applyPluginEdit(model, model.getVersionId(), "page edit")).toBe(true);
        expect(model.getValue()).toBe("page edit");
        model.dispose();
    });

    it("is refused when the document changed after the edit was built", async () => {
        const model = monaco.editor.createModel("page", undefined, monaco.Uri.file("/b.bpmn"));
        const builtOnVersion = model.getVersionId();
        model.setValue("outside change");

        expect(await applyPluginEdit(model, builtOnVersion, "page edit")).toBe(false);
        expect(model.getValue()).toBe("outside change");
        model.dispose();
    });
});
