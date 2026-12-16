import { UpdateOpenScriptEditorsQuery } from "@miragon/bpmn-modeler-shared";

import {
    scriptEditLogLine,
    UnwrittenScriptEdit,
} from "../../editorSession/domain/droppedEditNotice";
import {
    CurrentTextWriter,
    UnwrittenScriptReport,
} from "../../editorSession/port/CurrentTextWriter";
import { EditorSessionStore } from "../../editorSession/service/EditorSessionStore";
import { uriDisplayName } from "../../kernel/domain/workspacePath";
import { LoggerPort } from "../../kernel/port/hostPorts";
import { InlineScript, ScriptSourceChange } from "../domain/inlineScript";
import { OpenScriptTab, OpenScriptTabs } from "../domain/OpenScriptTabs";
import { ScriptMaterialization } from "../domain/scriptBatchSummary";
import { ScriptAgreement, ScriptReport } from "../domain/scriptAgreement";
import { matchScriptFile } from "../domain/scriptFileMatching";
import { ScriptEditorPort, ScriptTabListener, ScriptTabTarget } from "../port/ScriptEditorPort";
import { ScriptContentStream } from "./ScriptContentStream";
import { ScriptFileStore } from "./ScriptFileStore";
import { ScriptTargetResolver } from "./ScriptTargetResolver";
import { ScriptXmlService } from "./ScriptXmlService";

/**
 * Keeps the host's inline-script tabs in step with the model: which scripts
 * have a tab, the open-script list the webview locks, the edits each tab
 * streams into the model, and a model change or removal reaching the tab. An
 * edit no page takes, its page torn down or reloading, is written into the
 * document by the core, over the script the tab last agreed on with the
 * document; a script changed outside since is kept and shown in the tab. An
 * edit that neither reached a page nor was written is reported, kept, and
 * tried again when the page loads and before a flush. The host only writes
 * files and shows tabs, behind {@link ScriptEditorPort}.
 */
export class ScriptTabService {
    private readonly tabs = new OpenScriptTabs();
    private readonly contentStream: ScriptContentStream;
    private readonly scriptXml = new ScriptXmlService();

    /** Per tab path: the script its tab and the document last agreed on. */
    private readonly agreements = new Map<string, ScriptAgreement>();

    /** Per tab path: the edit that neither reached a page nor was written. */
    private readonly unwritten = new Map<string, string>();

    private report: UnwrittenScriptReport | undefined;
    private writer: CurrentTextWriter | undefined;

    /** Per tab path: the page's report of its script judged last, which the next one waits for. */
    private readonly reportOrder = new Map<string, Promise<void>>();

    /** Tabs the host is still opening; a second open of the script reveals only once the tab is there. */
    private readonly pendingOpens = new Map<string, Promise<void>>();

    constructor(
        private readonly store: EditorSessionStore,
        private readonly scriptEditor: ScriptEditorPort,
        private readonly targets: ScriptTargetResolver,
        private readonly scriptFiles: ScriptFileStore,
        private readonly logger: LoggerPort,
    ) {
        this.contentStream = new ScriptContentStream(store, logger, {
            taken: (tabPath, content) => this.agree(tabPath, (agreed) => agreed.posted(content)),
            notTaken: (tabPath, tab, content) => this.writeEdit(tabPath, tab, content),
        });
        scriptEditor.listen(this.tabEvents());
    }

    /** Opens the script's tab, or reveals the open one; asks for a language the model lacks. */
    async open(editorId: string, script: InlineScript): Promise<void> {
        const target = await this.targetOf(editorId, script);
        if (!target) {
            return;
        }
        const { tabPath } = target;
        // No await when idle, and re-read after each wait: two waiting opens never both open.
        let pending = this.pendingOpens.get(tabPath);
        while (pending) {
            // A failed open is its own caller's to handle; this one then opens the tab.
            await pending.catch(() => undefined);
            pending = this.pendingOpens.get(tabPath);
        }
        if (this.tabs.isOpen(tabPath)) {
            await this.scriptEditor.revealTab(target, script);
            return;
        }
        const opening = this.openTab(editorId, target, script);
        this.pendingOpens.set(tabPath, opening);
        try {
            await opening;
        } finally {
            this.pendingOpens.delete(tabPath);
        }
    }

    private async openTab(
        editorId: string,
        target: ScriptTabTarget,
        script: InlineScript,
    ): Promise<void> {
        const { elementId, kind, listenerIndex } = script;
        // Tracked before the host shows the tab, so the host's report of that tab is no user open.
        this.tabs.track(target.tabPath, { editorId, elementId, kind, listenerIndex });
        this.agreements.set(target.tabPath, ScriptAgreement.on(script.content));
        try {
            await this.scriptEditor.openTab(target, script);
        } catch (error) {
            this.forget(target.tabPath);
            throw error;
        }
        this.broadcastOpenScripts(editorId);
    }

