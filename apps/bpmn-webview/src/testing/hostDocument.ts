import { OwnMergedEdits, sameDocumentText } from "@miragon/bpmn-modeler-core/domain";
import { BpmnJsFlowRouteLayout } from "@miragon/bpmn-modeler-core/flowRouteLayout";
import {
    baseUnderOwnEdits,
    type CrossingEditSides,
    type CrossingEditVerdict,
    editInParts,
    type MergedCrossingEdit,
} from "@miragon/bpmn-modeler-shared";
import {
    type FlowRouteLayoutPort,
    mergeCrossingEditDerivingRoutes,
} from "@miragon/bpmn-modeler-shared/crossingEdit";

import { admitMergedBpmn } from "./mergedTextGate";

export type DocumentSyncOutcome = "accepted" | "merged" | "alreadyMerged" | "dropped";

/**
 * Why the host dropped a webview write, as `MergeRefusal` in libs/modeler-core
 * names it. Its `keptChanging` cannot happen here: a write applies at once.
 */
export type DropReason =
    "stale" | "noBase" | "sameLines" | "lineBound" | Exclude<CrossingEditVerdict, "admitted">;

/** The part of a merged write that clashed with the document's change (`PartialMerge` in libs/modeler-core). */
export interface DroppedPart {
    readonly reason: DropReason;
    readonly base: string;
    /** `base` with the dropped part alone. */
    readonly content: string;
}

export type WebviewWriteResult =
    | { readonly outcome: Exclude<DocumentSyncOutcome, "dropped">; readonly part?: DroppedPart }
    | {
          readonly outcome: "dropped";
          readonly reason: DropReason;
          /** The text the write was merged against, when the host kept one. */
          readonly base: string | undefined;
          /** Set where the document already held the rest of the write. */
          readonly part?: DroppedPart;
      };

type RefusedReason = Exclude<DropReason, "stale" | "noBase">;

type AdmittedMerge =
    | {
          readonly kind: "merged";
          readonly text: string;
          readonly routesDerived: readonly string[];
          readonly without?: { readonly part: DroppedPart; readonly rest: string };
      }
    | { readonly kind: "alreadyMerged" }
    | {
          readonly kind: "refused";
          readonly reason: RefusedReason;
          readonly part?: DroppedPart;
      };

const LIES_IN_THE_EDIT: ReadonlySet<DropReason> = new Set([
    "sameLines",
    "sameProperty",
    "invalidMerge",
]);

