import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const requireFromPackage = createRequire(import.meta.url);

function resolveImport(specifier, importer) {
    const relative = join(dirname(importer), specifier);
    return existsSync(relative) ? relative : requireFromPackage.resolve(specifier);
}

/** The sheets that hold rules, in the order postcss-import inlines them: each once, before its importer. */
export function sheetsWithRules(sheet, seen = new Set()) {
    seen.add(sheet);
    const source = readFileSync(sheet, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    const imports = [...source.matchAll(/@import\s+"([^"]+)";/g)].map(([, specifier]) =>
        resolveImport(specifier, sheet),
    );
    const sheets = [];
    for (const imported of imports) {
        if (!seen.has(imported)) sheets.push(...sheetsWithRules(imported, seen));
    }
    const ownRules = source.replace(/@import\s+"[^"]+";/g, "").trim();
    return ownRules ? [...sheets, sheet] : sheets;
}
