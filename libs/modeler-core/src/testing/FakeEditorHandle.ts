import { Command, Query } from "@miragon/bpmn-modeler-shared";

import { DocumentWriteOutcome, sameDocumentText } from "../editorSession/domain/documentWrite";
import {
    DocumentChangeEvent,
    EditorSubscription,
    SettingChange,
    settingChangeNaming,
} from "../editorSession/domain/EditorSession";
import { EditorHandle } from "../editorSession/port/EditorHandle";
import { SettingKey } from "../kernel/domain/modelerSettings";
import { canReceivePosts, PageVisibility, takesCommands } from "../kernel/domain/pageVisibility";
import { PageVisibilityReport } from "../kernel/port/pageVisibilityReport";

class Listeners<T> {
    private readonly callbacks = new Set<(event: T) => void>();

    add(callback: (event: T) => void): EditorSubscription {
        this.callbacks.add(callback);
        return { dispose: () => this.callbacks.delete(callback) };
    }

    emit(event: T): void {
        [...this.callbacks].forEach((callback) => callback(event));
    }
}

/**
 * One host's document-change stream. VS Code fires its change event for every
 * open document, so each handle of a test host shares one stream and a
 * participant that forgets to filter by document reacts to foreign edits here
 * as it would in VS Code.
 */
export class DocumentChangeStream {
    private readonly listeners = new Listeners<DocumentChangeEvent>();

    subscribe(callback: (event: DocumentChangeEvent) => void): EditorSubscription {
        return this.listeners.add(callback);
    }

    publish(event: DocumentChangeEvent): void {
        this.listeners.emit(event);
    }
}

/**
 * An open editor whose document and webview live in memory. `posted` records
 * what reached the webview; the `receive`/`change*`/`becomeActive`/`loseFocus` methods play
 * the host events a session subscribes to.
 */
export class FakeEditorHandle implements EditorHandle {
    readonly id: string;
    readonly posted: Array<Command | Query> = [];
    content: string;
    active = false;
    /**
     * An `unloaded` page rejects posts the way a host handle does; a page kept
     * hidden still takes them. Set it to place the page without a report;
     * {@link hidePage} and {@link showPage} report the change.
     */
    page: PageVisibility = "shown";
    /** The host refuses writes and leaves the content as it is. */
    refusesWrites = false;
    /**
     * Plays VS Code refusing a write because another change landed while it was
     * in flight: the text it returns replaces the content, the change event
     * fires, and then the write is refused. `undefined` writes as usual.
     */
    changeDuringWrite?: (content: string) => string | undefined;
    /** The host refuses saves, as on a veto or a failed disk write. */
    refusesSaves = false;
    saveCount = 0;
    reloadCount = 0;
    parkCount = 0;
    /** Like the IntelliJ bridge, the host cannot blank a hidden page. */
    parksNoPage = false;
    /** Like the IntelliJ bridge, the old page takes posts until the host flushed and reloaded it. */
    reloadsAfterFlush = false;
    disposed = false;
    /** Like the IntelliJ bridge, the webview cannot load plugin files. */
    servesNoFiles = false;

    private readonly scheme: string;
    private readonly subscriptions: EditorSubscription[] = [];
    private readonly messages = new Listeners<Command>();
    private readonly disposals = new Listeners<void>();
    private readonly activations = new Listeners<boolean>();
    private readonly pageVisibilityChanges = new Listeners<PageVisibility>();
    private readonly settingChanges = new Listeners<SettingChange>();
    private readonly documentChanges: DocumentChangeStream;

    constructor(
        private readonly path: string,
        {
            content = "",
            scheme = "file",
            documentChanges = new DocumentChangeStream(),
        }: { content?: string; scheme?: string; documentChanges?: DocumentChangeStream } = {},
    ) {
        this.id = `${scheme}://${path}`;
        this.content = content;
        this.scheme = scheme;
        this.documentChanges = documentChanges;
    }

