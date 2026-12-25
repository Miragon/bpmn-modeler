import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

import { describe, expect, it } from "vitest";

const requireFromTheiaMonaco = createRequire(
    createRequire(__filename).resolve("@theia/monaco/package.json"),
);
const monacoSources = join(
    dirname(requireFromTheiaMonaco.resolve("@theia/monaco-editor-core/package.json")),
    "esm/vs",
);

// Theia sets Monaco's colours from the theme, but not these; VS Code's workbench sets them there.
const DESIGN_TOKEN =
    /var\((--vscode-(?:bodyFontSize|codiconFontSize|cornerRadius|fontSize|fontWeight|shadow|spacing|strokeThickness)[\w-]*)/g;

function designTokensUsedByMonaco(): string[] {
    const tokens = readdirSync(monacoSources, { recursive: true, encoding: "utf8" })
        .filter((file) => file.endsWith(".css"))
        .flatMap((file) => [
            ...readFileSync(join(monacoSources, file), "utf8").matchAll(DESIGN_TOKEN),
        ])
        .map(([, token]) => token);
    return [...new Set(tokens)].sort();
}

describe("miragon.css", () => {
    it("defines the size, corner, shadow, spacing and stroke tokens Monaco's stylesheets use", () => {
        const styles = readFileSync(join(__dirname, "miragon.css"), "utf8");
        const used = designTokensUsedByMonaco();

        expect(used).toContain("--vscode-shadow-lg");
        expect(used.filter((token) => !styles.includes(`${token}:`))).toEqual([]);
    });
});
