/** A pull request or a branch merged on top of a ref, in a throwaway worktree. */
export type MergeItem =
    | { readonly kind: "pullRequest"; readonly number: number }
    | { readonly kind: "branch"; readonly name: string };

/** The designIQ code a run tests: the checkout as it is, or a ref with local merges. */
export type DesignIqStateSpec =
    | { readonly kind: "checkout" }
    | { readonly kind: "ref"; readonly ref: string; readonly mergeItems: readonly MergeItem[] };

// What git accepts in a ref name, minus anything a shell or a refspec would read.
const REF_NAME = /^[A-Za-z0-9][A-Za-z0-9._/-]*$/;

function mergeItemOf(text: string): MergeItem | undefined {
    if (/^\d+$/.test(text)) {
        const number = Number(text);
        return number > 0 ? { kind: "pullRequest", number } : undefined;
    }
    return REF_NAME.test(text) ? { kind: "branch", name: text } : undefined;
}

/** `.`, or `<ref>[+<pr-number>|+<branch>]...` such as `main+531+532`. */
export function parseDesignIqStateSpec(text: string): DesignIqStateSpec | { error: string } {
    if (text === ".") return { kind: "checkout" };
    const [ref, ...rest] = text.split("+");
    if (!REF_NAME.test(ref)) return { error: `"${text}" names no ref before its first "+"` };
    const mergeItems: MergeItem[] = [];
    for (const part of rest) {
        const item = mergeItemOf(part);
        if (!item) return { error: `"${text}": "${part}" is neither a PR number nor a branch` };
        mergeItems.push(item);
    }
    return { kind: "ref", ref, mergeItems };
}

export function fetchRefspecOf(item: MergeItem): string {
    return item.kind === "pullRequest" ? `pull/${item.number}/head` : item.name;
}

export function mergeItemLabel(item: MergeItem): string {
    return item.kind === "pullRequest" ? `#${item.number}` : item.name;
}

/** A name for the state's folders and columns. */
export function stateLabel(spec: DesignIqStateSpec): string {
    if (spec.kind === "checkout") return "checkout";
    const items = spec.mergeItems.map((item) =>
        item.kind === "pullRequest" ? String(item.number) : item.name,
    );
    return [spec.ref, ...items].join("+").replaceAll("/", "-");
}
