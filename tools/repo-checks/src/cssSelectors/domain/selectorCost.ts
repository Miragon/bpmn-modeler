import { isTestOrDeclarationFile } from "@miragon/architecture-testing/domain";

export type SimpleSelector =
    | { readonly kind: "id" | "class" | "tag" | "universal"; readonly name: string }
    | { readonly kind: "attribute"; readonly name: string; readonly operator: string | undefined }
    | {
          readonly kind: "pseudo";
          readonly name: string;
          readonly arguments: readonly ComplexSelector[];
      }
    | { readonly kind: "other" };

export type Compound = readonly SimpleSelector[];

/** Its compounds from left to right; the last one is the subject. */
export type ComplexSelector = readonly Compound[];

export interface WrittenSelector {
    readonly file: string;
    /** The selector as written, its whitespace collapsed. */
    readonly text: string;
    readonly compounds: ComplexSelector;
}

export type SelectorCostRule = "universal-rightmost" | "style-substring";

export interface AllowListEntry {
    readonly rule: string;
    readonly file: string;
    readonly selector: string;
}

export interface SelectorCostViolation extends AllowListEntry {
    readonly rule: SelectorCostRule;
}

/** Selectors by file, by rule name. */
export type SelectorCostAllowList = Readonly<
    Record<string, Readonly<Record<string, readonly string[]>>>
>;

const STYLESHEET = /\.css$/;
const CHECKED_FOLDERS = ["apps/", "libs/", "packages/"];
// Pages without a diagram canvas: their few hundred elements make no selector costly.
const PAGES_WITHOUT_CANVAS = [
    "apps/add-ons-webview/",
    "apps/deployment-webview/",
    "apps/form-webview/",
];

export function isCheckedStylesheet(path: string): boolean {
    return (
        STYLESHEET.test(path) &&
        CHECKED_FOLDERS.some((folder) => path.startsWith(folder)) &&
        !PAGES_WITHOUT_CANVAS.some((folder) => path.startsWith(folder)) &&
        !isTestOrDeclarationFile(path)
    );
}

// Chromium keeps a rule list of their own for these, so they key a compound like a class does.
const KEYED_PSEUDO_CLASSES: ReadonlySet<string> = new Set([
    ":root",
    ":focus",
    ":focus-visible",
    ":host",
    ":link",
    ":visited",
    ":any-link",
    ":-webkit-any-link",
]);
// Nearly every canvas node carries them, so their bucket holds the whole page.
const UNKEYED_ATTRIBUTES: ReadonlySet<string> = new Set(["style", "class"]);
// Chromium files only a single-argument :is() or :where() under its argument's key.
const KEY_FORWARDING_PSEUDO_CLASSES: ReadonlySet<string> = new Set([":is", ":where"]);
const SUBSTRING_OPERATORS: ReadonlySet<string> = new Set(["*=", "^=", "$=", "~="]);

export function costRulesBroken(selector: ComplexSelector): SelectorCostRule[] {
    const rules: SelectorCostRule[] = [];
    if (!hasKey(subjectOf(selector))) {
        rules.push("universal-rightmost");
    }
    if (matchesStyleSubstring(selector)) {
        rules.push("style-substring");
    }
    return rules;
}

function subjectOf(selector: ComplexSelector): Compound {
    return selector[selector.length - 1] ?? [];
}

function hasKey(compound: Compound): boolean {
    return compound.some((simple) => {
        switch (simple.kind) {
            case "id":
            case "class":
            case "tag":
                return true;
            case "attribute":
                return !UNKEYED_ATTRIBUTES.has(simple.name.toLowerCase());
            case "pseudo":
                return (
                    KEYED_PSEUDO_CLASSES.has(simple.name) ||
                    (KEY_FORWARDING_PSEUDO_CLASSES.has(simple.name) &&
                        simple.arguments.length === 1 &&
                        hasKey(subjectOf(simple.arguments[0])))
                );
            default:
                return false;
        }
    });
}

function matchesStyleSubstring(selector: ComplexSelector): boolean {
    return selector.some((compound) =>
        compound.some((simple) => {
            switch (simple.kind) {
                case "attribute":
                    return (
                        simple.name.toLowerCase() === "style" &&
                        simple.operator !== undefined &&
                        SUBSTRING_OPERATORS.has(simple.operator)
                    );
                case "pseudo":
                    return simple.arguments.some(matchesStyleSubstring);
                default:
                    return false;
            }
        }),
    );
}

const RULE_ORDER: readonly SelectorCostRule[] = ["style-substring", "universal-rightmost"];

/** Each rule a selector breaks, once per file and selector text, sorted by rule, file and selector. */
export function selectorCostViolations(
    selectors: readonly WrittenSelector[],
): SelectorCostViolation[] {
    const byKey = new Map<string, SelectorCostViolation>();
    for (const { file, text, compounds } of selectors) {
        for (const rule of costRulesBroken(compounds)) {
            byKey.set(keyOf({ rule, file, selector: text }), { rule, file, selector: text });
        }
    }
    return [...byKey.values()].sort(
        (a, b) =>
            RULE_ORDER.indexOf(a.rule) - RULE_ORDER.indexOf(b.rule) ||
            compareText(a.file, b.file) ||
            compareText(a.selector, b.selector),
    );
}

function compareText(a: string, b: string): number {
    return a < b ? -1 : a > b ? 1 : 0;
}

function keyOf({ rule, file, selector }: AllowListEntry): string {
    return JSON.stringify([rule, file, selector]);
}

function allowListEntries(allowList: SelectorCostAllowList): AllowListEntry[] {
    return Object.entries(allowList).flatMap(([rule, files]) =>
        Object.entries(files).flatMap(([file, selectors]) =>
            selectors.map((selector) => ({ rule, file, selector })),
        ),
    );
}

export function unlistedViolations(
    violations: readonly SelectorCostViolation[],
    allowList: SelectorCostAllowList,
): SelectorCostViolation[] {
    const listed = new Set(allowListEntries(allowList).map(keyOf));
    return violations.filter((violation) => !listed.has(keyOf(violation)));
}

/** An entry no selector needs any more fails the check, so the list only shrinks. */
export function staleAllowListEntries(
    violations: readonly SelectorCostViolation[],
    allowList: SelectorCostAllowList,
): AllowListEntry[] {
    const needed = new Set(violations.map(keyOf));
    return allowListEntries(allowList).filter((entry) => !needed.has(keyOf(entry)));
}

const CANVAS_COST = "about 100k nodes on a large canvas, five full restyles per drag";

const REMEDY: Readonly<Record<SelectorCostRule, string>> = {
    "universal-rightmost": `its rightmost compound has no class, id, tag or attribute of its own outside a multi-argument :is(), :where(), :not() or :has() (a [style] or [class] does not count), so Chromium files it under no key and tries it on every element of the page at every restyle: ${CANVAS_COST}. Give the rightmost compound a class of its own, split a multi-argument :is() or :where() into one selector per argument, and wrap a key in a single-argument :where() where it must add no specificity`,
    "style-substring": `it matches a substring of the style attribute, which nearly every canvas node carries and Chromium serializes to text to compare on every node the rule is tried on, at every restyle: ${CANVAS_COST}. Key the rule on a class or a data attribute the renderer sets, not on the inline style text`,
};

export function violationMessage({ rule, file, selector }: SelectorCostViolation): string {
    return `${file}: \`${selector}\` breaks ${rule}: ${REMEDY[rule]}`;
}
