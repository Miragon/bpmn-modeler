import type { WebviewApi } from "vscode-webview";

import type { HostApi } from "../../port/hostApi";

/**
 * Production {@link HostApi} backed by the host-injected `acquireVsCodeApi()`
 * bridge. VS Code, IntelliJ, and the desktop app all provide this same shim,
 * so this single implementation serves every host.
 */
export class HostApiImpl<T, M> implements HostApi<T, M> {
    private host: WebviewApi<T>;

    constructor() {
        this.host = acquireVsCodeApi();
    }

    getState(): T | undefined {
        return this.host.getState();
    }

    setState(state: T) {
        this.host.setState({
            ...state,
        });
    }

    updateState(state: Partial<T>) {
        this.setState(mergeState(this.getState(), state));
    }

    postMessage(message: M) {
        this.host.postMessage(message);
    }
}

/**
 * Base for development mocks that stand in for a real host, letting a webview
 * run standalone in the browser without any embedding application.
 */
export abstract class MockHostApi<T, M> implements HostApi<T, M> {
    private state: T | undefined;

    getState(): T | undefined {
        return this.state;
    }

    setState(state: T) {
        this.state = state;
        console.debug("[Debug] setState()", this.getState());
    }

    updateState(state: Partial<T>) {
        this.setState(mergeState(this.state, state));
    }

    abstract postMessage(message: M): void;
}

// A first write stores only its partial, so `T` must not require fields that write omits.
function mergeState<T>(saved: T | undefined, partial: Partial<T>): T {
    return { ...saved, ...partial } as T;
}
