import { sameDocumentText as sameScript } from "../../editorSession/domain/documentWrite";

/**
 * What a script tab's edit does to the document's script: `held` where the
 * document already has it, `write` over the script the tab last matched,
 * `refused` where the script changed outside since, and `gone` where the
 * document has no such script any more.
 */
export type ScriptWriteDecision =
    | { readonly kind: "held" }
    | { readonly kind: "write" }
    | { readonly kind: "refused"; readonly documentScript: string }
    | { readonly kind: "gone" };

/** A page's report of a script in its model, at the document revision that model stood on where the page says. */
export interface ScriptReport {
    readonly revision: number | undefined;
    /** `undefined` where the model has no such script any more. */
    readonly content: string | undefined;
}

/**
 * What a page's report does to the tab: `stale` where the page made it on a
 * text older than the newest one known to hold the tab's script, `echo` where
 * it is that script, and `change` where the model changed it, which the tab
 * shows (or closes for, once removed).
 */
export type ScriptReportVerdict = "stale" | "echo" | "change";

/** How many edits a page took are kept; a page syncs them within a debounce, so few are ever unsynced. */
export const MAX_POSTED_SCRIPTS = 8;

/** The script the page's model holds, as far as its reports and the edits it took say. */
interface PageScript {
    readonly script: string | undefined;
}

function newer(a: number | undefined, b: number | undefined): number | undefined {
    if (a === undefined) return b;
    return b === undefined ? a : Math.max(a, b);
}

/**
 * The script a tab and the document last agreed on, plus the edits a page
 * took since: a page torn down before it synced one leaves the agreed
 * script in the document, and one that synced leaves the edit there, so the
 * document may hold either without an outside change. It also keeps the
 * newest revision known to hold the tab's newest script, against which a
 * page's report is judged, and the script the page last held, which a page
 * import that reported no change of it still holds.
 */
export class ScriptAgreement {
    private constructor(
        private readonly agreed: string | undefined,
        private readonly postedScripts: readonly string[],
        private readonly heldFrom: number | undefined,
        private readonly onPage: PageScript | undefined,
    ) {}

    /** A tab whose script the core never read, such as a file the user opened: any script is written over. */
    static unknown(): ScriptAgreement {
        return new ScriptAgreement(undefined, [], undefined, undefined);
    }

    /** A tab the page opened on `script`. */
    static on(script: string): ScriptAgreement {
        return new ScriptAgreement(script, [], undefined, { script });
    }

    /**
     * The document holds `script` from `revision` on: the core wrote the tab's
     * edit or found it there, or set the tab to the document's script.
     */
    agreedOn(script: string, revision?: number): ScriptAgreement {
        return new ScriptAgreement(script, [], newer(this.heldFrom, revision), this.onPage);
    }

    /** A page took `script` and syncs it into the document itself. */
    posted(script: string): ScriptAgreement {
        return new ScriptAgreement(
            this.agreed,
            [...this.postedScripts, script].slice(-MAX_POSTED_SCRIPTS),
            this.heldFrom,
            { script },
        );
    }

    /**
     * Judges a page's report. `pageEditsFrom` is the revision the newest page
     * edit the document holds left it at: that edit holds whatever the page
     * held of the tab's script, so a report made on an older text is stale too.
     * A report without a revision is taken as a change, as a page that counts
     * none needs.
     */
    report(
        report: ScriptReport,
        pageEditsFrom?: number,
    ): { readonly verdict: ScriptReportVerdict; readonly next: ScriptAgreement } {
        const verdict = this.judge(report, pageEditsFrom);
        const onPage = { script: report.content };
        const next =
            verdict === "change" && report.content !== undefined
                ? new ScriptAgreement(
                      report.content,
                      [],
                      newer(this.heldFrom, report.revision),
                      onPage,
                  )
                : new ScriptAgreement(this.agreed, this.postedScripts, this.heldFrom, onPage);
        return { verdict, next };
    }

    /**
     * What the page's import of `revision` says of the script where it
     * reported no change of it: the page holds the script it held before.
     */
    importedAt(revision: number): ScriptReport | undefined {
        return this.onPage && { revision, content: this.onPage.script };
    }

    /** A page that loaded again holds a script it has not reported. */
    pageReloaded(): ScriptAgreement {
        return new ScriptAgreement(this.agreed, this.postedScripts, this.heldFrom, undefined);
    }

    /** `inDocument` is the document's script, or `undefined` where it has none. */
    decide(inDocument: string | undefined, edit: string): ScriptWriteDecision {
        if (inDocument === undefined) return { kind: "gone" };
        if (sameScript(inDocument, edit)) return { kind: "held" };
        if (this.agreed === undefined) return { kind: "write" };
        const known = [this.agreed, ...this.postedScripts];
        return known.some((script) => sameScript(script, inDocument))
            ? { kind: "write" }
            : { kind: "refused", documentScript: inDocument };
    }

    private judge(report: ScriptReport, pageEditsFrom: number | undefined): ScriptReportVerdict {
        if (report.revision === undefined) return "change";
        const heldFrom = newer(this.heldFrom, pageEditsFrom);
        if (heldFrom !== undefined && report.revision < heldFrom) return "stale";
        const newest = this.postedScripts[this.postedScripts.length - 1] ?? this.agreed;
        return newest !== undefined &&
            report.content !== undefined &&
            sameScript(newest, report.content)
            ? "echo"
            : "change";
    }
}
