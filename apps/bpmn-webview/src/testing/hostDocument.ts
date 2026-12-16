import {
    type CrossingEditMergeOptions,
    type CrossingEditSides,
    type CrossingEditVerdict,
    mergeCrossingEdit,
} from "@miragon/bpmn-modeler-shared";

import { admitMergedBpmn } from "./mergedTextGate";

export type DocumentSyncOutcome = "accepted" | "merged" | "alreadyMerged" | "dropped";

/**
 * Why the host dropped a webview write, as `MergeRefusal` in libs/modeler-core
 * names it. Its `keptChanging` cannot happen here: a write applies at once.
 */
export type DropReason =
    "stale" | "noBase" | "sameLines" | "lineBound" | Exclude<CrossingEditVerdict, "admitted">;

export type WebviewWriteResult =
    | { readonly outcome: Exclude<DocumentSyncOutcome, "dropped"> }
    | {
          readonly outcome: "dropped";
          readonly reason: DropReason;
          /** The text the write was merged against, when the host kept one. */
          readonly base: string | undefined;
      };

/** One text the host document held, and the revision it held it at. */
export interface HostTextVersion {
    readonly revision: number;
    readonly text: string;
    readonly cause: "opened" | "outsideChange" | "webviewWrite" | "mergedWrite";
    /** What a merged write merged, so a measurement can tell where each edit landed. */
    readonly sides?: CrossingEditSides;
}

/** `merge` as VS Code and the standalone app do, `drop` as before the merge and as IntelliJ does. */
export type CrossingEdits = "merge" | "drop";

/** A page sync, or the export a save's flush wrote (`UnwrittenEditSource` in libs/modeler-core). */
export type WebviewWriteVia = "sync" | "flush";

/** How a page write reached the host, and the text the page says it made it on (`PageEdit` in libs/modeler-core). */
export interface PageWrite {
    readonly via: WebviewWriteVia;
    readonly baseContent?: string;
}

export interface HostDocumentOptions {
    readonly crossingEdits?: CrossingEdits;
    readonly admitMerged?: (
        merged: string,
        sides: CrossingEditSides,
        options: CrossingEditMergeOptions,
    ) => CrossingEditVerdict;
    /** Spike #3037 E3c: the stand-in merge's options, which its gate is handed as well. */
    readonly mergeOptions?: CrossingEditMergeOptions;
}

/**
 * The extension host's copy of an open BPMN document and its causation
 * revision, with the rules of `EditorSessionStore`, `EditorDocumentSync`,
 * `CrossingEditMerge` and `orderedDocumentDispatch` in libs/modeler-core. A
 * write applies at once: there is no editor queue and no async write window, so
 * a peer's change that lands while the core awaits its own write or its merge
 * gate cannot be played here. Nor can a CRLF document: a text is compared and
 * kept as written, where VS Code keeps the document's line ending.
 */
export class HostDocument {
    private currentText: string;
    private currentRevision = 0;
    private dirty = false;
    private readonly versions: HostTextVersion[];
    private lastWrite:
        | {
              readonly revision: number;
              readonly content: string;
              readonly importedText: string | undefined;
          }
        | undefined;
    private crossingEditsMode: CrossingEdits;
    private readonly admitMerged: NonNullable<HostDocumentOptions["admitMerged"]>;
    mergeOptions: CrossingEditMergeOptions;

    constructor(text: string, options: HostDocumentOptions = {}) {
        this.currentText = text;
        this.versions = [{ revision: 0, text, cause: "opened" }];
        this.crossingEditsMode = options.crossingEdits ?? "merge";
        this.admitMerged = options.admitMerged ?? admitMergedBpmn;
        this.mergeOptions = options.mergeOptions ?? {};
    }

    get text(): string {
        return this.currentText;
    }

    get crossingEdits(): CrossingEdits {
        return this.crossingEditsMode;
    }

    /** Spike #3037: one pairs page switches between a dropping and a merging host per strategy. */
    set crossingEdits(mode: CrossingEdits) {
        this.crossingEditsMode = mode;
    }

    get revision(): number {
        return this.currentRevision;
    }

    /** As VS Code's `TextDocument.isDirty`: changed since it was opened or last saved. */
    get isDirty(): boolean {
        return this.dirty;
    }

    /** Every text the document held, oldest first: a write that left the text as it was adds none. */
    get history(): readonly HostTextVersion[] {
        return this.versions;
    }

    /**
     * The text a page write at `revision` is merged against, as `PageSyncBase`
     * answers it: the content of the page's last write at that revision, sync
     * or flush, unless the write carries an import that write was not made on;
     * else the base the write carries.
     */
    baseOf(revision: number, baseContent?: string): string | undefined {
        const last = this.lastWrite?.revision === revision ? this.lastWrite : undefined;
        if (last && (baseContent === undefined || baseContent === last.importedText)) {
            return last.content;
        }
        return baseContent;
    }