/** One text the host document held, and the revision it held it at. */
export interface HostTextVersion {
    readonly revision: number;
    readonly text: string;
    readonly cause: "opened" | "outsideChange" | "webviewWrite" | "mergedWrite";
    /** What a merged write merged, so a measurement can tell where each edit landed. */
    readonly sides?: CrossingEditSides;
    /** The flows whose route a merged write derived, which neither side drew. */
    readonly routesDerived?: readonly string[];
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
        merge: MergedCrossingEdit,
        sides: CrossingEditSides,
    ) => CrossingEditVerdict;
    /** The layout the merge derives crossed routes with; the core's by default. */
    readonly routeLayout?: FlowRouteLayoutPort;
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
    private readonly ownMergedEdits = new OwnMergedEdits();
    private editsFrom: number | undefined;
    private readonly crossingEdits: CrossingEdits;
    private readonly admitMerged: NonNullable<HostDocumentOptions["admitMerged"]>;
    private readonly routeLayout: FlowRouteLayoutPort;

    constructor(text: string, options: HostDocumentOptions = {}) {
        this.currentText = text;
        this.versions = [{ revision: 0, text, cause: "opened" }];
        this.crossingEdits = options.crossingEdits ?? "merge";
        this.admitMerged = options.admitMerged ?? admitMergedBpmn;
        this.routeLayout = options.routeLayout ?? new BpmnJsFlowRouteLayout();
    }

    get text(): string {
        return this.currentText;
    }

    get revision(): number {
        return this.currentRevision;
    }

    /** The revision the newest page write the document holds left it at; `undefined` before one. */
    get pageEditsFrom(): number | undefined {
        return this.editsFrom;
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
        let written: WebviewWriteResult | undefined;
        try {
            written = this.writeOrMerge(content, documentRevision, base, revision);
            return written;
        } finally {
            // EditorSessionStore.recordPageEdit: the document holds the write.
            if (written && written.outcome !== "dropped") this.editsFrom = this.currentRevision;
            // EditorDocumentSync.sync: the page's next write there is made on this text; this host refuses no write.
            const importedText =
                baseContent ??
                (this.lastWrite?.revision === revision ? this.lastWrite.importedText : undefined);
            this.lastWrite = { revision, content, importedText };
        }
    }

    private writeOrMerge(
        content: string,
        documentRevision: number | undefined,
        base: string | undefined,
        revision: number,
    ): WebviewWriteResult {
        if (this.isRevisionCurrent(documentRevision)) {
            // VsCodeEditorHandle.writeContent applies no edit for an unchanged text, so it stays clean.
            this.change(content, "webviewWrite");
            return { outcome: "accepted" };
        }
        if (this.crossingEdits === "drop") {
            return { outcome: "dropped", reason: "stale", base: undefined };
        }
        if (base === undefined) return { outcome: "dropped", reason: "noBase", base };
        return this.merge(base, content, revision);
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

    private merge(base: string, ours: string, revision: number): WebviewWriteResult {
        const theirs = this.currentText;
        const sides = { base, ours, theirs };
        const own = this.ownMergedEdits.ownTextOn(revision, base);
        const merge = this.admittedMerge(sides, own);
        if (merge.kind === "alreadyMerged") return { outcome: "alreadyMerged" };
        if (merge.kind === "refused") {
            const { reason, part } = merge;
            return { outcome: "dropped", reason, base, ...(part && { part }) };
        }
        this.ownMergedEdits.merged({
            revision: this.currentRevision,
            theirs,
            written: merge.text,
        });
        this.currentRevision += 1;
        const { routesDerived, without } = merge;
        this.change(merge.text, "mergedWrite", {
            sides: without ? { ...sides, ours: without.rest } : sides,
            routesDerived,
        });
        return { outcome: "merged", ...(without && { part: without.part }) };
    }

    private admittedMerge(sides: CrossingEditSides, own: string | undefined): AdmittedMerge {
        const merge = this.admittedWhole(sides, own);
        if (merge.kind !== "refused" || !LIES_IN_THE_EDIT.has(merge.reason)) return merge;
        return this.admittedInPart(sides, own) ?? merge;
    }

    // CrossingEditMerge.admittedInPart: without the units that do not merge alone.
    private admittedInPart(
        sides: CrossingEditSides,
        own: string | undefined,
    ): AdmittedMerge | undefined {
        const trials = editInParts<RefusedReason>(sides);
        let merge: AdmittedMerge | undefined;
        let step = trials.next();
        while (!step.done) {
            const { sides: part, gated } = step.value;
            merge = this.admittedWhole(part, own, gated);
            step = trials.next(merge.kind === "refused" ? merge.reason : undefined);
        }
        if (!step.value || !merge) return undefined;
        const { base, kept, dropped, refusal } = step.value;
        const part = { reason: refusal, base, content: dropped };
        return merge.kind === "merged"
            ? { ...merge, without: { part, rest: kept } }
            : { kind: "refused", reason: refusal, part };
    }

    // CrossingEditMerge.admittedWhole: over the page's own merged edits where the merge refuses.
    private admittedWhole(
        sides: CrossingEditSides,
        own: string | undefined,
        gated = true,
    ): AdmittedMerge {
        const merge = gated ? this.admitted(sides) : this.merged(sides);
        if (merge.kind !== "refused" || own === undefined) return merge;
        const underOwn = baseUnderOwnEdits({ ...sides, own });
        if (underOwn === undefined) return merge;
        const onOwn = this.admitted(
            { base: underOwn, ours: sides.ours, theirs: own },
            { ...sides, theirs: own },
        );
        const overOwn =
            onOwn.kind !== "merged" || sameDocumentText(sides.theirs, own)
                ? onOwn
                : this.admitted({ base: own, ours: onOwn.text, theirs: sides.theirs });
        if (overOwn.kind === "refused") return merge;
        if (overOwn === onOwn || overOwn.kind !== "merged" || onOwn.kind !== "merged") {
            return overOwn;
        }
        const routesDerived = [...new Set([...onOwn.routesDerived, ...overOwn.routesDerived])];
        return { ...overOwn, routesDerived };
    }

    private admitted(sides: CrossingEditSides, judged: CrossingEditSides = sides): AdmittedMerge {
        const merge = this.merged(sides);
        if (merge.kind !== "merged") return merge;
        const verdict = this.admitMerged(merge, judged);
        if (verdict !== "admitted") return { kind: "refused", reason: verdict };
        return { kind: "merged", text: merge.text, routesDerived: merge.routesDerived };
    }

    private merged(sides: CrossingEditSides) {
        const merge = mergeCrossingEditDerivingRoutes(sides, this.routeLayout);
        if (merge.kind === "merged" || merge.kind === "alreadyMerged") return merge;
        return { kind: "refused", reason: merge.kind } as const;
    }

    private change(
        text: string,
        cause: HostTextVersion["cause"],
        merged?: Required<Pick<HostTextVersion, "sides" | "routesDerived">>,
    ): void {
        if (text === this.currentText) return;
        this.currentText = text;
        this.dirty = true;
        this.versions.push({ revision: this.currentRevision, text, cause, ...merged });
    }
}
