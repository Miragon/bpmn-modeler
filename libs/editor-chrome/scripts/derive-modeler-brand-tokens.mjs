import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import postcss from "postcss";

const BRAND_DIR = new URL("../src/theme/adapter/in/brand/", import.meta.url);
const VENDORED = new URL("cd-tokens.generated.css", BRAND_DIR);
const DERIVED = new URL("modelerBrandTokens.generated.css", BRAND_DIR);

const HEADER =
    "/* Derived from cd-tokens.generated.css by libs/editor-chrome/scripts/derive-modeler-brand-tokens.mjs. Do not edit; run the script. */\n";

const FAMILIES = [
    { theme: "data-bpmn-theme", contrast: "data-bpmn-contrast" },
    { theme: "data-dmn-theme", contrast: "data-dmn-contrast" },
];

// `[data-cd-theme]`, `[data-cd-theme="light|dark"]`, `[data-cd-kontrast="hoch"]` and compounds of them.
const TOKEN_SELECTOR =
    /^(?::root|(?:\[data-cd-theme(?:="(light|dark|system)")?\]|\[data-cd-kontrast="hoch"\])+)$/;

/**
 * The cd mode for one compound selector, or undefined when an instance attribute cannot express it:
 * `system` follows prefers-color-scheme, and descendants such as `::selection` or `.cd-nur-*` are no tokens.
 */
function modeOf(selector) {
    const compound = selector.trim();
    if (!TOKEN_SELECTOR.test(compound) || compound.includes('"system"')) return undefined;
    if (compound === ":root") return { root: true };
    return {
        theme:
            compound.match(/\[data-cd-theme(?:="(light|dark)")?\]/)?.[1] ??
            (compound.includes("[data-cd-theme]") ? "any" : undefined),
        highContrast: compound.includes("[data-cd-kontrast"),
    };
}

function familySelector({ theme, contrast }, mode) {
    if (mode.root) return `[${theme}]`;
    const themePart =
        mode.theme === undefined
            ? ""
            : mode.theme === "any"
              ? `[${theme}]`
              : `[${theme}="${mode.theme}"]`;
    return themePart + (mode.highContrast ? `[${contrast}="high"]` : "");
}

/** Keys the vendored brand tokens on the modeler instances' own theme and contrast attributes. */
export function deriveModelerBrandTokens(vendoredCss) {
    const root = postcss.parse(vendoredCss);
    root.walkComments((comment) => comment.remove());
    root.walkRules((rule) => {
        const kept = rule.selectors.map(modeOf).filter((mode) => mode !== undefined);
        if (kept.length === 0) {
            rule.remove();
            return;
        }
        rule.selectors = kept.flatMap((mode) =>
            FAMILIES.map((family) => familySelector(family, mode)),
        );
        rule.walkDecls((declaration) => {
            if (!declaration.prop.startsWith("--")) declaration.remove();
        });
        if (!rule.nodes?.length) rule.remove();
    });
    // The instance attribute alone decides the mode, in print too, like the packages' own dark sheets.
    root.walkAtRules("media", (media) => {
        if (media.params === "screen") media.replaceWith(media.nodes);
    });
    root.walkAtRules((atRule) => {
        if (!atRule.nodes?.length) atRule.remove();
    });
    const formatted = root.toResult({ map: false }).css;
    return HEADER + reformat(formatted);
}

// postcss keeps the source's whitespace; one rule per line group keeps the derived file readable.
function reformat(css) {
    return (
        postcss
            .parse(css)
            .nodes.map((node) => print(node, ""))
            .join("\n") + "\n"
    );
}

function print(node, indent) {
    if (node.type === "atrule") {
        return `${indent}@${node.name} ${node.params} {\n${node.nodes.map((child) => print(child, `${indent}  `)).join("\n")}\n${indent}}`;
    }
    const declarations = node.nodes.map(
        (declaration) => `${indent}  ${declaration.prop}: ${declaration.value};`,
    );
    return `${indent}${node.selectors.join(", ")} {\n${declarations.join("\n")}\n${indent}}`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    writeFileSync(DERIVED, deriveModelerBrandTokens(readFileSync(VENDORED, "utf8")));
}
