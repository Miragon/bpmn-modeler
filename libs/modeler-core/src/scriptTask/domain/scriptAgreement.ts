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

/** What a page reports of a script in its model, and the document revision that model stood on, where it says. */
export interface ScriptReport {
    readonly revision: number | undefined;
    /** `undefined` where the model has no such script any more. */
    readonly content: string | undefined;
}

export type ScriptReportVerdict = "stale" | "echo" | "change";

/** How many edits a page took are kept; a page syncs them within a debounce, so few are ever unsynced. */
export const MAX_POSTED_SCRIPTS = 8;

/**
 * The script a tab and the document last agreed on, plus the edits a page
 * took since: a page torn down before it synced one leaves the agreed
 * script in the document, and one that synced leaves the edit there, so the
 * document may hold either without an outside change.
 */
export class ScriptAgreement {
    private constructor(
        private readonly agreed: string | undefined,
        private readonly postedScripts: readonly string[],
    ) {}

    /** A tab whose script the core never read, such as a file the user opened: any script is written over. */
    static unknown(): ScriptAgreement {
        return new ScriptAgreement(undefined, []);
    }

    static on(script: string): ScriptAgreement {
        return new ScriptAgreement(script, []);
    }

    agreedOn(script: string, _revision?: number): ScriptAgreement {
        return ScriptAgreement.on(script);
    }

    report(
        _report: ScriptReport,
        _pageEditsFrom?: number,
    ): {
        verdict: ScriptReportVerdict;
        next: ScriptAgreement;
    } {
        return { verdict: "change", next: this };
    }

    importedAt(_revision: number): ScriptReport | undefined {
        return undefined;
    }

    pageReloaded(): ScriptAgreement {
        return this;
    }

    /** A page took `script` and syncs it into the document itself. */
    posted(script: string): ScriptAgreement {
        return new ScriptAgreement(
            this.agreed,
            [...this.postedScripts, script].slice(-MAX_POSTED_SCRIPTS),
        );
    }

    /** Whether the document holding `script` came from the tab: the script they agreed on, or an edit a page took. */
    fromTab(script: string): boolean {
        return [this.agreed, ...this.postedScripts].some(
            (own) => own !== undefined && sameScript(own, script),
        );
    }

    /** `inDocument` is the document's script, or `undefined` where it has none. */
    decide(inDocument: string | undefined, edit: string): ScriptWriteDecision {
        if (inDocument === undefined) return { kind: "gone" };
        if (sameScript(inDocument, edit)) return { kind: "held" };
        return this.agreed === undefined || this.fromTab(inDocument)
            ? { kind: "write" }
            : { kind: "refused", documentScript: inDocument };
    }
}
