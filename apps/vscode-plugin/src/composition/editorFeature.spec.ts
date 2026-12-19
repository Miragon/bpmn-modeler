import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("vscode", () => import("../__fixtures__/vscodeCompositionFake"));

import { ExtensionContext, Uri } from "vscode";

import { DMN_VIEW_TYPE, FORM_VIEW_TYPE, WebviewMessageRouter } from "@miragon/bpmn-modeler-core";
import { SyncDocumentCommand } from "@miragon/bpmn-modeler-shared";
import { FakeEditorHandle } from "@miragon/bpmn-modeler-core/testing";

import { registeredCustomEditors } from "../__fixtures__/vscodeCompositionFake";
import { InMemoryMemento } from "../__fixtures__/vscodeStorage";
import { setContext } from "../shared/adapter/out/extensionContext";
import * as diffFeature from "./diffFeature";
import * as editorFeature from "./editorFeature";
import { buildSharedDeps } from "./sharedDeps";

/** The DMN and Form editors as VS Code's activation registers them. */
function registerEditors() {
    const context = {
        subscriptions: [],
        globalState: new InMemoryMemento(),
        workspaceState: new InMemoryMemento(),
        secrets: {},
        globalStorageUri: Uri.file("/global-storage"),
        extensionUri: Uri.file("/extension"),
    } as unknown as ExtensionContext;
    setContext(context);
    const deps = buildSharedDeps(context);
    const { dmnDiffController } = diffFeature.register(context, deps);
    const { formEditorRoutes } = editorFeature.register(context, deps, { dmnDiffController });
    if (!(formEditorRoutes instanceof WebviewMessageRouter)) {
        throw new Error("The Form editor's routes are no message router.");
    }
    const offer = vi.spyOn(deps.actionNotifier, "offer").mockResolvedValue(undefined);
    return { deps, formRouter: formEditorRoutes, offer };
}

describe("VS Code's Form editor", () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    it("tells the user of an edit the document refused", async () => {
        vi.useFakeTimers();
        const { deps, formRouter, offer } = registerEditors();
        const editor = new FakeEditorHandle("/work/request.form", { content: "{}" });
        editor.refusesWrites = true;
        deps.editorStore.register(editor);

        await formRouter.dispatch(new SyncDocumentCommand('{"components":[]}', 0), editor.id);
        // A notice shows within 1 s of its first drop.
        await vi.advanceTimersByTimeAsync(1_000);

        expect(offer.mock.calls.map(([notice]) => notice.message)).toEqual([
            "Your last edit in request.form could not be written to the file.",
        ]);
    });
});

describe("VS Code's DMN and Form editors", () => {
    it.each([DMN_VIEW_TYPE, FORM_VIEW_TYPE])(
        "lets VS Code tear down the page of a hidden %s editor",
        (viewType) => {
            registerEditors();

            expect(registeredCustomEditors.get(viewType)?.options).toEqual({
                webviewOptions: { retainContextWhenHidden: false },
            });
        },
    );
});
