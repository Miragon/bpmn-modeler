import {
    CROSSING_EDIT_BASE_LIMITS,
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

export interface HostDocumentOptions {
    readonly crossingEdits?: CrossingEdits;
    readonly admitMerged?: (merged: string, sides: CrossingEditSides) => CrossingEditVerdict;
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
    private readonly revisionTexts = new Map<number, string>();
    private crossingEditsMode: CrossingEdits;
    private readonly admitMerged: NonNullable<HostDocumentOptions["admitMerged"]>;

    constructor(text: string, options: HostDocumentOptions = {}) {
        this.currentText = text;
        this.versions = [{ revision: 0, text, cause: "opened" }];
        this.crossingEditsMode = options.crossingEdits ?? "merge";
        this.admitMerged = options.admitMerged ?? admitMergedBpmn;
        this.rememberText(0, text);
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
     * The last text the core keeps for `revision`, which a page edit made at it
     * is merged against; `undefined` once forgotten. After a merge attempt it
     * is the attempted edit's own text, so the page's next edit at that
     * revision is merged as its own change only.
     */
    textAt(revision: number): string | undefined {
        return this.revisionTexts.get(revision);
    }

    /** EditorSessionStore.ts:142: a sync without a revision is current only before the first outside change. */
    isRevisionCurrent(documentRevision: number | undefined): boolean {
        return documentRevision === undefined
            ? this.currentRevision === 0
            : documentRevision === this.currentRevision;
    }

    applyWebviewSync(content: string, documentRevision: number | undefined): DocumentSyncOutcome {
        return this.receiveWebviewWrite(content, documentRevision).outcome;
    }

    /**
     * A webview edit made against `documentRevision`. A current one leaves the
     * revision alone: the echo guard in `EditorDocumentSync.read` keeps the
     * host's own write from counting as an outside change. A stale one is
     * merged with the change that crossed it, which advances the revision.
     */
    receiveWebviewWrite(content: string, documentRevision: number | undefined): WebviewWriteResult {
        if (this.isRevisionCurrent(documentRevision)) {
            // VsCodeEditorHandle.writeContent applies no edit for an unchanged text, so it stays clean.
            this.change(content, "webviewWrite");
            this.rememberText(this.currentRevision, content);
            return { outcome: "accepted" };
        }
        if (this.crossingEditsMode === "drop") {
            return { outcome: "dropped", reason: "stale", base: undefined };
        }
        // writeBaseRevision: a sync without a revision was made on the opened text.
        const revision = documentRevision ?? 0;
        const base = this.textAt(revision);
        if (base === undefined) return { outcome: "dropped", reason: "noBase", base };
        try {
            return this.merge(base, content);
        } finally {
            this.overwriteText(revision, content);
        }
    }

    /**
     * An outside change, such as a live-sync peer's write; `false` when it
     * leaves the text as it was, which raises no change event in VS Code.
     */
    applyOutsideChange(text: string): boolean {
        if (text === this.currentText) return false;
        this.currentRevision += 1;
        this.change(text, "outsideChange");
        this.rememberText(this.currentRevision, text);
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
        this.rememberText(this.currentRevision, this.currentText);
        return this.currentRevision;
    }

    /** `EditorSessionStore.recordRevisionText` for the core's merge. */
    recordRevisionText(revision: number, text: string): void {
        this.overwriteText(revision, text);
    }

    private merge(base: string, ours: string): WebviewWriteResult {
        const theirs = this.currentText;
        const merge = mergeCrossingEdit({ base, ours, theirs });
        if (merge.kind === "alreadyMerged") return { outcome: "alreadyMerged" };
        if (merge.kind !== "merged") return { outcome: "dropped", reason: merge.kind, base };
        const verdict = this.admitMerged(merge.text, { base, ours, theirs });
        if (verdict !== "admitted") return { outcome: "dropped", reason: verdict, base };
        this.currentRevision += 1;
        this.change(merge.text, "mergedWrite", { base, ours, theirs });
        this.rememberText(this.currentRevision, merge.text);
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

    private rememberText(revision: number, text: string): void {
        if (!this.revisionTexts.has(revision)) {
            const newest = [...this.revisionTexts.keys()].at(-1);
            if (newest !== undefined && revision < newest) return;
        }
        this.revisionTexts.set(revision, text);
        this.forgetOldest();
    }

    private overwriteText(revision: number, text: string): void {
        if (this.revisionTexts.has(revision)) this.revisionTexts.set(revision, text);
        this.forgetOldest();
    }

    private forgetOldest(): void {
        for (const revision of this.revisionTexts.keys()) {
            if (this.revisionTexts.size <= 1 || this.withinLimits()) return;
            this.revisionTexts.delete(revision);
        }
    }

    private withinLimits(): boolean {
        let characters = 0;
        for (const text of this.revisionTexts.values()) characters += text.length;
        return (
            this.revisionTexts.size <= CROSSING_EDIT_BASE_LIMITS.maxRevisions &&
            characters <= CROSSING_EDIT_BASE_LIMITS.maxCharacters
        );
    }
}
