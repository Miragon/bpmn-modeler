import type { Plugin, UserConfig } from "vite";

import { DARK_PAINT_GATE_CLASS } from "./libs/editor-chrome/src/theme/adapter/in/darkPaintGate";

/**
 * JSX transform and module resolution for every bundle that ships the BPMN or DMN modeler.
 * A bundle spreads it into its config; one with resolve entries of its own spreads
 * `modelerBundlePreset.resolve` into them, or its `resolve` would replace the preset's.
 */
export const modelerBundlePreset = {
    oxc: { jsx: { runtime: "automatic", importSource: "preact" } },
    resolve: {
        alias: [
            // A development build emits jsx-dev-runtime for libs/properties-panel TSX, but
            // @bpmn-io/properties-panel has no exports map to redirect it to its vendored
            // preact's jsx-runtime, which exports jsxDEV too.
            {
                find: "@bpmn-io/properties-panel/preact/jsx-dev-runtime",
                replacement: "@bpmn-io/properties-panel/preact/jsx-runtime",
            },
        ],
        // A second copy of any of these splits state that must be shared: preact's hooks,
        // moddle's types, CodeMirror's extensions.
        dedupe: [
            "preact",
            "inferno",
            "bpmn-js",
            "diagram-js",
            "bpmn-moddle",
            "moddle",
            "bpmn-js-create-append-anything",
            "@bpmn-io/properties-panel",
            "@codemirror/state",
            "@codemirror/view",
            "@codemirror/language",
            "@codemirror/autocomplete",
            "@codemirror/commands",
            "@codemirror/lint",
            "@codemirror/search",
            "@lezer/common",
            "@lezer/highlight",
            "@lezer/lr",
        ],
    },
} satisfies UserConfig;

// The oldest host: IntelliJ since-build 242 runs JCEF on Chromium 122.
export const HOST_CSS_TARGET = "chrome122";

const VS_CODE_LOADS_PER_VIEW_TYPE = 32;
// A merge view's two panes and an editor.
const WEBVIEWS_LOADING_AT_ONCE = 3;

/** The most files a webview may fetch at once, so that the webviews loading at once fit in VS Code's slots. */
export const WEBVIEW_FILES_AT_ONCE = Math.floor(
    VS_CODE_LOADS_PER_VIEW_TYPE / WEBVIEWS_LOADING_AT_ONCE,
);

/** A chunk of a build's output: its file and the chunks it imports. */
export interface BundleChunk {
    readonly fileName: string;
    readonly imports: readonly string[];
    readonly dynamicImports: readonly string[];
}

/** The files a load fetches at once: its chunk and the imported chunks not loaded yet. */
export interface ImportBurst {
    readonly chunk: string;
    readonly files: readonly string[];
}

/**
 * The page's first load, the entry with the chunks it imports, then every
 * dynamic import reachable from it with the files it fetches at once. An
 * import that several chains of dynamic imports reach counts from the chain
 * that loaded the least of it.
 */
export function importBursts(chunks: readonly BundleChunk[], entry: string): ImportBurst[] {
    const byFileName = new Map(chunks.map((chunk) => [chunk.fileName, chunk]));
    const closure = (fileName: string, into = new Set<string>()): Set<string> => {
        if (into.has(fileName)) return into;
        into.add(fileName);
        for (const imported of byFileName.get(fileName)?.imports ?? []) closure(imported, into);
        return into;
    };
    const firstLoad = closure(entry);
    const largest = new Map<string, readonly string[]>([[entry, [...firstLoad].sort()]]);
    // A chunk loaded earlier on the chain had its dynamic imports followed with less loaded.
    const follow = (loaded: ReadonlySet<string>, importers: Iterable<string>): void => {
        for (const importer of importers) {
            for (const target of byFileName.get(importer)?.dynamicImports ?? []) {
                if (loaded.has(target)) continue;
                const files = [...closure(target)].filter((file) => !loaded.has(file)).sort();
                if (files.length > (largest.get(target)?.length ?? 0)) largest.set(target, files);
                follow(new Set([...loaded, ...files]), files);
            }
        }
    };
    follow(firstLoad, firstLoad);
    return [...largest].map(([chunk, files]) => ({ chunk, files }));
}

