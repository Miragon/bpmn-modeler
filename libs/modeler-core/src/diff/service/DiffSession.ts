import type { DiffOrigin, DiffSide } from "@miragon/bpmn-modeler-types";

import { inPaneOrder } from "../domain/mergePaneSide";
import { DiffPaneHandle } from "../port/DiffPaneHandle";
import { MergePaneUris } from "../port/MergeSidesView";

/**
 * A paired BPMN diff view: the session the diff service revolves around,
 * holding both pane handles.
 *
 * An explicit object that owns both URIs and both pane slots, rather than a
 * pairing implied by mutual `partner` pointers on two pane records. A session
 * can exist with zero, one, or two attached panes — this matters because:
 *
 * - `compare-files` sessions are created up front with both URIs known but
 *   no panes attached yet; the panes attach as VS Code resolves the two
 *   sides of the diff tab.
 * - A fully-attached session becomes half-attached again when the user
 *   closes one pane (e.g. drags a tab out), and empty when both are gone.
 *
 * Side assignment is fixed at construction time — `before` and `after` are
 * inherent to the session, not inferred from the pane that attaches first.
 */
export class DiffSession {
    // Wall-clock ms at construction — used by the TTL sweeper in the store.
    readonly createdAt: number = Date.now();

    private beforePane?: DiffPaneHandle;

    private afterPane?: DiffPaneHandle;

    /**
     * Prefer the origin-specific factories ({@link forCompareFiles},
     * {@link forScm}) over calling this directly — they encapsulate each
     * origin's side-assignment rule.
     *
     * `origin` surfaces in the diff-legend UI so compare-files panes can show
     * origin-specific affordances (the filename label, the swap button) that
     * don't apply to SCM diffs.
     */
    constructor(
        readonly origin: DiffOrigin,
        readonly beforeUri: string,
        readonly afterUri: string,
    ) {}

    /**
     * Builds a `compare-files` session with the caller's left/right order
     * fixed as before/after. Matches the visual order VS Code renders
     * `vscode.diff(a, b)` in — no inference is necessary because the
     * extension itself supplied both URIs.
     */
    static forCompareFiles(leftUri: string, rightUri: string): DiffSession {
        return new DiffSession("compare-files", leftUri, rightUri);
    }

    /**
     * Builds a `merge` session of a conflicted file's two sides, each in its
     * fixed pane: current before (left), incoming after (right).
     */
    static forMerge(uris: MergePaneUris): DiffSession {
        return new DiffSession("merge", ...inPaneOrder(uris));
    }

    /**
     * Builds a `merge-result` session: a Git stage left and a copy of the
     * built working file right, both served read-only.
     */
    static forResultComparison(stageUri: string, resultUri: string): DiffSession {
        return new DiffSession("merge-result", stageUri, resultUri);
    }

    /**
     * Builds an `scm` session from two panes already sorted into before and
     * after, by `scmSides` where the host pairs them itself.
     */
    static forScm(before: DiffPaneHandle, after: DiffPaneHandle): DiffSession {
        return DiffSession.forScmVersions(before.uri, after.uri);
    }

    /** Builds an `scm` session the host opens itself, with both versions' URIs known up front. */
    static forScmVersions(beforeUri: string, afterUri: string): DiffSession {
        return new DiffSession("scm", beforeUri, afterUri);
    }

    /**
     * Returns the canonical side for the given URI, or `undefined` when the
     * URI belongs to neither slot of this session.
     */
    sideFor(uri: string): DiffSide | undefined {
        if (uri === this.beforeUri) {
            return "before";
        }
        if (uri === this.afterUri) {
            return "after";
        }
        return undefined;
    }

    /**
     * Returns `true` when a pane has already attached for `uri`'s side.
     */
    hasPaneFor(uri: string): boolean {
        const side = this.sideFor(uri);
        if (side === "before") {
            return this.beforePane !== undefined;
        }
        if (side === "after") {
            return this.afterPane !== undefined;
        }
        return false;
    }

    /**
     * Attaches `handle` to the slot matching its URI.
     *
     * @returns The assigned side, or `undefined` when the handle's URI does
     *   not belong to this session. Callers should treat `undefined` as a
     *   programming error — only the owning diff machinery should be
     *   attaching panes, and it should only do so after a successful
     *   session lookup.
     */
    attachPane(handle: DiffPaneHandle): DiffSide | undefined {
        const side = this.sideFor(handle.uri);
        if (side === "before") {
            this.beforePane = handle;
        } else if (side === "after") {
            this.afterPane = handle;
        }
        return side;
    }

    /**
     * Drops `handle` from whichever slot held it (no-op if unknown).
     */
    detachPane(handle: DiffPaneHandle): void {
        if (this.beforePane === handle) {
            this.beforePane = undefined;
        }
        if (this.afterPane === handle) {
            this.afterPane = undefined;
        }
    }

    /**
     * Returns the opposite pane, or `undefined` when unpaired.
     */
    partnerOf(handle: DiffPaneHandle): DiffPaneHandle | undefined {
        if (this.beforePane === handle) {
            return this.afterPane;
        }
        if (this.afterPane === handle) {
            return this.beforePane;
        }
        return undefined;
    }

    /**
     * The before-side pane, or `undefined` when not yet attached.
     */
    before(): DiffPaneHandle | undefined {
        return this.beforePane;
    }

    /**
     * The after-side pane, or `undefined` when not yet attached.
     */
    after(): DiffPaneHandle | undefined {
        return this.afterPane;
    }

    /**
     * All currently-attached panes (0 to 2).
     */
    attachedPanes(): DiffPaneHandle[] {
        const panes: DiffPaneHandle[] = [];
        if (this.beforePane) {
            panes.push(this.beforePane);
        }
        if (this.afterPane) {
            panes.push(this.afterPane);
        }
        return panes;
    }

    /**
     * Returns `true` when neither slot holds a pane.
     */
    isEmpty(): boolean {
        return this.beforePane === undefined && this.afterPane === undefined;
    }

    /** Both panes, once both have attached and reported ready. */
    armedPanes(): { readonly before: DiffPaneHandle; readonly after: DiffPaneHandle } | undefined {
        const before = this.beforePane;
        const after = this.afterPane;
        return before?.isReady() && after?.isReady() ? { before, after } : undefined;
    }

    /**
     * Returns `true` when both panes have attached and reported ready.
     */
    isArmed(): boolean {
        return (
            this.beforePane !== undefined &&
            this.afterPane !== undefined &&
            this.beforePane.isReady() &&
            this.afterPane.isReady()
        );
    }
}
