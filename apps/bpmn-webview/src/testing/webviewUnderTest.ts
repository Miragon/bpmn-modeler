import { i18n } from "@miragon/bpmn-modeler-i18n";
import { vi } from "vitest";

import { C7_ORDER_PROCESS_XML } from "../__fixtures__/c7-order-process";
import type { BpmnWebviewHost } from "../port/hostChannel";
import { EmulatedExtensionHost, type EmulatedExtensionHostOptions } from "./emulatedExtensionHost";
import { interceptMethod } from "./interceptMethod";
import { PageListenerScope } from "./pageListenerScope";
import { SurfaceServices } from "./surfaceServices";

// Under the project's 30 s test timeout, so a webview that never settles fails with the reason.
const DEFAULT_READY_TIMEOUT_MS = 20_000;
// globalErrorForwarding.ts in libs/editor-chrome
const UNHANDLED_PAGE_ERROR_PREFIXES = ["Unhandled error:", "Unhandled promise rejection:"];

/**
 * Records the subscriptions made on the page-wide translator while it is open
 * and removes them on close. The mode tabs and the panel header never
 * unsubscribe, so each subscription would keep a disposed webview's modeler
 * and host reachable for the rest of the test page.
 */
function recordTranslatorSubscriptions(): { close(): void } {
    const unsubscribes: Array<() => void> = [];
    const restore = interceptMethod(i18n, "onChange", (subscribe) => (listener) => {
        const unsubscribe = subscribe.call(i18n, listener);
        unsubscribes.push(unsubscribe);
        return unsubscribe;
    });
    return {
        close() {
            restore();
            for (const unsubscribe of unsubscribes.splice(0)) unsubscribe();
        },
    };
}

/** The webview's `bootstrap`, which only `composition/` and specs may import. */
export type StartWebview = (
    host: BpmnWebviewHost,
    options: { extraModules: unknown[]; reload?: () => void },
) => void;

export interface BootWebviewOptions extends EmulatedExtensionHostOptions {
    /** The document the host opens; a small C7 model by default. */
    readonly xml?: string;
    /** A large model takes longer to draw; raise the test's timeout with it. */
    readonly readyTimeoutMs?: number;
    /** For a document the page cannot read: ready once the canvas is mounted, with no shape drawn. */
    readonly drawsNothing?: boolean;
}

/**
 * The real BPMN webview, bootstrapped on the test page against an
 * {@link EmulatedExtensionHost}. One lives at a time: {@link dispose} it, or
 * {@link disposeLive} in `afterEach`.
 */
export class WebviewUnderTest {
    private static live: WebviewUnderTest | undefined;

    readonly host: EmulatedExtensionHost;
    readonly surface = new SurfaceServices();

    // Opened before the bootstrap, which adds its page listeners synchronously.
    private readonly listenerScope = new PageListenerScope();
    private readonly translatorSubscriptions = recordTranslatorSubscriptions();
    private readonly bodyChildrenBeforeBoot = new Set(document.body.children);
    private disposed = false;
    private ready = false;
    private reloads = 0;

    /**
     * Disposes the webview that holds the slot, also one whose test timed out
     * and still runs: its own later `dispose` then does nothing.
     */
    static disposeLive(): void {
        WebviewUnderTest.live?.dispose();
    }

    static async boot(
        start: StartWebview,
        options: BootWebviewOptions = {},
    ): Promise<WebviewUnderTest> {
        if (WebviewUnderTest.live) {
            throw new Error("A webview is still live; dispose it before booting the next");
        }
        const webview = new WebviewUnderTest(start, options);
        WebviewUnderTest.live = webview;
        try {
            await webview.waitUntilReady(
                options.readyTimeoutMs ?? DEFAULT_READY_TIMEOUT_MS,
                options.drawsNothing ?? false,
            );
            if (webview.disposed) throw new Error("The webview was disposed while it booted");
            webview.ready = true;
        } catch (error) {
            webview.dispose();
            throw error;
        }
        return webview;
    }

    private constructor(start: StartWebview, options: BootWebviewOptions) {
        this.host = new EmulatedExtensionHost(options.xml ?? C7_ORDER_PROCESS_XML, options);
        const app = document.createElement("div");
        app.id = "app";
        document.body.append(app);
        // A real reload would reload the test page.
        start(this.host, { extraModules: [this.surface.module], reload: () => this.reloads++ });
    }

    /** How often the page asked to reload, as it does for a text of another engine. */
    get reloadCount(): number {
        return this.reloads;
    }

    /** Shapes are drawn and the panel host no longer reports the surface busy. */
    private async waitUntilReady(timeoutMs: number, drawsNothing: boolean): Promise<void> {
        await vi.waitFor(
            () => {
                // The next webview's DOM would otherwise pass for this one's.
                if (this.disposed) return;
                if (drawsNothing) {
                    if (!document.querySelector("#js-canvas")) throw new Error("No canvas yet");
                    return;
                }
                const panelHost = document.querySelector("#js-properties-panel");
                if (panelHost?.getAttribute("aria-busy") !== "false") {
                    throw new Error("The surface is still busy");
                }
                if (!document.querySelector("#js-canvas .djs-shape")) {
                    throw new Error("No shape is drawn yet");
                }
            },
            { timeout: timeoutMs, interval: 20 },
        );
    }

    /**
     * The errors the page threw and nothing caught, as the webview forwarded
     * them to the output channel. While a webview is live its own error
     * listener takes them, so Vitest fails no test on them: assert on these.
     */
    unhandledPageErrors(): string[] {
        return this.host.loggedErrors.filter((message) =>
            UNHANDLED_PAGE_ERROR_PREFIXES.some((prefix) => message.startsWith(prefix)),
        );
    }

    /**
     * Tears the webview down as a closed VS Code tab would: the host stops
     * delivering, the page hears `pagehide`, its DOM and listeners go, and after
     * the next frame its surface is destroyed. A tab takes the page with it; on
     * a shared test page the surface's page-wide hooks, such as the clipboard
     * polyfill's root registry, would otherwise keep every disposed webview
     * reachable.
     *
     * A webview disposed before it was ready keeps its surface: its bootstrap
     * goes on past `pagehide` and would throw on a destroyed canvas. That
     * surface stays reachable for the rest of the test page.
     */
    dispose(): void {
        // A second pagehide and the body sweep would hit the next webview.
        if (this.disposed) return;
        this.disposed = true;
        this.host.close();
        window.dispatchEvent(new Event("pagehide"));
        // Removing a focused panel field commits its input on blur, which can
        // throw on a broken canvas: the page's own error listener must still count.
        for (const child of [...document.body.children]) {
            if (!this.bodyChildrenBeforeBoot.has(child)) child.remove();
        }
        this.listenerScope.close();
        this.translatorSubscriptions.close();
        // A page that asked to reload keeps its body inert until the reload replaces it.
        document.body.inert = false;
        if (WebviewUnderTest.live === this) WebviewUnderTest.live = undefined;
        if (!this.ready) return;
        // A selection's canvas focus and the resize the DOM removal causes are
        // queued for the next frame and throw on a destroyed canvas.
        requestAnimationFrame(() =>
            setTimeout(() => {
                for (const injector of this.surface.live()) {
                    try {
                        injector.get<{ destroy(): void }>("bpmnjs").destroy();
                    } catch (error) {
                        // The test is over and the destroy only frees memory; a
                        // state its test left broken, such as an open search pad
                        // over a re-imported root, must not fail a later test.
                        console.warn("A disposed webview's surface threw on destroy", error);
                    }
                }
            }),
        );
    }
}