/**
 * Fails the build when the page's first load or a dynamic import reachable
 * from `entry` fetches more than `WEBVIEW_FILES_AT_ONCE` files at once. VS
 * Code's webview service worker runs at most `VS_CODE_LOADS_PER_VIEW_TYPE`
 * resource loads at a time for all webviews of one view type, and the loads of
 * a webview closed mid-load keep their slots until its 30 s timeout: two merge
 * panes that fetch 16 files each fill it, and the next webview of the type
 * stays blank for those 30 s.
 */
function webviewImportBudget(options: { entry: string }): Plugin {
    return {
        name: "webview-import-budget",
        apply: "build",
        generateBundle(_outputOptions, bundle) {
            const chunks = Object.values(bundle).flatMap((output) =>
                output.type === "chunk" ? [output] : [],
            );
            const over = importBursts(chunks, options.entry).filter(
                (burst) => burst.files.length > WEBVIEW_FILES_AT_ONCE,
            );
            if (over.length === 0) return;
            const listed = over
                .map(
                    (burst) =>
                        `${burst.chunk} fetches ${burst.files.length} files at once (${burst.files.join(", ")})`,
                )
                .join("; ");
            this.error(
                `${listed}. A webview may fetch at most ${WEBVIEW_FILES_AT_ONCE} files at once: VS Code runs at most ` +
                    `${VS_CODE_LOADS_PER_VIEW_TYPE} resource loads at a time for all webviews of one view type, and a ` +
                    `webview closed mid-load holds its loads' slots for 30 s. Put small chunks into a group of the ` +
                    `bundle's output.codeSplitting.`,
            );
        },
    };
}

/** A chunk of a build's output: its file and how much code it renders of each module. */
export interface RenderedChunk {
    readonly fileName: string;
    readonly modules: Readonly<Record<string, { readonly renderedLength: number }>>;
}

/** A fixture module a chunk renders code of. */
export interface BundledFixture {
    readonly chunk: string;
    readonly fixture: string;
}

const UNDER_A_FIXTURES_FOLDER = /[\\/]__fixtures__[\\/]/;

/** The modules under a `__fixtures__` folder whose code the chunks render. */
export function bundledFixtures(chunks: readonly RenderedChunk[]): BundledFixture[] {
    return chunks.flatMap((chunk) =>
        Object.entries(chunk.modules)
            .filter(
                ([id, { renderedLength }]) =>
                    renderedLength > 0 && UNDER_A_FIXTURES_FOLDER.test(id),
            )
            .map(([fixture]) => ({ chunk: chunk.fileName, fixture })),
    );
}

/**
 * Whether a build compiles the browser preview in: the preview's gate reads the
 * `process.env.NODE_ENV` the build defines, or the process's own when it defines none.
 */
export function compilesThePreviewIn(
    define: Readonly<Record<string, unknown>> | undefined,
    nodeEnv: string | undefined,
): boolean {
    const defined = define?.["process.env.NODE_ENV"] ?? JSON.stringify(nodeEnv);
    return defined === JSON.stringify("development");
}

/**
 * Fails a build without the browser preview that renders code of a
 * `__fixtures__` module. The preview host is dead-code-eliminated, but a
 * fixture's module-level value that Rolldown cannot prove free of side effects
 * stays in the bundle.
 */
function noFixturesInProductionBundle(): Plugin {
    let previewCompiledIn = false;
    return {
        name: "no-fixtures-in-production-bundle",
        apply: "build",
        configResolved(config) {
            previewCompiledIn = compilesThePreviewIn(
                config.define,
                process.env.NODE_ENV ?? config.mode,
            );
        },
        generateBundle(_outputOptions, bundle) {
            if (previewCompiledIn) return;
            const chunks = Object.values(bundle).flatMap((output) =>
                output.type === "chunk" ? [output] : [],
            );
            const bundled = bundledFixtures(chunks);
            if (bundled.length === 0) return;
            const listed = bundled
                .map(({ chunk, fixture }) => `${chunk} renders ${fixture}`)
                .join("; ");
            this.error(
                `${listed}. Fixtures serve specs and the browser preview only: build a fixture's ` +
                    `values inside a function rather than at module level, so tree-shaking drops them.`,
            );
        },
    };
}

/** An asset of a build's output: its file and its content. */
export interface EmittedAsset {
    readonly fileName: string;
    readonly source: string | Uint8Array;
}