    /** Writes the script's file without a tab, unless an open tab owns it; a failed write rejects. */
    async materialize(editorId: string, script: InlineScript): Promise<ScriptMaterialization> {
        const target = await this.targetOf(editorId, script);
        if (!target) {
            return { kind: "cancelled" };
        }
        const plan = this.tabs.materializationOf(target.tabPath);
        if (plan.kind === "alreadyOpen") {
            return plan;
        }
        await this.scriptEditor.writeScript(target, script);
        return { kind: "written" };
    }

    /**
     * The model side wins: a changed script replaces what its tab holds, a
     * removed one closes it. A report made on a text older than the newest one
     * holding the tab's script, or of that script, leaves the tab as it is
     * (see {@link ScriptAgreement.report}).
     */
    applyModelChange(editorId: string, change: ScriptSourceChange): Promise<void> {
        const found = this.tabs.find(editorId, change);
        if (!found) return Promise.resolve();
        const [tabPath, tab] = found;
        const report = { revision: change.documentRevision, content: change.content };
        return this.takeReport(tabPath, tab, () => report);
    }

    /**
     * The page imported `revision`. It reports only a script that changed
     * against what its model held, so each other tab's script is what the
     * page held before, which may differ from the tab's where the core wrote
     * the tab's edits.
     */
    async pageImported(editorId: string, revision: number): Promise<void> {
        await Promise.all(
            this.tabs
                .ofEditor(editorId)
                .map(([tabPath, tab]) =>
                    this.takeReport(tabPath, tab, (agreement) => agreement.importedAt(revision)),
                ),
        );
    }

    /** The editor's page booted: what it holds of each script is unknown until it reports one. */
    pageBooted(editorId: string): void {
        for (const [tabPath] of this.tabs.ofEditor(editorId)) {
            void this.inReportOrder(tabPath, () => {
                const agreed = this.agreements.get(tabPath);
                if (agreed) this.agreements.set(tabPath, agreed.pageReloaded());
            });
        }
    }

    /** The editor's webview (re)loaded: locks its open scripts again and streams its tabs' unwritten edits. */
    resync(editorId: string): Promise<void> {
        this.broadcastOpenScripts(editorId);
        this.retryUnwritten(editorId);
        return Promise.resolve();
    }

    /**
     * The writer comes only where the core counts the document's revisions,
     * so a page that synced on an older revision has its edit merged, not
     * written over.
     */
    serveDocument(report: UnwrittenScriptReport, writer?: CurrentTextWriter): void {
        this.report = report;
        this.writer = writer;
    }

    /** Has every edit waiting in the editor's tabs, or left unwritten, reach its page or the document now. */
    async drain(editorId: string): Promise<void> {
        const tabPaths = this.tabs.ofEditor(editorId).map(([tabPath]) => tabPath);
        if (tabPaths.length === 0) return;
        const started = Date.now();
        this.retryUnwritten(editorId);
        await Promise.all(tabPaths.map((tabPath) => this.contentStream.flush(tabPath)));
        this.logger.logDebug(
            `${uriDisplayName(editorId)}: drained the script tabs in ${Date.now() - started} ms`,
        );
    }

    variablesChanged(editorId: string): void {
        const tabPaths = this.tabs.ofEditor(editorId).map(([tabPath]) => tabPath);
        this.scriptEditor.updateTabVariables(editorId, tabPaths);
    }

    /**
     * The editor closed: forgets its tabs and has the host close them. An edit
     * still waiting to stream is dropped, because the store has already forgotten
     * the session and no webview takes it.
     */
    disposeEditor(editorId: string): void {
        const closing = this.tabs.ofEditor(editorId);
        for (const [tabPath] of closing) {
            this.forget(tabPath);
        }
        this.scriptEditor.closeEditorTabs(editorId, closing);
    }

    /** The editor whose script the tab at `tabPath` shows; `undefined` for a file that is no tracked script. */
    editorOfTab(tabPath: string): string | undefined {
        return this.tabs.get(tabPath)?.editorId;
    }

    private tabEvents(): ScriptTabListener {
        return {
            didChange: (tabPath, content) => this.streamEdit(tabPath, content),
            didClose: (tabPath) => this.releaseClosedTab(tabPath),
            didOpenFile: (filePath) => this.adoptFile(filePath),
        };
    }

