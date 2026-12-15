import { normalizeLineEndings } from "@miragon/bpmn-modeler-types/domain";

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

/** How many edits a page took are kept; a page syncs them within a debounce, so few are ever unsynced. */
export const MAX_POSTED_SCRIPTS = 8;

function sameScript(a: string, b: string): boolean {
    return normalizeLineEndings(a) === normalizeLineEndings(b);
}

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

    agreedOn(script: string): ScriptAgreement {
        return ScriptAgreement.on(script);
    }

    /** A page took `script` and syncs it into the document itself. */
    posted(script: string): ScriptAgreement {
        return new ScriptAgreement(
            this.agreed,
            [...this.postedScripts, script].slice(-MAX_POSTED_SCRIPTS),
        );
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
}