/** How many `:-webkit-any()` copies of an `:is()` rule a stylesheet carries. */
export interface PrefixedIsCopies {
    readonly file: string;
    readonly copies: number;
}

const PREFIXED_IS = ":-webkit-any(";

/** The stylesheets that carry `:-webkit-any()` copies, with their count. */
export function prefixedIsCopies(assets: readonly EmittedAsset[]): PrefixedIsCopies[] {
    return assets.flatMap(({ fileName, source }) => {
        if (!fileName.endsWith(".css")) return [];
        const text = typeof source === "string" ? source : new TextDecoder().decode(source);
        const copies = text.split(PREFIXED_IS).length - 1;
        return copies === 0 ? [] : [{ file: fileName, copies }];
    });
}

/**
 * Fails a build whose CSS carries `:-webkit-any()` copies of `:is()` rules,
 * which Lightning CSS emits for a CSS target below Chrome 88. Chromium tries a
 * `:-webkit-any()` rule on every element on each restyle, and a canvas holds
 * about 100k of them.
 */
export function noPrefixedIsInCss(): Plugin {
    return {
        name: "no-prefixed-is-in-css",
        apply: "build",
        generateBundle: {
            // Vite's CSS plugin emits the single stylesheet in its own generateBundle.
            order: "post",
            handler(_outputOptions, bundle) {
                const assets = Object.values(bundle).flatMap((output) =>
                    output.type === "asset" ? [output] : [],
                );
                const prefixed = prefixedIsCopies(assets);
                if (prefixed.length === 0) return;
                const listed = prefixed
                    .map(({ file, copies }) => `${file} carries ${copies} :-webkit-any() copies`)
                    .join("; ");
                this.error(
                    `${listed}. Each copy of an :is() rule is one more universal selector that Chromium ` +
                        `tries on every element of a ~100k-node canvas on each restyle. Keep build.cssTarget ` +
                        `at HOST_CSS_TARGET (vite.shared.ts), the oldest host's Chromium.`,
                );
            },
        },
    };
}

const STYLE_SUBSTRING = /\[\s*style\s*[*^$~|]=/;
const DARK_ROOT = /^\[data-(bpmn|dmn)-theme=(["']?)dark\2\](?=[\s>+~])/;
const GATED = `.${DARK_PAINT_GATE_CLASS}:where(`;

/**
 * A dark default-paint selector keyed on the class `applyPageThemeScope` keeps on a dark host
 * page's `<html>`. The class weighs what the theme attribute did, which moves into `:where()`,
 * so specificity and order stay. Any other selector comes back as it is.
 */
export function gateDarkPaintSelector(selector: string): string {
    if (!STYLE_SUBSTRING.test(selector) || selector.startsWith(GATED)) return selector;
    if (!DARK_ROOT.test(selector)) {
        throw new Error(
            `\`${selector}\` matches the style attribute by substring without a dark theme root ` +
                `leading it. Chromium tries such a rule on every canvas node at every restyle; ` +
                `lead it with [data-bpmn-theme="dark"] or [data-dmn-theme="dark"], so the host ` +
                `build can gate it on the dark page.`,
        );
    }
    return selector.replace(DARK_ROOT, `${GATED}[data-$1-theme="dark"])`);
}

/**
 * Keys the dark default paint of the host bundles on `<html>`'s dark class. Chromium files a
 * `[style*=…]` rule under the style attribute, which nearly every canvas node carries, and the
 * theme attribute cannot reject it in light: the ancestor filter hashes attribute names, not
 * values. A class it can. The published sheets keep the attribute alone, for embedders that
 * theme a root without our host code.
 */
export function gateDarkPaint() {
    return {
        postcssPlugin: "gate-dark-paint",
        Rule(rule: { selectors: string[] }) {
            const gated = rule.selectors.map(gateDarkPaintSelector);
            if (gated.some((selector, index) => selector !== rule.selectors[index])) {
                rule.selectors = gated;
            }
        },
    };
}

/** The guards every webview a host embeds spreads into its plugins; `entry` is the page's first load. */
export function webviewBuildGuards(options: { entry: string }): Plugin[] {
    return [webviewImportBudget(options), noFixturesInProductionBundle(), noPrefixedIsInCss()];
}