    documentUriString(): string {
        return this.id;
    }

    documentPath(): string {
        return this.path;
    }

    documentFsPath(): string {
        return this.path;
    }

    documentScheme(): string {
        return this.scheme;
    }

    getContent(): string {
        return this.content;
    }

    async writeContent(content: string): Promise<DocumentWriteOutcome> {
        if (sameDocumentText(content, this.content)) return "unchanged";
        if (this.refusesWrites) return "refused";
        const crossing = this.changeDuringWrite?.(content);
        if (crossing !== undefined) {
            await Promise.resolve();
            this.changeDocument(crossing);
            return "refused";
        }
        this.changeDocument(content);
        return "applied";
    }

    async save(): Promise<boolean> {
        this.saveCount++;
        return !this.refusesSaves;
    }

    async postMessage(message: Command | Query): Promise<boolean> {
        if (!canReceivePosts(this.page)) {
            throw new Error("The active editor is hidden.");
        }
        this.posted.push(message);
        return true;
    }

    postedOfType<T extends Command | Query>(type: T["type"]): T[] {
        return this.posted.filter((message): message is T => message.type === type);
    }

    reload(): void {
        this.reloadCount++;
    }

    /** Blanks a hidden page as a host does, reported `unloaded` until {@link showPage}. */
    get park(): (() => boolean) | undefined {
        if (this.parksNoPage) return undefined;
        return () => {
            if (takesCommands(this.page)) return false;
            this.parkCount++;
            this.page = "unloaded";
            this.pageVisibilityChanges.emit(this.page);
            return true;
        };
    }

    get webviewUrlOf(): ((path: string) => string) | undefined {
        return this.servesNoFiles ? undefined : (path) => `webview-resource:${path}`;
    }

    isActive(): boolean {
        return this.active;
    }

    readonly pageVisibility: PageVisibilityReport = {
        current: () => this.page,
        onDidChange: (callback) => this.pageVisibilityChanges.add(callback),
    };

    addSubscription(subscription: EditorSubscription): void {
        this.subscriptions.push(subscription);
    }

    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        this.disposals.emit();
        this.subscriptions.forEach((subscription) => subscription.dispose());
    }

    onDidReceiveMessage(callback: (message: Command) => void): EditorSubscription {
        return this.messages.add(callback);
    }

    onDidDispose(callback: () => void): EditorSubscription {
        return this.disposals.add(callback);
    }

    onDidChangeActive(callback: (active: boolean) => void): EditorSubscription {
        return this.activations.add(callback);
    }

    onDidChangeDocument(callback: (event: DocumentChangeEvent) => void): EditorSubscription {
        return this.documentChanges.subscribe(callback);
    }

    onDidChangeSetting(callback: (event: SettingChange) => void): EditorSubscription {
        return this.settingChanges.add(callback);
    }

    receive(message: Command): void {
        this.messages.emit(message);
    }

    becomeActive(): void {
        this.active = true;
        this.activations.emit(true);
    }

    loseFocus(): void {
        this.active = false;
        this.activations.emit(false);
    }

    /** Plays a tab switch away: `keep` keeps the page alive, otherwise the host tears it down. */
    hidePage({ keep }: { keep: boolean }): void {
        this.page = keep ? "keptHidden" : "unloaded";
        this.pageVisibilityChanges.emit(this.page);
    }

    /** Plays a tab switch back to this editor. */
    showPage(): void {
        this.page = "shown";
        this.pageVisibilityChanges.emit(this.page);
    }

    /** Plays an external edit: replaces the content and fires the document change. */
    changeDocument(content: string): void {
        this.content = content;
        this.documentChanges.publish({
            hasContentChanges: () => true,
            documentUriString: () => this.id,
            documentPath: () => this.path,
        });
    }

    /** Plays a host settings change that names exactly the given keys. */
    changeSetting(...changed: SettingKey[]): void {
        this.settingChanges.emit(settingChangeNaming(changed));
    }
}
