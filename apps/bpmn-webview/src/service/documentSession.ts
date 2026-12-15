import {
    createResolver,
    type InertLock,
    type InertLockGroup,
    type ReadabilityChange,
    WebviewDocumentSync,
} from "@miragon/bpmn-modeler-editor-chrome";
import {
    type BpmnFileQuery,
    type FlushDocumentQuery,
    type FocusElementQuery,
    type LanguageQuery,
    LogErrorCommand,
    type ReleaseDocumentFlushQuery,
} from "@miragon/bpmn-modeler-shared";
import {
    type DetectedEngine,
    type EngineSwitch,
    engineSwitchFor,
} from "@miragon/bpmn-modeler-types";

import type {
    BpmnDocumentSurface,
    BpmnPageLifecycle,
    Translator,
} from "../port/documentSessionPorts";
import type { HostChannel } from "../port/hostChannel";

interface BpmnDocumentSessionPorts {
    readonly surface: BpmnDocumentSurface;
    readonly page: BpmnPageLifecycle;
    readonly translator: Translator;
    readonly pageInertLocks: InertLockGroup;
    /** Hears when the host's text becomes unreadable or readable again. */
    readonly onReadabilityChanged?: (change: ReadabilityChange) => void;
}

interface DocumentSessionHandlers {
    BpmnFileQuery(query: BpmnFileQuery): Promise<void>;
    LanguageQuery(query: LanguageQuery): Promise<void>;
    FocusElementQuery(query: FocusElementQuery): Promise<void>;
    FlushDocumentQuery(query: FlushDocumentQuery): Promise<void>;
    ReleaseDocumentFlushQuery(query: ReleaseDocumentFlushQuery): Promise<void>;
}

/**
 * The BPMN webview's document lifecycle on top of the shared
 * {@link WebviewDocumentSync}: the engine-reload latch, and actions (language
 * refresh, focus) deferred until the modeler is ready.
 */
export class BpmnDocumentSession {
    readonly document: WebviewDocumentSync;
    private readonly initialHostFile = createResolver<BpmnFileQuery>();
    private latestFile: BpmnFileQuery | undefined;
    // The surface was built for the initial file's engine; a readable text of another engine reloads the page.
    private documentEngine: DetectedEngine;
    private initialized = false;
    private canImportHostUpdates = false;
    private engineReloadPending = false;
    private refreshDiagramWhenReady = false;
    private pendingFocusId: string | undefined;
    private pendingActionDrain: Promise<void> | undefined;
    // Set while the boot waits, after a failed first import, for the host's next file.
    private nextHostFile: ReturnType<typeof createResolver<BpmnFileQuery>> | undefined;
    // SPIKE #3144: whether the last render the page took carried the hidden mark.
    private spikeSawHidden = false;

    // Never released: the page stays locked until the reload replaces it.
    private readonly engineReloadLock: InertLock;

    private readonly surface: BpmnDocumentSurface;
    private readonly page: BpmnPageLifecycle;
    private readonly translator: Translator;

    readonly handlers: DocumentSessionHandlers = {
        BpmnFileQuery: (query) => this.receiveHostFile(query),
        LanguageQuery: (query) => this.applyLanguage(query.locale),
        FocusElementQuery: (query) => this.focusElement(query.elementId),
        FlushDocumentQuery: (query) => this.document.respondToFlush(query),
        ReleaseDocumentFlushQuery: (query) => this.document.respondToFlush(query),
    };

    constructor(
        private readonly host: HostChannel,
        {
            surface,
            page,
            translator,
            pageInertLocks,
            onReadabilityChanged,
        }: BpmnDocumentSessionPorts,
    ) {
        this.surface = surface;
        this.page = page;
        this.translator = translator;
        this.document = new WebviewDocumentSync(host, {
            surface,
            flushLock: pageInertLocks.createLock(),
            isReady: () => this.initialized,
            onReadabilityChanged,
        });
        this.engineReloadLock = pageInertLocks.createLock();
    }

    get latestHostFile(): BpmnFileQuery | undefined {
        return this.latestFile;
    }

    /** The document the live surface holds, as last imported or synced; `undefined` before the first import. */
    get latestDocument(): { readonly content: string | undefined } | undefined {
        return this.document.lastDocument();
    }

    get isReloadingForEngine(): boolean {
        return this.engineReloadPending;
    }

