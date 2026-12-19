import { describe, expect, it, vi } from "vitest";

import { RequestFocusCommand, TakeFocusQuery } from "@miragon/bpmn-modeler-shared";

import type { EditorHandle } from "../../port/EditorHandle";
import { EditorSessionStore } from "../../service/EditorSessionStore";
import { requestFocusHandler } from "./webviewFocusMessageHandlers";

const EDITOR = "file:///w/a.bpmn";

function setup(isActive: boolean) {
    const handle = {
        id: EDITOR,
        isActive: () => isActive,
        postMessage: vi.fn(async () => true),
    };
    const editorStore = new EditorSessionStore(() => {});
    editorStore.register(handle as unknown as EditorHandle);
    return { handle, handler: requestFocusHandler(editorStore) };
}

describe("requestFocusHandler", () => {
    it("tells the active editor's webview to take focus", async () => {
        const { handle, handler } = setup(true);

        await handler(new RequestFocusCommand(), EDITOR);

        expect(handle.postMessage).toHaveBeenCalledExactlyOnceWith(new TakeFocusQuery());
    });

    it("leaves focus alone for an editor that is not active", async () => {
        const { handle, handler } = setup(false);

        await handler(new RequestFocusCommand(), EDITOR);

        expect(handle.postMessage).not.toHaveBeenCalled();
    });
});