    private streamEdit(tabPath: string, content: string): void {
        const tab = this.tabs.get(tabPath);
        if (tab) {
            this.unwritten.delete(tabPath);
            this.contentStream.push(tabPath, tab, content);
        }
    }

    private async releaseClosedTab(tabPath: string): Promise<void> {
        const tab = this.tabs.get(tabPath);
        if (!tab) {
            return;
        }
        await this.contentStream.flush(tabPath);
        this.release(tabPath);
    }

    /**
     * A script file the user opened from its editor's script folder starts
     * syncing; no content moves until the first edit, which streams the whole
     * tab.
     */
    private async adoptFile(filePath: string): Promise<void> {
        // A host that tracks a tab under its file's path also reports the tabs
        // it opens itself; checked before any await, as the tab may close meanwhile.
        if (this.tabs.isOpen(filePath)) {
            return;
        }
        const match = matchScriptFile(filePath, this.store.getEditorIds());
        if (!match || !(await this.scriptFiles.adopt(match.editorId, filePath))) {
            return;
        }
        const tabPath = await this.scriptEditor.tabPathOf(match.editorId, match.scriptId);
        if (this.tabs.isOpen(tabPath)) {
            return;
        }
        const { editorId, elementId, kind, listenerIndex } = match;
        this.tabs.track(tabPath, { editorId, elementId, kind, listenerIndex });
        this.agreements.set(tabPath, ScriptAgreement.unknown());
        try {
            await this.scriptEditor.adoptTab(tabPath, match, filePath);
        } catch (error) {
            this.forget(tabPath);
            this.logger.logError(error as Error);
            return;
        }
        this.broadcastOpenScripts(editorId);
    }

    private async targetOf(
        editorId: string,
        script: InlineScript,
    ): Promise<ScriptTabTarget | undefined> {
        const resolved = await this.targets.resolve(editorId, script);
        if (!resolved) {
            return undefined;
        }
        const tabPath = await this.scriptEditor.tabPathOf(editorId, resolved.uri.toString());
        return { tabPath, editorId, uri: resolved.uri, language: resolved.language };
    }

    /**
     * Judges a page's report once what reached the core before it is done:
     * the page's syncs ahead of it in the editor queue, whose edit may hold
     * the tab's script at a newer revision, and the tab's edit on its way. A
     * tab edit the page takes meanwhile outdates the report.
     */
    private takeReport(
        tabPath: string,
        tab: OpenScriptTab,
        reportOf: (agreement: ScriptAgreement) => ScriptReport | undefined,
    ): Promise<void> {
        const editsTakenOnArrival = this.agreements.get(tabPath)?.editsTaken;
        const ahead = Promise.all([
            this.store.waitForEditorQueue(tab.editorId),
            this.contentStream.sent(tabPath),
        ]);
        return this.inReportOrder(tabPath, async () => {
            await ahead;
            await this.applyReport(tabPath, tab, reportOf, editsTakenOnArrival);
        });
    }

    private async applyReport(
        tabPath: string,
        tab: OpenScriptTab,
        reportOf: (agreement: ScriptAgreement) => ScriptReport | undefined,
        editsTakenOnArrival: number | undefined,
    ): Promise<void> {
        const agreement = this.agreements.get(tabPath);
        const report = agreement && reportOf(agreement);
        if (!report || this.tabs.get(tabPath) !== tab) return;
        const { verdict, next } = agreement.report(report, {
            pageEditsFrom: this.store.pageEditsFrom(tab.editorId),
            editsTakenOnArrival,
        });
        this.agreements.set(tabPath, next);
        if (verdict !== "change") return;
        if (report.content === undefined) {
            this.forget(tabPath);
            this.broadcastOpenScripts(tab.editorId);
            await this.scriptEditor.closeTab(tabPath);
            return;
        }
        this.contentStream.cancel(tabPath);
        this.unwritten.delete(tabPath);
        await this.scriptEditor.updateTabContent(tabPath, report.content);
    }

    /** Runs a tab's report work one after the other, so each sees what the one before agreed. */
    private inReportOrder(tabPath: string, work: () => void | Promise<void>): Promise<void> {
        const run = (this.reportOrder.get(tabPath) ?? Promise.resolve()).then(work);
        const tail = run.catch(() => undefined);
        this.reportOrder.set(tabPath, tail);
        void tail.then(() => {
            if (this.reportOrder.get(tabPath) === tail) this.reportOrder.delete(tabPath);
        });
        return run;
    }