    waitForInitialHostFile(): Promise<BpmnFileQuery | undefined> {
        return this.initialHostFile.wait();
    }

    async receiveHostFile(query: BpmnFileQuery): Promise<void> {
        const documentRevision = query.documentRevision ?? 0;
        const receipt = this.document.receive(documentRevision);
        // SPIKE #3144: counts every document render the page takes, with its receipt and hidden mark.
        const spikeHidden = (
            query as { spikeHidden?: { mode: "cadence" | "post-only"; floorMs: number; factor: number } }
        ).spikeHidden;
        ((globalThis as { __spike3144Received?: unknown[] }).__spike3144Received ??= []).push({
            revision: documentRevision,
            receipt,
            at: Date.now(),
            hidden: spikeHidden?.mode,
        });
        if (receipt === "stale") return;
        this.latestFile = query;
        // SPIKE #3144: the first unmarked render after hidden ones is the show; it imports at once, if behind.
        const spikeShown = !spikeHidden && this.spikeSawHidden;
        if (spikeHidden) this.spikeSawHidden = true;
        else this.spikeSawHidden = false;
        if (spikeHidden?.mode === "post-only" && this.canImportHostUpdates) return;
        if (
            spikeShown &&
            this.canImportHostUpdates &&
            documentRevision <= this.document.documentRevision() &&
            !this.document.hasPendingHostUpdate()
        ) {
            return;
        }

        if (receipt === "initial") {
            this.initialHostFile.done(query);
            return;
        }

        if (this.nextHostFile) {
            this.nextHostFile.done(query);
            this.nextHostFile = undefined;
            return;
        }
        if (!this.canImportHostUpdates) return;
        if (engineSwitchFor(this.documentEngine, query.engine) !== "keep") {
            const engineSwitch = await this.engineSwitchOf(query);
            if (this.latestFile !== query || this.engineReloadPending) return;
            if (engineSwitch === "switch") {
                await this.reloadForEngineChange();
                return;
            }
        }
        try {
            await this.document.importOnArrival(
                query.content,
                documentRevision,
                spikeHidden?.mode === "cadence"
                    ? { hidden: { floorMs: spikeHidden.floorMs, factor: spikeHidden.factor } }
                    : spikeShown
                      ? { urgent: true }
                      : undefined,
            );
        } finally {
            // A drain forces the waiting imports, so only an action that waits for them may start one.
            if (this.initialized && this.hasPendingAction()) {
                await this.drainPendingActions();
            }
        }
    }

    /**
     * Imports the newest host file into a surface built for `firstFile`'s
     * engine; `false` when the boot must stop. A file that cannot be opened
     * keeps the boot waiting for the host's next file, which it opens instead.
     */
    async openInitialDocument(firstFile: BpmnFileQuery | undefined): Promise<boolean> {
        this.documentEngine = firstFile?.engine;
        let importedFile = this.latestFile ?? firstFile;
        while (importedFile) {
            if ((await this.engineSwitchOf(importedFile)) === "switch") {
                await this.reloadForEngineChange();
                return false;
            }
            try {
                await this.document.importNow(importedFile.content, importedFile.documentRevision);
                break;
            } catch (error) {
                if (this.latestFile && this.latestFile !== importedFile) {
                    this.reportHostImportError(error);
                    importedFile = this.latestFile;
                    continue;
                }
                const message = error instanceof Error ? error.message : String(error);
                this.host.postMessage(new LogErrorCommand(`Unable to open XML\n${message}`));
                // A file the modeler cannot open, such as one with conflict markers, may be
                // replaced later, as a merge build does: the boot goes on with that file.
                importedFile = await this.waitForNextHostFile();
            }
        }

        this.canImportHostUpdates = true;

        if (this.latestFile && this.latestFile !== importedFile) {
            if ((await this.engineSwitchOf(this.latestFile)) === "switch") {
                await this.reloadForEngineChange();
                return false;
            }
            try {
                await this.document.importNow(
                    this.latestFile.content,
                    this.latestFile.documentRevision,
                );
            } catch (error) {
                this.reportHostImportError(error);
            }
        }
        await this.flushPendingHostUpdates();
        return !this.engineReloadPending;
    }

