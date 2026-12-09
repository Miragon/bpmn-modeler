import { i18n } from "@miragon/bpmn-modeler-i18n";
import { afterEach, describe, expect, it, vi } from "vitest";

import { bootstrap } from "../composition/bootstrap";
import { WebviewUnderTest } from "./webviewUnderTest";

// A poll can miss the short gap between the first shape and readiness.
function firstShapeDrawn(): Promise<void> {
    return new Promise((resolve) => {
        const observer = new MutationObserver(() => {
            if (!document.querySelector("#js-canvas .djs-shape")) return;
            observer.disconnect();
            resolve();
        });
        observer.observe(document.body, { childList: true, subtree: true });
    });
}

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)));

/** Outside any webview's listener scope, so it outlives each dispose. */
function recordPageErrors(): { readonly messages: string[]; stop(): void } {
    const messages: string[] = [];
    const record = (event: ErrorEvent) => messages.push(event.message);
    window.addEventListener("error", record);
    return { messages, stop: () => window.removeEventListener("error", record) };
}

describe("the webview under test", () => {
    afterEach(() => {
        WebviewUnderTest.disposeLive();
        vi.restoreAllMocks();
    });

    it("leaves no subscription of a disposed webview on the page-wide translator", async () => {
        const subscribe = i18n.onChange.bind(i18n);
        let liveSubscriptions = 0;
        vi.spyOn(i18n, "onChange").mockImplementation((listener) => {
            const unsubscribe = subscribe(listener);
            let subscribed = true;
            liveSubscriptions++;
            return () => {
                if (subscribed) liveSubscriptions--;
                subscribed = false;
                unsubscribe();
            };
        });

        for (let boot = 0; boot < 2; boot++) {
            const webview = await WebviewUnderTest.boot(bootstrap);
            expect(liveSubscriptions).toBeGreaterThan(0);
            webview.dispose();
            expect(liveSubscriptions).toBe(0);
        }
    });

    it("destroys its surface, which uninstalls the clipboard polyfill's page hook", async () => {
        const webview = await WebviewUnderTest.boot(bootstrap);
        expect(Object.hasOwn(document, "execCommand")).toBe(true);

        webview.dispose();
        await nextFrame();

        expect(Object.hasOwn(document, "execCommand")).toBe(false);
        expect(webview.surface.live()).toEqual([]);
    });

    it("destroys its surface only after the callbacks the surface queued for the next frame", async () => {
        const pageErrors = recordPageErrors();
        try {
            vi.spyOn(document, "hasFocus").mockReturnValue(true);
            const webview = await WebviewUnderTest.boot(bootstrap);
            const registry = webview.surface.get<{ getAll(): unknown[] }>("elementRegistry");
            // Its selection.changed listener focuses the canvas in the next frame.
            webview.surface
                .get<{ select(element: unknown): void }>("selection")
                .select(registry.getAll().at(-1));

            webview.dispose();
            await nextFrame();

            expect(pageErrors.messages).toEqual([]);
            expect(webview.surface.live()).toEqual([]);
        } finally {
            pageErrors.stop();
        }
    });

    it("frees the slot of a webview disposed while it boots", async () => {
        const booting = WebviewUnderTest.boot(bootstrap);
        WebviewUnderTest.disposeLive();

        await expect(booting).rejects.toThrow("disposed while it booted");
        const next = await WebviewUnderTest.boot(bootstrap);
        expect(next.unhandledPageErrors()).toEqual([]);
    });

    it("leaves the next webview alone when a disposed one is disposed again", async () => {
        const first = await WebviewUnderTest.boot(bootstrap);
        first.dispose();
        const second = await WebviewUnderTest.boot(bootstrap);

        first.dispose();

        expect(document.querySelector("#js-canvas .djs-shape")).not.toBeNull();
        await expect(WebviewUnderTest.boot(bootstrap)).rejects.toThrow("still live");
        expect(second.unhandledPageErrors()).toEqual([]);
    });

    it("keeps the surface of a webview disposed after it drew but before it was ready, so its bootstrap throws nothing", async () => {
        const pageErrors = recordPageErrors();
        try {
            const booting = WebviewUnderTest.boot(bootstrap);
            const rejected = expect(booting).rejects.toThrow("disposed while it booted");
            await firstShapeDrawn();
            const panelHost = document.querySelector("#js-properties-panel");
            expect(panelHost?.getAttribute("aria-busy")).toBe("true");

            WebviewUnderTest.disposeLive();
            await rejected;
            const next = await WebviewUnderTest.boot(bootstrap);
            // Without a host the bootstrap finishes once its replies time out.
            await vi.waitFor(() => expect(panelHost?.getAttribute("aria-busy")).toBe("false"), {
                timeout: 15_000,
            });
            await nextFrame();

            expect(pageErrors.messages).toEqual([]);
            expect(next.unhandledPageErrors()).toEqual([]);
        } finally {
            pageErrors.stop();
        }
    });
});