    /** EditorSessionStore.ts:142: a sync without a revision is current only before the first outside change. */
    isRevisionCurrent(documentRevision: number | undefined): boolean {
        return documentRevision === undefined
            ? this.currentRevision === 0
            : documentRevision === this.currentRevision;
    }

    applyWebviewSync(
        content: string,
        documentRevision: number | undefined,
        write: PageWrite = { via: "sync" },
    ): DocumentSyncOutcome {
        return this.receiveWebviewWrite(content, documentRevision, write).outcome;
    }

    /**
     * A webview edit made against `documentRevision`. A current one leaves the
     * revision alone: the echo guard in `EditorDocumentSync.read` keeps the
     * host's own write from counting as an outside change. A stale one is
     * merged with the change that crossed it, which advances the revision.
     */
    receiveWebviewWrite(
        content: string,
        documentRevision: number | undefined,
        { baseContent }: PageWrite = { via: "sync" },
    ): WebviewWriteResult {
        // writeBaseRevision: a sync without a revision was made on the opened text.
        const revision = documentRevision ?? 0;
        const base = this.baseOf(revision, baseContent);
        try {
            return this.writeOrMerge(content, documentRevision, base);
        } finally {
            this.recordPageWrite(revision, content, baseContent);
        }
    }

    /**
     * `PageSyncBase.processed`, as `EditorDocumentSync.sync` calls it after
     * every page write: the page's next write there is made on this text; this
     * host refuses no write.
     */
    recordPageWrite(revision: number, content: string, baseContent: string | undefined): void {
        const importedText =
            baseContent ??
            (this.lastWrite?.revision === revision ? this.lastWrite.importedText : undefined);
        this.lastWrite = { revision, content, importedText };
    }

    private writeOrMerge(
        content: string,
        documentRevision: number | undefined,
        base: string | undefined,
    ): WebviewWriteResult {
        if (this.isRevisionCurrent(documentRevision)) {
            // VsCodeEditorHandle.writeContent applies no edit for an unchanged text, so it stays clean.
            this.change(content, "webviewWrite");
            return { outcome: "accepted" };
        }
        if (this.crossingEditsMode === "drop") {
            return { outcome: "dropped", reason: "stale", base: undefined };
        }
        if (base === undefined) return { outcome: "dropped", reason: "noBase", base };
        return this.merge(base, content);
    }

    /**
     * An outside change, such as a live-sync peer's write; `false` when it
     * leaves the text as it was, which raises no change event in VS Code.
     */
    applyOutsideChange(text: string): boolean {
        if (text === this.currentText) return false;
        this.currentRevision += 1;
        this.change(text, "outsideChange");
        return true;
    }

    markSaved(): void {
        this.dirty = false;
    }

    /**
     * Spike #3037, for the core's `CrossingEditMerge` run over this document:
     * its `GuardedWrite` of a merged text at `revision`, which the core then
     * follows with {@link advanceRevision}.
     */
    writeMergedAt(
        text: string,
        revision: number,
        sides: CrossingEditSides,
    ): "applied" | "unchanged" | "stale" {
        if (revision !== this.currentRevision) return "stale";
        if (text === this.currentText) return "unchanged";
        this.change(text, "mergedWrite", sides);
        return "applied";
    }

    /** `EditorSessionStore.markHostDocumentUpdated` after the core's merged write. */
    advanceRevision(): number {
        this.currentRevision += 1;
        return this.currentRevision;
    }

    private merge(base: string, ours: string): WebviewWriteResult {
        const theirs = this.currentText;
        const merge = mergeCrossingEdit({ base, ours, theirs }, this.mergeOptions);
        if (merge.kind === "alreadyMerged") return { outcome: "alreadyMerged" };
        if (merge.kind !== "merged") return { outcome: "dropped", reason: merge.kind, base };
        const verdict = this.admitMerged(merge.text, { base, ours, theirs }, this.mergeOptions);
        if (verdict !== "admitted") return { outcome: "dropped", reason: verdict, base };
        this.currentRevision += 1;
        this.change(merge.text, "mergedWrite", { base, ours, theirs });
        return { outcome: "merged" };
    }

    private change(text: string, cause: HostTextVersion["cause"], sides?: CrossingEditSides): void {
        if (text === this.currentText) return;
        this.currentText = text;
        this.dirty = true;
        this.versions.push({
            revision: this.currentRevision,
            text,
            cause,
            ...(sides && { sides }),
        });
    }
}
