import { cp, rm } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { ENDPOINT_FILE, LoopbackClient } from "./loopbackClient";

const DRIVER_SOURCES = fileURLToPath(new URL("./driver/", import.meta.url));

interface WindowState {
    windowFocused: boolean;
    activeTab: string | null;
    /** The tabs of each editor group. */
    tabs: { label: string; isDirty: boolean }[][];
}

/** What the driver does in its window; `./driver/extension.cjs` holds the other half. */
interface DriverOperations {
    executeCommand: { payload: { command: string; args: unknown[] }; result: void };
    updateSetting: { payload: { key: string; value: unknown }; result: void };
    closeTabs: { payload: { labels: string[] }; result: void };
    revertAndCloseAllEditors: { payload?: undefined; result: void };
    windowState: { payload?: undefined; result: WindowState };
    unmergedFiles: { payload?: undefined; result: string[] };
    documentTexts: { payload: { scheme: string }; result: OpenDocumentText[] };
    replaceInDocuments: {
        payload: { scheme: string; search: string; replacement: string };
        result: boolean;
    };
    setDocumentText: { payload: { path: string; text: string }; result: boolean };
    takeDocumentChanges: { payload: { path: string }; result: DocumentChangeRecord[] };
}

/**
 * One change of an open document, with VS Code's reason: `undo` or `redo` when
 * its own document undo made it, `edit` for every other edit.
 */
export interface DocumentChangeRecord {
    reason: "undo" | "redo" | "edit";
}

/** An open text document as edited, saved or not. */
export interface OpenDocumentText {
    path: string;
    text: string;
    isDirty: boolean;
}

/** A file's URI as a command argument, which the driver turns into a `vscode.Uri`. */
export function fileUri(path: string): { $fileUri: string } {
    return { $fileUri: path };
}

/** A URI of any scheme as a command argument, which the driver turns into a `vscode.Uri`. */
export function parsedUri(uri: string): { $uri: string } {
    return { $uri: uri };
}

/**
 * Asks the companion extension in `./driver` to act on its window through
 * the VS Code API: run a command by its id, change a setting, close tabs,
 * report the window's state and what Git lists as unmerged, and read or
 * edit the text of open documents of a scheme.
 */
export class VsCodeDriver {
    private constructor(private readonly client: LoopbackClient) {}

    get extensionPath(): string {
        return this.client.extensionPath;
    }

    /** Copies the driver into `sessionRoot`, where the window started on it writes its endpoint. */
    static async install(sessionRoot: string, timeoutMs: number): Promise<VsCodeDriver> {
        const extensionPath = join(sessionRoot, "driver");
        await cp(DRIVER_SOURCES, extensionPath, { recursive: true });
        // The endpoint of an earlier window on this root answers no more.
        await rm(join(extensionPath, ENDPOINT_FILE), { force: true });
        return new VsCodeDriver(new LoopbackClient(extensionPath, timeoutMs, "the smoke driver"));
    }

    /**
     * Waits for the window's extension host, also after a reload, which starts
     * a new one on a new port. A command that awaits a modal dialog never
     * returns, so no test plumbing may run one.
     */
    async call<Name extends keyof DriverOperations>(
        operation: Name,
        payload?: DriverOperations[Name]["payload"],
    ): Promise<DriverOperations[Name]["result"]> {
        return (await this.client.call(operation, payload)) as DriverOperations[Name]["result"];
    }
}
