import { vi } from "vitest";

vi.mock("vscode", () => import("../../../__fixtures__/vscodeEditorTabsFake"));

import { ExtensionContext } from "vscode";

import { describeScriptEditorContract } from "@miragon/bpmn-modeler-core/testing";

import {
    closeTabByUser,
    openFileByUser,
    resetVscodeEditorTabs,
} from "../../../__fixtures__/vscodeEditorTabsFake";
import { VsCodeScriptEditor } from "./VsCodeScriptEditor";

describeScriptEditorContract(
    "VsCodeScriptEditor",
    async ({ scriptFiles, settings, notifier }) => {
        resetVscodeEditorTabs((path) => scriptFiles.readFile(path));
        const scriptEditor = new VsCodeScriptEditor(scriptFiles, settings, notifier);
        scriptEditor.register({ subscriptions: [] } as unknown as ExtensionContext);
        return {
            scriptEditor,
            openFileByUser,
            closeTabByUser: async (filePath) => closeTabByUser(filePath),
        };
    },
);
