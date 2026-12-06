/**
 * Bridge interface for clipboard operations routed through the host (e.g. the
 * VS Code extension host) when the webview cannot reach the system clipboard.
 */
export interface ClipboardBridge {
    /** Reads clipboard text from the host. */
    requestClipboard: () => Promise<string>;
    /**
     * Writes text to the system clipboard via the host. May be async; the return
     * is ignored, so a host may fire-and-forget or await internally.
     */
    writeClipboard: (text: string) => void | Promise<void>;
}