    /** Writes an edit no page took into the document, over the script the tab last agreed on. */
    private async writeEdit(tabPath: string, tab: OpenScriptTab, content: string): Promise<void> {
        if (!this.agreements.has(tabPath)) return;
        if (!this.writer) {
            this.keepUnwritten(tabPath, tab, content, "unserved");
            return;
        }
        try {
            const { write, result } = await this.writer.rewriteCurrentText(tab.editorId, (text) =>
                this.scriptXml.rewriteScript(text, { ...tab, content }, (inDocument) =>
                    (this.agreements.get(tabPath) ?? ScriptAgreement.unknown()).decide(
                        inDocument,
                        content,
                    ),
                ),
            );
            if (!result || write === "closed") return;
            const { decision, elementName } = result;
            const revision = this.store.hasEditor(tab.editorId)
                ? this.store.currentHostDocumentRevision(tab.editorId)
                : undefined;
            if (decision.kind === "refused") {
                this.showDocumentScript(tabPath, decision.documentScript, revision);
                await this.scriptEditor.updateTabContent(tabPath, decision.documentScript);
                this.report?.reportUnwrittenScript(
                    tab.editorId,
                    { elementId: tab.elementId, elementName },
                    "scriptRefused",
                );
                this.logUnwritten(tab, "refused");
            } else if (decision.kind === "gone") {
                this.release(tabPath);
                await this.scriptEditor.closeTab(tabPath);
                this.logUnwritten(tab, "gone");
            } else if (write === "refused") {
                this.keepUnwritten(tabPath, tab, content, "writeRefused", elementName);
            } else {
                this.agree(tabPath, (agreed) => agreed.agreedOn(content, revision));
            }
        } catch (error) {
            this.logger.logError(error instanceof Error ? error : new Error(String(error)));
            this.keepUnwritten(tabPath, tab, content, "failed");
        }
    }

    /** Tells the user, and keeps the edit for its tab's next try unless the tab is gone. */
    private keepUnwritten(
        tabPath: string,
        tab: OpenScriptTab,
        content: string,
        reason: "writeRefused" | "failed" | "unserved",
        elementName?: string,
    ): void {
        if (this.agreements.has(tabPath)) this.unwritten.set(tabPath, content);
        this.logUnwritten(tab, reason);
        this.report?.reportUnwrittenScript(
            tab.editorId,
            { elementId: tab.elementId, ...(elementName !== undefined && { elementName }) },
            "scriptUnwritten",
        );
    }

    /** A newer edit on its way carries the whole tab, so the unwritten one waits for its outcome. */
    private retryUnwritten(editorId: string): void {
        for (const [tabPath, tab] of this.tabs.ofEditor(editorId)) {
            const content = this.unwritten.get(tabPath);
            if (content !== undefined && !this.contentStream.pending(tabPath)) {
                this.contentStream.push(tabPath, tab, content);
            }
        }
    }

    /** The tab shows the document's script now: what it agreed on, with any waiting edit dropped. */
    private showDocumentScript(tabPath: string, script: string, revision?: number): void {
        this.contentStream.cancel(tabPath);
        this.agree(tabPath, (agreed) => agreed.agreedOn(script, revision));
    }

    /** Settles the tab's unwritten edit too: it reached a page or the document, or the document's script replaced it. */
    private agree(tabPath: string, next: (agreed: ScriptAgreement) => ScriptAgreement): void {
        this.unwritten.delete(tabPath);
        const agreed = this.agreements.get(tabPath);
        if (agreed) this.agreements.set(tabPath, next(agreed));
    }

    private logUnwritten(
        { editorId, elementId }: OpenScriptTab,
        reason: UnwrittenScriptEdit,
    ): void {
        this.logger.logWarning(scriptEditLogLine(uriDisplayName(editorId), elementId, reason));
    }

    private release(tabPath: string): void {
        const editorId = this.forget(tabPath);
        if (editorId !== undefined) {
            this.broadcastOpenScripts(editorId);
        }
    }

    /** Untracks the tab and drops its waiting edit; returns the editor it belonged to. */
    private forget(tabPath: string): string | undefined {
        this.contentStream.stop(tabPath);
        this.reportOrder.delete(tabPath);
        this.agreements.delete(tabPath);
        this.unwritten.delete(tabPath);
        return this.tabs.untrack(tabPath)?.editorId;
    }

    /** A torn-down webview misses the list; its reload asks for it again. */
    private broadcastOpenScripts(editorId: string): void {
        this.store
            .postUnlessUnloaded(
                editorId,
                new UpdateOpenScriptEditorsQuery(this.tabs.openScriptsOf(editorId)),
            )
            .catch((error: unknown) => {
                this.logger.logError(error instanceof Error ? error : new Error(String(error)));
            });
    }
}
