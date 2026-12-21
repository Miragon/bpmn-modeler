import { readFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import type { Alias } from "vite";
import type { ViteUserConfig } from "vitest/config";

type CoverageOptions = NonNullable<NonNullable<ViteUserConfig["test"]>["coverage"]>;
type BrowserOptions = NonNullable<NonNullable<ViteUserConfig["test"]>["browser"]>;

const repoRoot = __dirname;

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
const literalReplacement = (path: string) => path.replace(/\$/g, "$$$$");

const tsconfigPaths = (
    JSON.parse(readFileSync(resolve(repoRoot, "tsconfig.base.json"), "utf8")) as {
        compilerOptions: { paths: Record<string, [string]> };
    }
).compilerOptions.paths;

// Anchored regexes so `@miragon/bpmn-modeler` cannot swallow `@miragon/bpmn-modeler/diff`
// regardless of order, and `x/*` keys keep deep imports such as `…-append-menu/templatePopupEntry` working.
export const workspaceAliases: Alias[] = Object.entries(tsconfigPaths).map(
    ([specifier, [target]]) =>
        specifier.endsWith("/*")
            ? {
                  find: new RegExp(`^${escapeRegExp(specifier.slice(0, -2))}/(.*)$`),
                  replacement: `${literalReplacement(resolve(repoRoot, target.slice(0, -2)))}/$1`,
              }
            : {
                  find: new RegExp(`^${escapeRegExp(specifier)}$`),
                  replacement: literalReplacement(resolve(repoRoot, target)),
              },
);

export function coveragePreset(
    workspaceDir: string,
    { exclude = [] }: { exclude?: string[] } = {},
): CoverageOptions {
    return {
        provider: "v8",
        reportsDirectory: resolve(repoRoot, "coverage", relative(repoRoot, workspaceDir)),
        reporter: ["text", "html", "json", "json-summary"],
        // Without an explicit include only files a test imports are measured,
        // so a new untested module would not lower the percentage.
        include: ["src/**/*.{ts,tsx}"],
        exclude: ["src/**/*.d.ts", "src/**/__fixtures__/**", ...exclude],
    };
}

// The caller passes the provider: every workspace's config loads this file, and only the
// browser targets install Playwright.
export function chromiumBrowserPreset(provider: BrowserOptions["provider"]): BrowserOptions {
    return { enabled: true, headless: true, provider, instances: [{ browser: "chromium" }] };
}

/**
 * How many of a statistical spec's seeded cases this run takes: all of them, or at most the
 * mutation run's `STATISTICAL_SPEC_CASES` (`stryker.config.mjs`), as such a spec runs for every
 * mutant it covers.
 */
export function statisticalCases(full: number): number {
    const limit = Number(process.env.STATISTICAL_SPEC_CASES);
    return Number.isInteger(limit) && limit > 0 ? Math.min(full, limit) : full;
}

/** Whether this run takes every statistical case, as a floor on a count over them needs. */
export function runsEveryStatisticalCase(): boolean {
    return statisticalCases(Number.MAX_SAFE_INTEGER) === Number.MAX_SAFE_INTEGER;
}
