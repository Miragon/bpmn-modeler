/**
 * Channel between a webview and the host application embedding it.
 *
 * A "host" is whatever product renders the webview — the VS Code extension,
 * the IntelliJ plugin, or the standalone desktop app. Every host exposes the
 * same VS Code-style webview bridge, so the webview talks to all of them
 * through this one interface: send messages to the host and persist a little
 * view state across reloads.
 */
export interface HostApi<T, M> {
    // Properties, not methods: a method's parameters compare bivariantly, so a host
    // narrowed to fewer messages or a narrower state could stand in for a wider one.

    /**
     * Get the persisted state of the webview.
     * @returns `undefined` until the first write, e.g. on a webview's first-ever open
     */
    getState: () => T | undefined;

    /** Replace the persisted state. */
    setState: (state: T) => void;

    /** Merge `state` into the persisted state, or seed it when nothing is saved yet. */
    updateState: (state: Partial<T>) => void;

    postMessage: (message: M) => void;
}

export type WebviewStateHost<T> = Pick<HostApi<T, unknown>, "getState" | "updateState">;