    /** A text the live editor cannot read names no engine: it is imported, and rejected, as such. */
    private async engineSwitchOf(file: BpmnFileQuery): Promise<EngineSwitch> {
        const engineSwitch = engineSwitchFor(this.documentEngine, file.engine);
        if (engineSwitch !== "checkReadable") return engineSwitch;
        const readable = await this.surface.canRead(file.content);
        return engineSwitchFor(this.documentEngine, file.engine, readable);
    }

    private waitForNextHostFile(): Promise<BpmnFileQuery | undefined> {
        this.nextHostFile = createResolver<BpmnFileQuery>();
        return this.nextHostFile.wait();
    }

    markInitialized(): void {
        this.initialized = true;
    }

    async applyLanguage(locale: string): Promise<void> {
        // The host pushes the language on every (re)load and an unknown code falls back
        // to "en", so only a changed resolved locale pays for the re-translating re-import.
        const localeBefore = this.translator.getLocale();
        this.translator.setLanguage(locale);
        if (this.translator.getLocale() === localeBefore) return;
        this.refreshDiagramWhenReady = true;
        if (this.initialized) {
            await this.drainPendingActions();
        }
    }

    async focusElement(elementId: string): Promise<void> {
        this.pendingFocusId = elementId;
        if (this.initialized) {
            await this.drainPendingActions();
        }
    }

    /** Queues `operation` behind every import, refresh and the reload teardown ahead of it. */
    runExclusive(operation: () => Promise<void>): Promise<void> {
        return this.document.runExclusive(operation);
    }

    scheduleSync(): void {
        this.document.scheduleSync();
    }

    flushPendingSync(): Promise<void> {
        return this.document.flushPendingSync();
    }

    async flushBeforeSurfaceDestroy(): Promise<void> {
        // The mode session applied the panel's input before it exported the next
        // surface's XML; input applied after that export would sync a value that
        // surface does not load.
        await this.document.flushScheduledSync();
        this.document.cancelPendingSync();
    }

    drainPendingActions(): Promise<void> {
        if (!this.pendingActionDrain) {
            this.pendingActionDrain = this.runPendingActions().finally(() => {
                this.pendingActionDrain = undefined;
            });
        }
        return this.pendingActionDrain;
    }

    async reloadForEngineChange(): Promise<void> {
        if (this.engineReloadPending) return;
        this.engineReloadPending = true;
        this.initialized = false;
        this.canImportHostUpdates = false;
        this.document.cancelPendingSync();
        this.document.cancelPendingImports();
        this.page.cancelPendingSurfaceWork();
        this.refreshDiagramWhenReady = false;
        this.pendingFocusId = undefined;
        this.engineReloadLock.acquire();

        await this.document.runExclusive(async () => {
            try {
                this.document.cancelPendingSync();
                this.document.cancelPendingImports();
                await this.document.flushSyncOnce();
                this.page.flushViewport();
            } finally {
                try {
                    this.page.destroySurface();
                } finally {
                    this.page.reloadPage();
                }
            }
        });
    }

    isReady(): boolean {
        return this.initialized;
    }

    private hasPendingAction(): boolean {
        return this.refreshDiagramWhenReady || this.pendingFocusId !== undefined;
    }

    private flushPendingHostUpdates(): Promise<void> {
        return this.document.flushPendingImports((error) => this.reportHostImportError(error));
    }

    private async runPendingActions(): Promise<void> {
        while (!this.engineReloadPending) {
            await this.flushPendingHostUpdates();
            if (this.engineReloadPending) return;

            if (this.refreshDiagramWhenReady) {
                this.refreshDiagramWhenReady = false;
                try {
                    await this.document.runExclusive(() => this.surface.refreshDiagram());
                } catch (error) {
                    const cause = error instanceof Error ? error : new Error(String(error));
                    this.host.postMessage(
                        new LogErrorCommand(
                            `Unable to refresh diagram\n${cause.message}`,
                            cause.stack,
                        ),
                    );
                }
                if (this.engineReloadPending) return;
                continue;
            }

            if (this.pendingFocusId !== undefined) {
                this.surface.centerOnElement(this.pendingFocusId);
                this.pendingFocusId = undefined;
            }
            return;
        }
    }

    private reportHostImportError(error: unknown): void {
        const cause = error instanceof Error ? error : new Error(String(error));
        this.host.postMessage(
            new LogErrorCommand(`Unable to open host XML\n${cause.message}`, cause.stack),
        );
    }
}
