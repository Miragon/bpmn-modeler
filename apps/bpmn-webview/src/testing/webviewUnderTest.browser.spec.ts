import { i18n } from "@miragon/bpmn-modeler-i18n";
import { afterEach, describe, expect, it, vi } from "vitest";

import { bootstrap } from "../composition/bootstrap";
import { WebviewUnderTest } from "./webviewUnderTest";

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

        expect(Object.hasOwn(document, "execCommand")).toBe(false);
        expect(webview.surface.live()).toEqual([]);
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
});
