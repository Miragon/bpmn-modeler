import { vi } from "vitest";

import { C7_ORDER_PROCESS_XML } from "../__fixtures__/c7-order-process";
import type { BpmnWebviewHost } from "../port/hostChannel";
import { EmulatedExtensionHost, type EmulatedExtensionHostOptions } from "./emulatedExtensionHost";
import { PageListenerScope } from "./pageListenerScope";
import { SurfaceServices } from "./surfaceServices";

// Under Vitest's 15 s test timeout, so a webview that never settles fails with the reason.
const DEFAULT_READY_TIMEOUT_MS = 10_000;

/** The webview's `bootstrap`, which only `composition/` and specs may import. */
export type StartWebview = (host: BpmnWebviewHost, options: { extraModules: unknown[] }) => void;

export interface BootWebviewOptions extends EmulatedExtensionHostOptions {
    /** The document the host opens; a small C7 model by default. */
    readonly xml?: string;
    /** A large model takes longer to draw; raise the test's timeout with it. */
    readonly readyTimeoutMs?: number;
}

/**
 * The real BPMN webview, bootstrapped on the test page against an
 * {@link EmulatedExtensionHost}. One lives at a time: {@link dispose} it in
 * `afterEach`.
 */
export class WebviewUnderTest {
    private static live: WebviewUnderTest | undefined;

    readonly host: EmulatedExtensionHost;
    readonly surface = new SurfaceServices();

    // Opened before the bootstrap, which adds its page listeners synchronously.
    private readonly listenerScope = new PageListenerScope();
    private readonly bodyChildrenBeforeBoot = new Set(document.body.children);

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
            await webview.waitUntilReady(options.readyTimeoutMs);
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
        start(this.host, { extraModules: [this.surface.module] });
    }

    /** Shapes are drawn and the panel host no longer reports the surface busy. */
    async waitUntilReady(timeoutMs = DEFAULT_READY_TIMEOUT_MS): Promise<void> {
        await vi.waitFor(
            () => {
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
     * Tears the webview down as a closed VS Code tab would: the host stops
     * delivering, the page hears `pagehide`, and its listeners and DOM go.
     * The modeler itself stays alive, detached: destroying it under the
     * session's pending timers would throw from them into a later test.
     */
    dispose(): void {
        this.host.close();
        window.dispatchEvent(new Event("pagehide"));
        this.listenerScope.close();
        for (const child of [...document.body.children]) {
            if (!this.bodyChildrenBeforeBoot.has(child)) child.remove();
        }
        if (WebviewUnderTest.live === this) WebviewUnderTest.live = undefined;
    }
}
