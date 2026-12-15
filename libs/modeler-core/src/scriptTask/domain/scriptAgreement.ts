/** What a script tab's edit does to the document's script. */
export type ScriptWriteDecision =
    | { readonly kind: "held" }
    | { readonly kind: "write" }
    | { readonly kind: "refused"; readonly documentScript: string }
    | { readonly kind: "gone" };

export const MAX_POSTED_SCRIPTS = 0;

export class ScriptAgreement {
    static unknown(): ScriptAgreement {
        return new ScriptAgreement();
    }

    static on(_content: string): ScriptAgreement {
        return new ScriptAgreement();
    }

    agreedOn(_content: string): ScriptAgreement {
        return this;
    }

    posted(_content: string): ScriptAgreement {
        return this;
    }

    decide(_inDocument: string | undefined, _edit: string): ScriptWriteDecision {
        return { kind: "held" };
    }
}
