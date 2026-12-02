import { scriptIdentityKey } from "@miragon/bpmn-modeler-types";
import type { OpenScriptEditorRef, ScriptKind } from "@miragon/bpmn-modeler-types";

import type { ElementLookup } from "./bpmnTypes";
import {
    OPEN_SCRIPT_EDITORS_CHANGED_EVENT,
    OpenScriptEditorsStore,
} from "./openScriptEditorsStore";
import { OPEN_SCRIPT_EDITORS_STORE } from "./scriptingNames";
import { readScriptContent } from "./scriptModel";

/** Fired when an open script's *model* content diverged from its editor tab. */
export const SCRIPT_SOURCE_CHANGED_EVENT = "scriptEditor.sourceChanged";

/**
 * Payload of {@link SCRIPT_SOURCE_CHANGED_EVENT}. `content === undefined`
 * means the script surface no longer exists (element deleted, listener
 * removed) — the host closes the tab; otherwise the host overwrites the open
 * buffer with the new content.
 */
export interface ScriptSourceChangedEvent {
    readonly elementId: string;
    readonly kind: ScriptKind;
    readonly listenerIndex: number | undefined;
    readonly content: string | undefined;
}

/**
 * bpmn-js DI service that watches the *model side* of every open inline
 * script and reports divergence to the host.
 *
 * The conditional panel lock removes the user as a second writer, but not the
 * command stack: canvas undo/redo (every doc keystroke is an undoable
 * command) and a document reload (git checkout under the editor) rewrite
 * script content underneath the open tab. Without this watcher the next
 * keystroke in the tab would push the stale buffer back and silently revert
 * what the user just asked for.
 *
 * Echo prevention is content-based: {@link noteApplied} records what the
 * host's keystroke stream writes into the model *before* the command fires,
 * so `commandStack.changed` sees model == baseline and stays silent; only
 * genuinely model-originated changes (undo, reload) differ from the baseline.
 */
interface EventBus {
    on(event: string, callback: (event: unknown) => void): void;
    fire(event: string, payload?: unknown): void;
}

interface ImportDoneEvent {
    error?: unknown;
}

export class ScriptSourceWatcher {
    /** Last model content per open script key — the divergence baseline. */
    private lastKnown = new Map<string, string | undefined>();

    // Until an import succeeds every surface reads as absent, which says nothing about an open tab.
    private diagramImported = false;

    static $inject = ["eventBus", "elementRegistry", OPEN_SCRIPT_EDITORS_STORE];

    constructor(
        private readonly eventBus: EventBus,
        private readonly elementRegistry: ElementLookup,
        private readonly store: OpenScriptEditorsStore,
    ) {
        // Baselines are (re)established the moment the open-set changes —
        // i.e. when the host confirms a tab opened/closed — never lazily,
        // or the first undo after opening would go unnoticed.
        eventBus.on(OPEN_SCRIPT_EDITORS_CHANGED_EVENT, () => this.rebaseline());
        eventBus.on("commandStack.changed", () => this.detectChanges());
        // A document reload re-imports the XML without command-stack events.
        eventBus.on("import.done", (event) => {
            if (!(event as ImportDoneEvent | undefined)?.error) {
                this.diagramImported = true;
            }
            this.detectChanges();
        });
    }

    /**
     * Records content the host just streamed into the model (a keystroke from
     * the script tab), so the resulting command-stack event is recognised as
     * an echo rather than a model-side change. Must be called before the
     * moddle write — `commandStack.changed` fires synchronously inside it.
     */
    noteApplied(
        elementId: string,
        kind: ScriptKind,
        listenerIndex: number | undefined,
        content: string,
    ): void {
        const key = scriptIdentityKey({ elementId, kind, listenerIndex });
        if (this.lastKnown.has(key)) {
            this.lastKnown.set(key, content);
        }
    }

    private rebaseline(): void {
        const stillOpen = new Map<string, string | undefined>();
        for (const ref of this.store.all()) {
            const key = scriptIdentityKey(ref);
            if (this.lastKnown.has(key)) {
                stillOpen.set(key, this.lastKnown.get(key));
            }
        }
        this.lastKnown = stillOpen;
        this.baselineNewlyOpened();
    }

    // A surface already gone on first sight (e.g. its task changed type while the
    // webview was hidden) is reported, or nothing would ever close its tab.
    private baselineNewlyOpened(): void {
        for (const ref of this.store.all()) {
            const key = scriptIdentityKey(ref);
            if (this.lastKnown.has(key)) {
                continue;
            }
            const current = this.read(ref);
            if (current === undefined && !this.diagramImported) {
                continue;
            }
            this.lastKnown.set(key, current);
            if (current === undefined) {
                this.reportSourceChanged(ref, undefined);
            }
        }
    }

    private detectChanges(): void {
        this.baselineNewlyOpened();
        for (const ref of this.store.all()) {
            const key = scriptIdentityKey(ref);
            const current = this.read(ref);
            if (!this.lastKnown.has(key) || this.lastKnown.get(key) === current) {
                continue;
            }
            this.lastKnown.set(key, current);
            // Known limitation: renaming an open script's element id makes
            // `read` return `undefined` (the old id no longer resolves), so the
            // tab is closed rather than re-homed onto the new id. Seamless
            // rename would need end-to-end id propagation because the *host*,
            // not the webview, is the source of truth for which id a tab tracks
            // (`OpenScriptEditorsStore` is a mirror the host re-broadcasts). The
            // inline script survives in the diagram under the new id — reopening
            // regenerates the file — so this is a UX gap, not data loss.
            this.reportSourceChanged(ref, current);
        }
    }

    private reportSourceChanged(ref: OpenScriptEditorRef, content: string | undefined): void {
        const event: ScriptSourceChangedEvent = {
            elementId: ref.elementId,
            kind: ref.kind,
            listenerIndex: ref.listenerIndex,
            content,
        };
        this.eventBus.fire(SCRIPT_SOURCE_CHANGED_EVENT, event);
    }

    private read(ref: {
        elementId: string;
        kind: ScriptKind;
        listenerIndex: number | undefined;
    }): string | undefined {
        return readScriptContent(this.elementRegistry, ref.elementId, ref.kind, ref.listenerIndex);
    }
}

/**
 * bpmn-js / didi module exporting the script-source watcher.
 * Register via `additionalModules` when creating the C7 modeler.
 */
export const ScriptSourceWatcherModule = {
    __init__: ["scriptSourceWatcher"],
    scriptSourceWatcher: ["type", ScriptSourceWatcher],
};
