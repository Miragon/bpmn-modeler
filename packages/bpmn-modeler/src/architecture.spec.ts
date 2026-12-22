import {
    buildImportGraph,
    exceptionsWithoutIssue,
    isEntry,
    isHostModule,
    kernelImportViolations,
    readModuleImports,
    readPathAliases,
    readSourceTree,
    readWorkspaces,
    requireMatches,
    resolveAliasImport,
    resolveRelativeImport,
    staleExceptions,
    stripComments,
    unexcusedViolations,
    workspaceOfSpecifier,
} from "@miragon/architecture-testing";
import type {
    ImportEdge,
    ImportGraph,
    KnownException,
    PathAlias,
    SourceFile,
    Violation,
    Workspace,
} from "@miragon/architecture-testing";
import Modeler from "bpmn-js/lib/Modeler";
import NavigatedViewer from "bpmn-js/lib/NavigatedViewer";
import DiagramCore from "diagram-js/lib/core";
import { readFileSync } from "node:fs";
import { dirname, join, normalize, posix, resolve } from "node:path";
import postcss from "postcss";
import { describe, expect, it } from "vitest";

import { accessorFileOf, factoryFileOf } from "../scripts/publishedEntries.mjs";
import {
    BOTTOM_LEFT_CORNER,
    BOTTOM_RIGHT_CORNER,
    DEBOUNCE_INPUT,
    DIAGRAM_TEMPLATE,
    SURFACE_MODE_SERVICE,
    SURFACE_ROOTS,
} from "./kernel/domain/kernelNames";

/**
 * Import-direction gate for `@miragon/bpmn-modeler`.
 *
 * The published package may reach only *downward* — relatives, the private
 * workspace libs it inlines at build time, and bare npm specifiers. It must
 * never name a host module (`vscode`, `electron`, a Node built-in but `path`),
 * the private webview↔host protocol (`@miragon/bpmn-modeler-shared`) or its
 * browser runtime (`@miragon/bpmn-modeler-editor-chrome`), the
 * extension engine (`@miragon/bpmn-modeler-core`), or anything under `apps/`. Conversely, no `libs/*` may depend on the package (that would invert
 * the layering `packages → libs`, not `libs → packages`).
 *
 * The shared role-folder rules come from the repo-level spec. The subpath
 * gates read a surface as its folders, its entry and its preset in
 * `composition/`.
 */
const PKG_SRC = __dirname;
const REPO_ROOT = normalize(join(__dirname, "../../.."));
const LIBS_ROOT = join(REPO_ROOT, "libs");
const PKG_DIR = "packages/bpmn-modeler/src";

const packageSources = readSourceTree(PKG_SRC);
const libSources = readSourceTree(LIBS_ROOT);

function importedModules({ path, text }: SourceFile): string[] {
    return readModuleImports(path, text).map(({ specifier }) => specifier);
}

// Value imports only — `import type` / `export type` are erased at build and so
// never pull runtime code into a bundle.
function valueImportedModules({ path, text }: SourceFile): string[] {
    return readModuleImports(path, text)
        .filter(({ typeOnly }) => !typeOnly)
        .map(({ specifier }) => specifier);
}

// Type-only imports count: a host type in a feature's signature still ties it to that host.
function namesHostOrPrivateModule(specifier: string): boolean {
    return (
        isHostModule(specifier) ||
        specifier === "@miragon/bpmn-modeler-shared" ||
        specifier.startsWith("@miragon/bpmn-modeler-shared/") ||
        specifier === "@miragon/bpmn-modeler-editor-chrome" ||
        specifier.startsWith("@miragon/bpmn-modeler-editor-chrome/") ||
        specifier === "@miragon/bpmn-modeler-core" ||
        specifier.startsWith("@miragon/bpmn-modeler-core/") ||
        /(^|\/)(apps|libs\/shared|libs\/editor-chrome)\//.test(specifier)
    );
}

/** A relative specifier as the repo path it names, so a sibling `libs/editor-chrome/` reads as one. */
function namedModule(path: string, specifier: string): string {
    return specifier.startsWith(".")
        ? posix.normalize(posix.join(posix.dirname(path), specifier))
        : specifier;
}

/** Each `file → specifier` that names a host or private module; paths are the repo's. */
function hostOrPrivateImports(files: readonly SourceFile[]): string[] {
    return files.flatMap((file) =>
        importedModules(file)
            .filter((specifier) => namesHostOrPrivateModule(namedModule(file.path, specifier)))
            .map((specifier) => `${file.path} → ${specifier}`),
    );
}

interface InlinedLibraryReach {
    readonly files: SourceFile[];
    /** `file → specifier` naming an inlined workspace that no alias resolves. */
    readonly unresolved: string[];
}

const ASSET_SPECIFIER = /\.(?![cm]?[jt]sx?$)[a-z0-9]+$/i;

/**
 * The `libs/` files the files under `root` reach through relative and workspace imports, type-only
 * ones included: the library code the package inlines. A workspace outside `inlined` stays
 * external in the build. Paths are the repo's.
 */
function inlinedLibraryReach(
    repoTree: readonly SourceFile[],
    root: string,
    aliases: readonly PathAlias[],
    inlined: readonly Workspace[],
): InlinedLibraryReach {
    const byPath = new Map(repoTree.map((file) => [file.path, file]));
    const known = new Set(byPath.keys());
    const pending = [...known].filter((path) => path.startsWith(`${root}/`));
    const reached = new Set(pending);
    const unresolved: string[] = [];
    for (let path = pending.pop(); path !== undefined; path = pending.pop()) {
        for (const specifier of importedModules(byPath.get(path)!)) {
            // A private module is the offence itself; what it imports is not inlined code.
            if (namesHostOrPrivateModule(namedModule(path, specifier))) continue;
            const target = specifier.startsWith(".")
                ? resolveRelativeImport(path, specifier, known)
                : resolveAliasImport(specifier, aliases, known);
            if (target === undefined) {
                if (
                    workspaceOfSpecifier(specifier, inlined) !== undefined &&
                    !ASSET_SPECIFIER.test(specifier)
                ) {
                    unresolved.push(`${path} → ${specifier}`);
                }
            } else if (!reached.has(target)) {
                reached.add(target);
                pending.push(target);
            }
        }
    }
    const files = [...reached]
        .filter((path) => path.startsWith("libs/"))
        .map((path) => byPath.get(path)!);
    return { files, unresolved };
}

function sourcesIn(folder: string): SourceFile[] {
    return requireMatches(
        `${folder}/ sources`,
        packageSources.filter(({ path }) => path.startsWith(`${folder}/`)),
    );
}

interface Subpath {
    readonly folders: readonly string[];
    /** The entry and the preset, which sit outside the folders. */
    readonly files: readonly string[];
}

const DESIGN_SUBPATH: Subpath = {
    folders: ["design"],
    files: ["design.ts", "composition/createDesigner.ts"],
};
const VIEWER_SUBPATH: Subpath = {
    folders: ["viewer", "diff"],
    files: ["viewer.ts", "composition/createViewer.ts"],
};
const MODE_SESSION_SUBPATH: Subpath = { folders: ["modeSession"], files: ["mode.ts"] };

function inSubpath({ folders, files }: Subpath, path: string): boolean {
    return files.includes(path) || folders.some((folder) => path.startsWith(`${folder}/`));
}

function sourcesOf(subpath: Subpath): SourceFile[] {
    subpath.folders.forEach(sourcesIn);
    const sources = packageSources.filter(({ path }) => inSubpath(subpath, path));
    for (const file of subpath.files) {
        requireMatches(
            file,
            sources.filter(({ path }) => path === file),
        );
    }
    return sources;
}

/** Every package file `roots` reach through imports, static and dynamic, that `follows` accepts. */
function reachedFrom(
    roots: readonly string[],
    follows: (edge: ImportEdge) => boolean = () => true,
): Set<string> {
    const { edges } = buildImportGraph(packageSources);
    const reached = new Set(roots);
    const pending = [...roots];
    for (let from = pending.pop(); from !== undefined; from = pending.pop()) {
        for (const edge of edges) {
            if (edge.from === from && edge.to !== undefined && follows(edge)) {
                if (!reached.has(edge.to)) {
                    reached.add(edge.to);
                    pending.push(edge.to);
                }
            }
        }
    }
    return reached;
}

const valueImport = ({ typeOnly }: ImportEdge): boolean => !typeOnly;

function resolvesInto(folder: string, { path }: SourceFile, specifier: string): boolean {
    return (
        specifier.startsWith(".") &&
        posix.normalize(posix.join(posix.dirname(path), specifier)).startsWith(`${folder}/`)
    );
}

function stylesheetsIn(root: string): SourceFile[] {
    return requireMatches(`stylesheets in ${root}`, readSourceTree(root, { extensions: [".css"] }));
}

function cssImportSpecifier(importParams: string): string {
    return /^(?:url\(\s*)?["']?([^"')\s]+)/.exec(importParams.trim())?.[1] ?? importParams;
}

/** `@miragon/bpmn-modeler` exactly, or a subpath of it — but not `-types`/`-core`/… */
const PACKAGE_SELF = /^@miragon\/bpmn-modeler(\/|$)/;

// The first rule to read a tree parses it: seconds for libs/ under coverage on CI.
const TREE_PARSE = { timeout: 30_000 };

describe("bpmn-modeler import direction", TREE_PARSE, () => {
    it("keeps shared navigation JavaScript CSS-free for viewer and designer consumers", () => {
        const navigation = join(LIBS_ROOT, "model-navigation", "src");
        const offenders = readSourceTree(navigation).flatMap((file) =>
            valueImportedModules(file)
                .filter((specifier) => /\.(css|less|scss|sass)(\?|$)/.test(specifier))
                .map((specifier) => `${file.path} → ${specifier}`),
        );
        expect(offenders).toEqual([]);
    });

    it.each(["engineModelerWithoutElementTemplates", "design", "viewer"])(
        "ships navigation controls through the %s stylesheet",
        (surface) => {
            const file = join(PKG_SRC, "styles", `${surface}.css`);
            const imports: string[] = [];
            postcss.parse(readFileSync(file, "utf8")).walkAtRules("import", (rule) => {
                imports.push(resolve(dirname(file), cssImportSpecifier(rule.params)));
            });
            expect(imports).toContain(join(LIBS_ROOT, "model-navigation", "src", "style.css"));
        },
    );

    it("package source never names a host module, the protocol, the engine, or apps/", () => {
        const offenders: string[] = [];
        for (const file of packageSources) {
            for (const spec of importedModules(file)) {
                if (namesHostOrPrivateModule(spec)) {
                    offenders.push(`${file.path} → ${spec}`);
                }
            }
        }
        expect(
            offenders,
            `@miragon/bpmn-modeler must not import a host module, the private ` +
                `protocol, the engine core, or app code:\n${offenders.join("\n")}`,
        ).toEqual([]);
    });

    it.each([
        { name: "a VS Code type", text: 'import type { Uri } from "vscode";' },
        { name: "an Electron subpath", text: 'import { ipcRenderer } from "electron/renderer";' },
        { name: "a Node built-in", text: 'import { readFileSync } from "node:fs";' },
        {
            name: "a protocol subpath",
            text: 'import type { Message } from "@miragon/bpmn-modeler-shared/messages";',
        },
        {
            name: "the protocol by a relative path",
            text: 'import { BpmnFileQuery } from "../../../libs/shared/src/lib/modeler";',
        },
        {
            name: "the editor chrome",
            text: 'import { mountPanelChrome } from "@miragon/bpmn-modeler-editor-chrome";',
        },
        {
            name: "the editor chrome by a relative path",
            text: 'import { mountPanelChrome } from "../../../libs/editor-chrome/src/panel/adapter/in/panelChrome";',
        },
        { name: "the engine core", text: 'import { Engine } from "@miragon/bpmn-modeler-core";' },
    ])("flag package source that imports $name", ({ text }) => {
        expect(
            importedModules({ path: "x.ts", text }).filter(namesHostOrPrivateModule),
        ).toHaveLength(1);
    });

    it.each([
        { name: "the portable path module", text: 'import { posix } from "path";' },
        { name: "an npm package", text: 'import Modeler from "bpmn-js/lib/Modeler";' },
        {
            name: "an inlined library",
            text: 'import { AppendMenuModule } from "@miragon/bpmn-modeler-append-menu";',
        },
        { name: "a relative file", text: 'import { lint } from "./lint";' },
    ])("pass package source that imports $name", ({ text }) => {
        expect(importedModules({ path: "x.ts", text }).filter(namesHostOrPrivateModule)).toEqual(
            [],
        );
    });

    it("library code the package inlines never names a host module, the protocol, the engine, or apps/", () => {
        const repoTree = [
            ...packageSources.map((file) => ({ ...file, path: `${PKG_DIR}/${file.path}` })),
            ...libSources.map((file) => ({ ...file, path: `libs/${file.path}` })),
        ];
        const aliases = readPathAliases(
            readFileSync(join(REPO_ROOT, "tsconfig.base.json"), "utf8"),
        );
        const inlinedNames = new Set(
            (
                JSON.parse(readFileSync(join(PKG_SRC, "../inlined-libraries.json"), "utf8")) as {
                    name: string;
                }[]
            ).map(({ name }) => name),
        );
        const inlinedWorkspaces = requireMatches(
            "inlined workspaces",
            readWorkspaces(REPO_ROOT).filter(({ name }) => inlinedNames.has(name)),
        );
        const { files, unresolved } = inlinedLibraryReach(
            repoTree,
            PKG_DIR,
            aliases,
            inlinedWorkspaces,
        );
        expect(
            unresolved,
            `these inlined workspace imports resolve through no tsconfig alias, so this rule ` +
                `would not read their code:\n${unresolved.join("\n")}`,
        ).toEqual([]);
        const offenders = hostOrPrivateImports(requireMatches("inlined library files", files));
        expect(
            offenders,
            `a library @miragon/bpmn-modeler inlines must not import a host module, the ` +
                `private protocol, the engine core, or app code:\n${offenders.join("\n")}`,
        ).toEqual([]);
    });

    it("follows the library files the package reaches, through each other, and only those", () => {
        const aliases: readonly PathAlias[] = [
            { pattern: "@miragon/lib-a", targets: ["libs/lib-a/src/index.ts"] },
            { pattern: "@miragon/lib-a/testing", targets: ["libs/lib-a/src/testing.ts"] },
            { pattern: "@miragon/lib-b/*", targets: ["libs/lib-b/src/*"] },
            { pattern: "@miragon/lib-c", targets: ["libs/lib-c/src/index.ts"] },
            { pattern: "@miragon/bpmn-modeler-shared", targets: ["libs/shared/src/index.ts"] },
        ];
        const repoTree: SourceFile[] = [
            { path: `${PKG_DIR}/grid/x.ts`, text: 'import { b } from "@miragon/lib-a";' },
            { path: "libs/lib-a/src/index.ts", text: 'export { b } from "./b";' },
            {
                path: "libs/lib-a/src/b.ts",
                text: 'import type { Message } from "@miragon/bpmn-modeler-shared";\nexport { c } from "@miragon/lib-b/c";',
            },
            { path: "libs/lib-a/src/testing.ts", text: 'import { readFileSync } from "node:fs";' },
            {
                path: "libs/lib-b/src/c.ts",
                // Interpolated, so the vitest-target check does not resolve it outside the package.
                text: `import type { Uri } from "vscode";\nimport { BpmnFileQuery } from "${"../../shared/src/lib/modeler"}";`,
            },
            { path: "libs/lib-c/src/index.ts", text: 'import { window } from "vscode";' },
            { path: "libs/shared/src/index.ts", text: 'import { Uri } from "vscode";' },
            { path: "libs/shared/src/lib/modeler.ts", text: 'import { Uri } from "vscode";' },
        ];

        const { files } = inlinedLibraryReach(repoTree, PKG_DIR, aliases, []);
        expect(hostOrPrivateImports(files).sort()).toEqual([
            "libs/lib-a/src/b.ts → @miragon/bpmn-modeler-shared",
            `libs/lib-b/src/c.ts → ${"../../shared/src/lib/modeler"}`,
            "libs/lib-b/src/c.ts → vscode",
        ]);
    });

    it("records an inlined workspace import no alias resolves, but not an asset or an external workspace", () => {
        const aliases: readonly PathAlias[] = [
            { pattern: "@miragon/lib-a", targets: ["libs/lib-a/src/index.ts"] },
        ];
        const inlined: readonly Workspace[] = [{ name: "@miragon/lib-a", dir: "libs/lib-a" }];
        const repoTree: SourceFile[] = [
            {
                path: `${PKG_DIR}/grid/x.ts`,
                text: [
                    'import { a } from "@miragon/lib-a";',
                    'import { deep } from "@miragon/lib-a/deep";',
                    'import "@miragon/lib-a/assets/a.css";',
                    'import { e } from "@miragon/lib-external";',
                ].join("\n"),
            },
            { path: "libs/lib-a/src/index.ts", text: "" },
        ];

        expect(inlinedLibraryReach(repoTree, PKG_DIR, aliases, inlined).unresolved).toEqual([
            `${PKG_DIR}/grid/x.ts → @miragon/lib-a/deep`,
        ]);
    });

    it("package TS source reads no VS Code `<body>` theme classes", () => {
        // Theme is host policy: the package resolves light/dark from
        // `prefers-color-scheme` or an injected mode, never by reading the host's
        // chrome. A `vscode-*` body class in TS source would mean the watcher
        // leaked back in. (CSS files legitimately style `body.vscode-dark`; this
        // gate is TS-only.)
        const VSCODE_CLASS = /vscode-(dark|light|high-contrast)/;
        const offenders = packageSources
            .filter(({ text }) => VSCODE_CLASS.test(text))
            .map(({ path }) => path);
        expect(
            offenders,
            `package TS source must not read VS Code body theme classes:\n${offenders.join("\n")}`,
        ).toEqual([]);
    });

    it("every top-level dark-theme selector is scoped under data-bpmn-theme", () => {
        // The dark sheet is authored scoped so per-instance theming never leaks
        // across instances (and the legacy split is derived by stripping the
        // scope). A top-level rule that forgot the attribute would paint every
        // instance dark. Nested rules are exempt — their parent carries the scope.
        const offenders: string[] = [];
        for (const { path, text } of stylesheetsIn(join(PKG_SRC, "styles", "dark-theme"))) {
            postcss.parse(text).walkRules((rule) => {
                if (rule.parent?.type !== "root") return; // nested rule: parent scopes it
                if (!rule.selector.includes("data-bpmn-theme")) {
                    offenders.push(`${path}: ${rule.selector}`);
                }
            });
        }
        expect(
            offenders,
            `every top-level dark-theme rule must be scoped under ` +
                `[data-bpmn-theme="dark"]:\n${offenders.join("\n")}`,
        ).toEqual([]);
    });

    it("plugin CSS comes from its own package, never another package's prebuilt copy", () => {
        // bpmn-js ships diagram-js CSS frozen at its own build, which drifts from the
        // version we pin.
        const isPrebuiltCopy = (spec: string): boolean =>
            spec === "bpmn-js/dist/assets/diagram-js.css";
        const offenders: string[] = [];
        const collectOffender = (path: string, spec: string): void => {
            if (isPrebuiltCopy(spec)) offenders.push(`${path} → ${spec}`);
        };
        for (const { path, text } of stylesheetsIn(PKG_SRC)) {
            postcss.parse(text).walkAtRules("import", (rule) => {
                collectOffender(path, cssImportSpecifier(rule.params));
            });
        }
        for (const file of packageSources) {
            for (const spec of importedModules(file)) {
                collectOffender(file.path, spec);
            }
        }
        expect(offenders, offenders.join("\n")).toEqual([]);
    });

    it("only src/bpmnlint/ and the /lint entry value-import the lint stack (#1407)", () => {
        // The lint stack is injection-only: a host imports `@miragon/bpmn-modeler/lint`
        // (which resolves to `src/lint.ts`) and hands the module in. No
        // other package source may pull it into the runtime graph — a reachable
        // value import (static or dynamic) is exactly what a single-file bundler
        // inlines even under `linting: false`. `import type` stays fine.
        const LINT_STACK = (spec: string): boolean =>
            spec === "bpmnlint" ||
            spec === "bpmn-js-bpmnlint" ||
            spec === "@miragon/bpmnlint-plugin-rules" ||
            /^\.{1,2}\/(\.\.\/)*lint$/.test(spec); // the `/lint` entry
        const LINT_SUBPATH: Subpath = { folders: ["bpmnlint"], files: ["lint.ts"] };
        sourcesOf(LINT_SUBPATH);
        const offenders: string[] = [];
        for (const file of packageSources.filter(({ path }) => !inSubpath(LINT_SUBPATH, path))) {
            for (const spec of valueImportedModules(file)) {
                if (LINT_STACK(spec)) {
                    offenders.push(`${file.path} → ${spec}`);
                }
            }
        }
        expect(
            offenders,
            `the lint stack is injection-only — only src/bpmnlint/ and src/lint.ts may value-import ` +
                `it (use \`import type\` elsewhere):\n${offenders.join("\n")}`,
        ).toEqual([]);
    });

    it("the design subpath reaches only the engine-neutral set by value imports (#1196)", () => {
        // The `/design` subpath must stay free of the Camunda engine stack at the
        // module-graph level. Unlike `/viewer` it legitimately ships the
        // engine-neutral properties panel and append/create menu, so those (plus
        // preact via the panel) are allowed — but a value import of the Camunda
        // moddles or behaviors, element templates, transaction boundaries, or the lint
        // stack here is exactly what a single-file bundler
        // would inline into a design-only consumer. `import type` stays fine. The
        // designer's features sit behind relative imports, so the rule reads every
        // file the subpath reaches. The runtime graph is gated separately by
        // `check-design-pure-entry.mjs`.
        const NEUTRAL_PACKAGES = [
            "bpmn-js",
            "diagram-js",
            "@miragon/bpmn-modeler-properties-panel",
            "bpmn-js-create-append-anything",
            "diagram-js-minimap",
            // Engine-neutral canvas chrome shared by every surface:
            // plain bpmn-js simulation, no Camunda stack behind it.
            "bpmn-js-token-simulation",
            // Engine-neutral browser clipboard, as the C7/C8 stacks load it.
            // Plain bpmn-js extension, no Camunda stack; the bridge module
            // overrides its `nativeCopyPaste` service in sandboxed hosts.
            "bpmn-js-native-copy-paste",
            "@miragon/bpmn-modeler-types",
            // DOM helpers the kernel and the clipboard use; no bpmn-js extension behind them.
            "@miragon/bpmn-modeler-browser",
            "@miragon/bpmn-modeler-i18n",
            "@miragon/bpmn-modeler-i18n-extras",
            "@miragon/bpmn-modeler-append-menu",
            "@miragon/bpmn-modeler-flow-navigation",
            "@miragon/bpmn-modeler-clipboard",
            // Engine-neutral navigation capability (#1444). The lib's only bare runtime
            // import is bpmn-js/lib/util/ModelUtil, so it drags in no Camunda stack.
            "@miragon/bpmn-model-navigation",
            // Engine-neutral definition search; its runtime imports are bpmn-js utils
            // and the panel's own preact.
            "@miragon/bpmn-modeler-definition-search",
            // Engine-neutral formatting/cleanup (#1477). Layout is pure geometry — the
            // lib's runtime imports are bpmn-auto-layout and bpmn-moddle, neither of
            // which carries a Camunda stack.
            "@miragon/bpmn-modeler-layout",
            // Engine-neutral IDs from names; its runtime imports are preact, the panel's
            // own preact and @miragon/bpmn-modeler-types.
            "@miragon/bpmn-modeler-element-ids",
            // Reads `zeebe:modelerTemplateIcon` from the XML; loads no zeebe moddle or templates.
            "@bpmn-io/element-template-icon-renderer",
            // The canvas patch walks a parsed text with it; the pure entry loads no moddle.
            "@miragon/bpmn-modeler-diff/domain",
        ];
        const isAllowed = (spec: string): boolean =>
            spec.startsWith(".") ||
            NEUTRAL_PACKAGES.some((name) => spec === name || spec.startsWith(`${name}/`));
        const reached = reachedFrom(
            sourcesOf(DESIGN_SUBPATH).map(({ path }) => path),
            valueImport,
        );
        const offenders: string[] = [];
        for (const file of packageSources.filter(({ path }) => reached.has(path))) {
            for (const spec of valueImportedModules(file)) {
                if (!isAllowed(spec)) {
                    offenders.push(`${file.path} → ${spec}`);
                }
            }
        }
        expect(
            offenders,
            `the design subpath must stay engine-neutral — value-import only ` +
                `bpmn-js/*, diagram-js/*, the neutral panel/menu packages, or the ` +
                `neutral @miragon libs (use \`import type\` for anything else):\n` +
                `${offenders.join("\n")}`,
        ).toEqual([]);
    });

    it("the /viewer subpath imports no CSS and never the neutral panel's barrel (#1443)", () => {
        // The lib barrel (`libs/properties-panel/src/index.ts`) side-effect
        // imports its CSS, and the viewer entry must import no CSS —
        // `cssCodeSplit: false` on the lib build would fold any reachable sheet
        // into the shared `dist/bpmn-modeler.css`. The panel sheets ship via
        // `dist/viewer.css` instead; deep (file-level) imports stay fine.
        // The walk follows value imports, as the viewer lists its features from the presets.
        const BARREL = "@miragon/bpmn-modeler-properties-panel";
        const reached = reachedFrom(
            sourcesOf(VIEWER_SUBPATH).map(({ path }) => path),
            valueImport,
        );
        const offenders: string[] = [];
        for (const file of packageSources.filter(({ path }) => reached.has(path))) {
            for (const spec of valueImportedModules(file)) {
                if (spec === BARREL || spec.endsWith(".css")) {
                    offenders.push(`${file.path} → ${spec}`);
                }
            }
        }
        expect(
            offenders,
            `the /viewer subpath must stay CSS-free: no stylesheet import, and ` +
                `@miragon/bpmn-modeler-properties-panel/* deep imports instead of ` +
                `the barrel, which imports CSS:\n${offenders.join("\n")}`,
        ).toEqual([]);
    });

    it("the element templates deep-import the append menu, never its barrel", () => {
        // The barrel value-imports the append menu's DI module and stylesheet, so the template
        // feature would carry the whole menu into a client that lists only the templates.
        const BARREL = "@miragon/bpmn-modeler-append-menu";
        const offenders = sourcesIn("elementTemplates").flatMap((file) =>
            valueImportedModules(file)
                .filter((spec) => spec === BARREL)
                .map((spec) => `${file.path} → ${spec}`),
        );
        expect(
            offenders,
            `the element templates must deep-import ${BARREL}/* (the barrel pulls the menu and its CSS)`,
        ).toEqual([]);
    });

    it("the append menu deep-imports the template chooser, never its barrel (#1505)", () => {
        // The chooser barrel value-imports the DI module — and with it
        // minisearch and the chooser CSS. The append menu is reachable from the
        // engine-neutral /design entry, so its value imports must target
        // chooser subpaths; only tree-shaking luck kept minisearch out of the
        // design graph before `check-design-pure-entry.mjs` caught it.
        const appendMenuSources = requireMatches(
            "libs/append-menu/src sources",
            readSourceTree(join(LIBS_ROOT, "append-menu", "src")),
        );
        const BARREL = "@miragon/bpmn-modeler-element-template-chooser";
        const offenders: string[] = [];
        for (const file of appendMenuSources) {
            for (const spec of valueImportedModules(file)) {
                if (spec === BARREL) {
                    offenders.push(`${file.path} → ${spec}`);
                }
            }
        }
        expect(
            offenders,
            `the append menu must deep-import ` +
                `@miragon/bpmn-modeler-element-template-chooser/* (the barrel ` +
                `pulls the DI module, minisearch, and CSS into the design ` +
                `graph):\n${offenders.join("\n")}`,
        ).toEqual([]);
    });

    it("the /design and /viewer subpaths never reach the runtime-mode code (#1442)", () => {
        // Design/implement mode is a runtime toggle on the engine-tagged
        // `createModeler` instance only. The `/design` and `/viewer` subpaths are
        // separate, mode-less surfaces (their own factories), so keeping the modeler
        // preset out of their closure by intent stops the mode wiring from leaking
        // into the engine-neutral bundles. The kernel's own mode service is in the
        // designer's closure, because one kernel builds every surface; it stays idle
        // without a `mode`. `check-design-pure-entry.mjs` backs the design side at
        // the built-graph level; this is the source-level intent.
        const MODELER_PRESET = [
            "composition/createModeler.ts",
            "composition/presets/bpmnModeler.ts",
            "composition/presets/createModelerFrom.ts",
            "composition/presets/editingSegments.ts",
            "composition/presets/modelerFeatures.ts",
        ];
        const MODE_LESS_SURFACES = [DESIGN_SUBPATH, VIEWER_SUBPATH, MODE_SESSION_SUBPATH];
        for (const file of MODELER_PRESET) {
            requireMatches(
                file,
                packageSources.filter(({ path }) => path === file),
            );
        }
        const reached = reachedFrom(MODE_LESS_SURFACES.flatMap(sourcesOf).map(({ path }) => path));
        expect(
            MODELER_PRESET.filter((file) => reached.has(file)),
            `the /design, /viewer and /mode subpaths must not reach the modeler preset ` +
                `(runtime mode is a createModeler-only concern)`,
        ).toEqual([]);
    });

    it("the root, /design and /mode entries reach no lint code but the accessor and the feature factory", () => {
        // The bundle content checks skip the package's own path comments, so this walk is what
        // keeps the lint module, its UI and its adapters behind the injected /lint entry. The
        // factory only calls the injected module, so it carries no lint stack either.
        const ENTRIES = ["index.ts", "design.ts", "mode.ts"];
        const ALLOWED = ["bpmnlint/service/lintAccessor.ts", "bpmnlint/adapter/in/lintFeature.ts"];
        for (const entry of [...ENTRIES, ...ALLOWED]) {
            requireMatches(
                entry,
                packageSources.filter(({ path }) => path === entry),
            );
        }
        // The two files themselves and lint's pure vocabulary; a value import of lint UI or a
        // service into either file reaches another bpmnlint/ file and fails.
        const offenders = [...reachedFrom(ENTRIES, valueImport)].filter(
            (path) =>
                path.startsWith("bpmnlint/") &&
                !ALLOWED.includes(path) &&
                !/^bpmnlint\/(domain|port)\//.test(path),
        );
        expect(
            offenders,
            `only lintOf, lint and what they import may reach the root, /design or /mode bundles`,
        ).toEqual([]);
    });

    it("the in-repo editing entry never reaches copy as image, the template icons or the element templates' modules", () => {
        // Orca composes its Implement list from this entry and leaves these features out of its
        // bundle; a dynamic import still emits its chunk, so the walk follows those too. The
        // facade's accessor (`elementTemplates/service/`) stays reachable: it holds no library.
        const ENTRY = "unpublished.ts";
        const DROPPED = ["copyAsImage/", "elementTemplates/adapter/", "templateIcons/"];
        requireMatches(
            ENTRY,
            packageSources.filter(({ path }) => path === ENTRY),
        );
        const reached = reachedFrom([ENTRY], valueImport);
        expect(
            [...reached].filter((path) => DROPPED.some((folder) => path.startsWith(folder))),
            `${ENTRY} must not reach ${DROPPED.join(" or ")}: Orca's bundle leaves them out`,
        ).toEqual([]);
    });

    it("the in-repo editing-lock entry never reaches a composition", () => {
        // The BPMN page imports it statically; a preset it reaches would land in the page's first chunk.
        const ENTRY = "unpublishedEditing.ts";
        requireMatches(
            ENTRY,
            packageSources.filter(({ path }) => path === ENTRY),
        );
        expect(
            [...reachedFrom([ENTRY], valueImport)].filter((path) =>
                path.startsWith("composition/"),
            ),
            `${ENTRY} must not reach composition/: the page's first chunk would carry the presets`,
        ).toEqual([]);
    });

    it("the mode-session subpath value-imports only the injectable set (#1447)", () => {
        // `@miragon/bpmn-modeler/mode` orchestrates the surfaces the consumer
        // injects, so its own graph must stay free of bpmn-js / Camunda code: a
        // value import here is exactly what a single-file bundler would inline
        // into a mode-only consumer. Only relatives *within* the modeSession dir
        // (never up into the surface handles), the pure mode model
        // (`-types`), and i18n are value-importable; the handle types from
        // the modeler, viewer and design ports must stay `import type`. The
        // built graph is gated separately by `check-mode-pure-entry.mjs`.
        const isAllowed = (file: SourceFile, spec: string): boolean =>
            resolvesInto("modeSession", file, spec) ||
            spec === "@miragon/bpmn-modeler-types" ||
            spec === "@miragon/bpmn-modeler-types/domain" ||
            spec === "@miragon/bpmn-modeler-i18n" ||
            spec === "@miragon/bpmn-modeler-i18n-extras";
        const offenders: string[] = [];
        for (const file of sourcesOf(MODE_SESSION_SUBPATH)) {
            for (const spec of valueImportedModules(file)) {
                if (!isAllowed(file, spec)) {
                    offenders.push(`${file.path} → ${spec}`);
                }
            }
        }
        expect(
            offenders,
            `the mode subpath must value-import only modeSession/, the ` +
                `mode model (@miragon/bpmn-modeler-types), or i18n — use \`import type\` ` +
                `for the surface handles (the modeler, viewer and design ports):\n` +
                `${offenders.join("\n")}`,
        ).toEqual([]);
    });

    it("private upstream state is reached only through the typed adapters (#1501)", () => {
        // Every access to an upstream package's private `_`-prefixed state must go
        // through a typed adapter that asserts the runtime shape (WP1), so a
        // dependency bump fails loudly against a pinned shape test rather than
        // silently no-op'ing. Only those adapter modules may name the private
        // members, and they sit in an `upstreamInternals/` folder. The vendored
        // properties-panel fork is out of scope — it uses `this._x` on its own
        // ported classes pervasively — except our own `modeFilter/` and `editingLock/` code.
        const ADAPTER_FOLDER = "upstreamInternals";
        const isAdapter = ({ path }: SourceFile): boolean =>
            path.split("/").includes(ADAPTER_FOLDER);
        const repoSources = [
            ...packageSources.map((file) => ({
                ...file,
                path: `packages/bpmn-modeler/src/${file.path}`,
            })),
            ...libSources.map((file) => ({ ...file, path: `libs/${file.path}` })),
        ];
        requireMatches("private-state adapters", repoSources.filter(isAdapter));
        const inScope = (file: SourceFile): boolean => {
            const { path } = file;
            if (isAdapter(file)) return false;
            if (
                path.includes("properties-panel/src/") &&
                !path.includes("properties-panel/src/modeFilter/") &&
                !path.includes("properties-panel/src/editingLock/")
            ) {
                return false;
            }
            return true;
        };
        // Dotted/optional-chained underscore access on anything but `this`.
        const DOTTED_PRIVATE = /(?<!\bthis)(?:\?\.|\.)\s*_[A-Za-z]/;
        // Bracket/quoted access to the specific known-private names (regression guard).
        const QUOTED_PRIVATE =
            /["'](_textbox|_getContext|_added|_removed|_changed|_layoutChanged)["']/;
        const offenders: string[] = [];
        for (const file of repoSources.filter(inScope)) {
            const code = stripComments(file.path, file.text);
            if (DOTTED_PRIVATE.test(code) || QUOTED_PRIVATE.test(code)) {
                offenders.push(file.path);
            }
        }
        expect(
            offenders,
            `private upstream state must be reached only through the typed ` +
                `adapters in an ${ADAPTER_FOLDER}/ folder:\n${offenders.join("\n")}`,
        ).toEqual([]);
    });

    it("no libs/* source imports @miragon/bpmn-modeler", () => {
        const offenders: string[] = [];
        for (const file of libSources) {
            for (const spec of importedModules(file)) {
                if (PACKAGE_SELF.test(spec)) {
                    offenders.push(`${file.path} → ${spec}`);
                }
            }
        }
        expect(
            offenders,
            `libs/* must not depend on the package (layering is packages → libs, ` +
                `never the reverse):\n${offenders.join("\n")}`,
        ).toEqual([]);
    });
});

/*
 * A patch writes a peer's change into the live diagram without `diagram.clear`
 * or `import.done`, and fires `diagram.patched` instead. A listener that keeps
 * something derived from the diagram on an import renews it on a patch too, or
 * says here why the patch cannot change it.
 */
const IMPORT_ONLY_LISTENERS: Readonly<Record<string, string>> = {
    "packages/bpmn-modeler/src/bpmnlint/adapter/in/LintIssuePopover.ts":
        "unpins an issue of an element that is gone; a patch's elements.changed relints, which unpins it too",
    "packages/bpmn-modeler/src/bpmnlint/adapter/in/LintUpdateService.ts":
        "cancels a run on the cleared diagram; a patch keeps it, and its elements.changed relints",
    "packages/bpmn-modeler/src/drilldownFit/adapter/in/drilldownFitModule.ts":
        "forgets the planes it fitted; a plane a patch adds has a new id, one it draws anew keeps its view",
    "packages/bpmn-modeler/src/kernel/service/diOrder.ts":
        "the patch hands it the incoming DI order itself (rememberFileOrder)",
    "packages/bpmn-modeler/src/kernel/service/importCarry.ts":
        "carries what the import's rebuild drops; a patch rebuilds nothing the user holds",
    "packages/bpmn-modeler/src/kernel/service/viewState.ts":
        "keeps the viewport across the import's clear; a patch keeps the viewport",
    "packages/bpmn-modeler/src/transactionBoundaries/adapter/in/TransactionBoundaryVisibility.ts":
        "re-shows the marks the import's clear removed; they follow elements.changed, which a patch fires",
    "libs/modeler-browser/src/island/adapter/in/viewCorner.ts":
        "also follows elements.changed, which a patch fires",
    "libs/properties-panel/src/editingLock/panelViewMemory.ts":
        "carries the panel's view across the import's rebuild; a patch keeps the panel",
    "libs/properties-panel/src/render/PropertiesPanel.tsx":
        "shows the imported root; a patch selects what replaces a selected element, and the panel follows the selection and elements.changed",
    "libs/properties-panel/src/viewState/panelListItemsCarry.ts":
        "carries open list items across the import's rebuild; a patch keeps the panel",
};

const IMPORT_EVENT = /["'](?:import\.done|diagram\.clear)["']/;

function importListenersWithoutPatch(): string[] {
    return [
        ...packageSources.map((file) => ({ ...file, path: `${PKG_DIR}/${file.path}` })),
        ...libSources.map((file) => ({ ...file, path: `libs/${file.path}` })),
    ]
        .filter(({ path }) => !/\/(?:__fixtures__|testing)\//.test(path))
        .filter(({ path, text }) => {
            const code = stripComments(path, text);
            return IMPORT_EVENT.test(code) && !/\bDIAGRAM_PATCHED\b/.test(code);
        })
        .map(({ path }) => path);
}

describe("bpmn-modeler patch reach", TREE_PARSE, () => {
    it("every listener on an import renews what it keeps on a patch, or says why a patch cannot change it", () => {
        const offenders = importListenersWithoutPatch().filter(
            (path) => !(path in IMPORT_ONLY_LISTENERS),
        );
        expect(
            offenders,
            `listen to DIAGRAM_PATCHED as well, or list the file in IMPORT_ONLY_LISTENERS with the reason:\n${offenders.join("\n")}`,
        ).toEqual([]);
    });

    it("lists no file that no longer listens to an import, or listens to a patch", () => {
        const listening = new Set(importListenersWithoutPatch());
        expect(Object.keys(IMPORT_ONLY_LISTENERS).filter((path) => !listening.has(path))).toEqual(
            [],
        );
    });
});

describe("bpmn-modeler warning sink", TREE_PARSE, () => {
    it("only the surface reporter writes console.warn, so every facade warning reaches onWarning", () => {
        const REPORTER = "kernel/service/reporting.ts";
        requireMatches(
            REPORTER,
            packageSources.filter(({ path }) => path === REPORTER),
        );
        const offenders = packageSources
            .filter(({ path }) => path !== REPORTER)
            .filter(({ path, text }) => /\bconsole\.warn\s*\(/.test(stripComments(path, text)))
            .map(({ path }) => path);
        expect(
            offenders,
            `warn through the surface reporter (createReporter), not console.warn:\n` +
                offenders.join("\n"),
        ).toEqual([]);
    });
});

function describeViolation({ from, to }: Violation): string {
    return `${from} -> ${to}`;
}

const KERNEL = "kernel/";

/**
 * The workspace libraries the kernel may import besides npm: the shared types,
 * the browser helpers its focus, fit, theme and viewport code run on, and the
 * pure entry of the diff library, whose moddle walk the canvas patch compares
 * with; its root entry would load a moddle into the kernel. Any other
 * workspace (a feature library, the core, this package) is outside.
 */
const KERNEL_LIBRARIES: readonly string[] = [
    "@miragon/bpmn-modeler-types",
    "@miragon/bpmn-modeler-browser",
];
const KERNEL_LIBRARY_ENTRIES: readonly string[] = ["@miragon/bpmn-modeler-diff/domain"];

/** Keyed by file and specifier; each names the step that removes it. */
const KERNEL_IMPORT_EXCEPTIONS: readonly KnownException[] = [];

function packageKernelImportViolations(workspaces: readonly Workspace[]) {
    return (graph: ImportGraph): Violation[] =>
        kernelImportViolations(graph, workspaces, KERNEL_LIBRARIES)
            .filter(({ specifier }) => !KERNEL_LIBRARY_ENTRIES.includes(specifier))
            .map(({ from, specifier, to }) => ({ from, to: to ?? specifier }));
}

describe("bpmn-modeler kernel imports", TREE_PARSE, () => {
    const SYNTHETIC_WORKSPACES: readonly Workspace[] = [
        { name: "@miragon/bpmn-modeler", dir: "packages/bpmn-modeler" },
        { name: "@miragon/bpmn-modeler-types", dir: "libs/modeler-types" },
        { name: "@miragon/bpmn-modeler-browser", dir: "libs/modeler-browser" },
        { name: "@miragon/bpmn-modeler-layout", dir: "libs/bpmn-layout" },
        { name: "@miragon/bpmn-modeler-diff", dir: "libs/bpmn-diff" },
        { name: "@miragon/bpmn-modeler-merge", dir: "libs/bpmn-merge" },
    ];
    // One level deep, so the vitest-target check reads these specifiers as inside the package.
    const syntheticViolations = (text: string): string[] =>
        packageKernelImportViolations(SYNTHETIC_WORKSPACES)(
            buildImportGraph([
                { path: "kernel/x.ts", text },
                { path: "kernel/y.ts", text: "" },
                { path: "modeler/publicApi.ts", text: "" },
                { path: "composition/z.ts", text: "" },
            ]),
        ).map(describeViolation);

    it.each([
        { name: "a kernel file", text: 'import type { Y } from "./y";' },
        {
            name: "the shared types, by a subpath",
            text: 'import type { Engine } from "@miragon/bpmn-modeler-types/domain";',
        },
        {
            name: "the browser helpers",
            text: 'import { ThemeController } from "@miragon/bpmn-modeler-browser";',
        },
        {
            name: "the diff library's pure entry",
            text: 'import { walkContainment } from "@miragon/bpmn-modeler-diff/domain";',
        },
        { name: "an npm package", text: 'import type Canvas from "diagram-js/lib/core/Canvas";' },
    ])("pass a kernel file that imports $name", ({ text }) => {
        expect(syntheticViolations(text)).toEqual([]);
    });

    it.each([
        {
            name: "a port outside the kernel, even type-only",
            text: 'import type { X } from "../modeler/publicApi";',
            violation: "kernel/x.ts -> modeler/publicApi.ts",
        },
        {
            name: "composition",
            text: 'import { z } from "../composition/z";',
            violation: "kernel/x.ts -> composition/z.ts",
        },
        {
            name: "a feature library",
            text: 'import { LAYOUT_FORMATTED_EVENT } from "@miragon/bpmn-modeler-layout";',
            violation: "kernel/x.ts -> @miragon/bpmn-modeler-layout",
        },
        {
            name: "a hexagonal library",
            text: 'import type { Merge } from "@miragon/bpmn-modeler-merge/domain";',
            violation: "kernel/x.ts -> @miragon/bpmn-modeler-merge/domain",
        },
        {
            name: "the diff library's root entry, which loads its moddle",
            text: 'import { walkContainment } from "@miragon/bpmn-modeler-diff";',
            violation: "kernel/x.ts -> @miragon/bpmn-modeler-diff",
        },
        {
            name: "this package by name",
            text: 'import { createModeler } from "@miragon/bpmn-modeler";',
            violation: "kernel/x.ts -> @miragon/bpmn-modeler",
        },
    ])("flag a kernel file that imports $name", ({ text, violation }) => {
        expect(syntheticViolations(text)).toEqual([violation]);
    });

    const violations = packageKernelImportViolations(readWorkspaces(REPO_ROOT))(
        buildImportGraph(packageSources),
    );

    it("kernel/ imports nothing outside kernel/ but the shared types, the browser helpers, the diff library and npm", () => {
        expect(
            unexcusedViolations(violations, KERNEL_IMPORT_EXCEPTIONS).map(describeViolation),
        ).toEqual([]);
    });

    it("lists no exception the code no longer needs", () => {
        expect(staleExceptions(violations, KERNEL_IMPORT_EXCEPTIONS)).toEqual([]);
    });

    it("names the issue that removes each exception", () => {
        expect(exceptionsWithoutIssue(KERNEL_IMPORT_EXCEPTIONS)).toEqual([]);
    });
});

/** The folders beside the features: the kernel they meet on, the wiring and the test kit. */
const NON_FEATURE_FOLDERS: ReadonlySet<string> = new Set(["kernel", "composition", "testing"]);

/** A surface's handle, option and factory types; a folder holding one is a surface. */
const SURFACE_API = "port/publicApi.ts";

/** The role folders a surface may name another folder's types from. */
const SURFACE_READABLE_ROLES: ReadonlySet<string> = new Set(["port", "domain"]);

function topFolder(path: string): string | undefined {
    const [first, ...rest] = path.split("/");
    return rest.length > 0 ? first : undefined;
}

function surfacesIn(sources: readonly SourceFile[]): string[] {
    return sources
        .filter(({ path }) => path.endsWith(`/${SURFACE_API}`))
        .map(({ path }) => path.slice(0, -SURFACE_API.length - 1))
        .filter((folder) => !folder.includes("/"))
        .sort();
}

/** Keyed by file and target; each names the step that removes it. */
const FEATURE_IMPORT_EXCEPTIONS: readonly KnownException[] = [];

function featureImportViolations(surfaces: readonly string[]) {
    return ({ edges }: ImportGraph): Violation[] =>
        edges.flatMap(({ from, specifier, to, typeOnly }): Violation[] => {
            const source = topFolder(from);
            if (source === undefined || isEntry(from) || NON_FEATURE_FOLDERS.has(source)) {
                return [];
            }
            // The package's own name resolves to an entry, which reaches every folder.
            if (to === undefined) {
                return PACKAGE_SELF.test(specifier) ? [{ from, to: specifier }] : [];
            }
            // composition/ and the entries import every feature, so only kernel/ is safe to reach.
            // The shared hexagonal rules block those targets too; this copy fails closer to the import.
            if (topFolder(to) === source || to.startsWith(KERNEL)) {
                return [];
            }
            const surfaceReadsTypes =
                surfaces.includes(source) &&
                typeOnly &&
                SURFACE_READABLE_ROLES.has(to.split("/")[1] ?? "");
            return surfaceReadsTypes ? [] : [{ from, to }];
        });
}

describe("bpmn-modeler feature imports", TREE_PARSE, () => {
    // The importing file sits one level deep, so the vitest-target check reads these specifiers as inside the package.
    const syntheticViolations = (text: string, from = "grid/x.ts"): string[] =>
        featureImportViolations(["modeler"])(
            buildImportGraph([
                { path: from, text },
                { path: "grid/domain/y.ts", text: "" },
                { path: "kernel/domain/k.ts", text: "" },
                { path: "layout/port/p.ts", text: "" },
                { path: "layout/domain/d.ts", text: "" },
                { path: "layout/service/s.ts", text: "" },
                { path: "modeler/port/publicApi.ts", text: "" },
                { path: "composition/z.ts", text: "" },
                { path: "features/layout.ts", text: "" },
                { path: "lint.ts", text: "" },
                { path: "testing/t.ts", text: "" },
            ]),
        ).map(describeViolation);

    it.each([
        {
            name: "a feature file that imports its own folder",
            text: 'import { y } from "./domain/y";',
        },
        {
            name: "a feature file that imports the kernel",
            text: 'import { k } from "../kernel/domain/k";',
        },
        {
            name: "a surface that names a feature's port type",
            from: "modeler/x.ts",
            text: 'import type { P } from "../layout/port/p";',
        },
        {
            name: "a surface that names a feature's domain type",
            from: "modeler/x.ts",
            text: 'export type { D } from "../layout/domain/d";',
        },
        {
            name: "a composition file that imports a feature",
            from: "composition/w.ts",
            text: 'import { s } from "../layout/service/s";',
        },
        {
            name: "an entry in features/ that imports a feature and composition/",
            from: "features/grid.ts",
            text: 'export { s } from "../layout/service/s";\nexport { z } from "../composition/z";',
        },
    ])("pass $name", ({ text, from }) => {
        expect(syntheticViolations(text, from)).toEqual([]);
    });

    it.each([
        {
            name: "a feature that names another feature's port type",
            text: 'import type { P } from "../layout/port/p";',
            violation: "grid/x.ts -> layout/port/p.ts",
        },
        {
            name: "a feature that names a surface's type",
            text: 'import type { M } from "../modeler/port/publicApi";',
            violation: "grid/x.ts -> modeler/port/publicApi.ts",
        },
        {
            name: "a surface that value-imports a feature",
            from: "modeler/x.ts",
            text: 'import { P } from "../layout/port/p";',
            violation: "modeler/x.ts -> layout/port/p.ts",
        },
        {
            name: "a surface that names a type from a feature's service",
            from: "modeler/x.ts",
            text: 'import type { S } from "../layout/service/s";',
            violation: "modeler/x.ts -> layout/service/s.ts",
        },
        {
            name: "a feature that imports composition/, which imports every feature",
            text: 'import { z } from "../composition/z";',
            violation: "grid/x.ts -> composition/z.ts",
        },
        {
            name: "a feature that imports an entry in features/",
            text: 'import { layout } from "../features/layout";',
            violation: "grid/x.ts -> features/layout.ts",
        },
        {
            name: "a file below the entries in features/ that imports another feature",
            from: "features/x/service/y.ts",
            // Interpolated, so the vitest-target check does not resolve it outside the package.
            text: `import { s } from "${"../../../layout/service/s"}";`,
            violation: "features/x/service/y.ts -> layout/service/s.ts",
        },
        {
            name: "a feature that imports an entry directly in src/",
            text: 'import { lint } from "../lint";',
            violation: "grid/x.ts -> lint.ts",
        },
        {
            name: "a feature that imports the test kit",
            text: 'import { t } from "../testing/t";',
            violation: "grid/x.ts -> testing/t.ts",
        },
        {
            name: "a feature that imports this package by name",
            text: 'import { createViewer } from "@miragon/bpmn-modeler/viewer";',
            violation: "grid/x.ts -> @miragon/bpmn-modeler/viewer",
        },
        {
            name: "a surface that names a type through this package's name",
            from: "modeler/x.ts",
            text: 'import type { LintCallbacks } from "@miragon/bpmn-modeler/lint";',
            violation: "modeler/x.ts -> @miragon/bpmn-modeler/lint",
        },
    ])("flag $name", ({ text, from, violation }) => {
        expect(syntheticViolations(text, from)).toEqual([violation]);
    });

    const surfaces = surfacesIn(packageSources);
    const violations = featureImportViolations(surfaces)(buildImportGraph(packageSources));

    it("reads the surfaces from their public API files", () => {
        expect(surfaces).toEqual(["design", "modeSession", "modeler", "templatePreview", "viewer"]);
    });

    it("a feature reaches another folder only through kernel/; a surface names other folders' port and domain types", () => {
        expect(
            unexcusedViolations(violations, FEATURE_IMPORT_EXCEPTIONS).map(describeViolation),
        ).toEqual([]);
    });

    it("lists no exception the code no longer needs", () => {
        expect(staleExceptions(violations, FEATURE_IMPORT_EXCEPTIONS)).toEqual([]);
    });

    it("names the issue that removes each exception", () => {
        expect(exceptionsWithoutIssue(FEATURE_IMPORT_EXCEPTIONS)).toEqual([]);
    });
});

const FEATURE_ENTRIES = "features/";

function accessorOf(factory: string, files: readonly string[]): string | undefined {
    const accessorName = accessorFileOf(factory);
    return files.find(
        (path) => topFolder(path) === topFolder(factory) && posix.basename(path) === accessorName,
    );
}

// Entries are exempt as importers from the feature rule above, so a feature entry could
// otherwise publish another feature's code under its own subpath. The folder comes from the
// factory file, since camunda7 and camunda8 live in engines/. A folder may hold several
// entries' factories, so another entry's factory and accessor stay out of reach as well.
function featureEntryViolations({ files, edges }: ImportGraph): Violation[] {
    const entries = files.filter((path) => path.startsWith(FEATURE_ENTRIES) && isEntry(path));
    const factoryByEntry = new Map(
        entries.map((entry) => {
            const factorySuffix = `/adapter/in/${factoryFileOf(entry)}`;
            const factory = files.find(
                (path) => path.endsWith(factorySuffix) && !path.startsWith(FEATURE_ENTRIES),
            );
            return [entry, factory];
        }),
    );
    const entryOwnedFiles = new Map(
        [...factoryByEntry].map(([entry, factory]) => [
            entry,
            [factory, factory && accessorOf(factory, files)].filter(
                (path): path is string => path !== undefined,
            ),
        ]),
    );
    return entries.flatMap((entry): Violation[] => {
        const factory = factoryByEntry.get(entry);
        if (factory === undefined) {
            return [{ from: entry, to: `no factory file */adapter/in/${factoryFileOf(entry)}` }];
        }
        const ownFolder = topFolder(factory);
        const otherEntriesFiles = new Set(
            [...entryOwnedFiles].filter(([other]) => other !== entry).flatMap(([, owned]) => owned),
        );
        return edges
            .filter(({ from }) => from === entry)
            .filter(
                ({ to }) =>
                    to === undefined ||
                    otherEntriesFiles.has(to) ||
                    !(topFolder(to) === ownFolder || to.startsWith(KERNEL)),
            )
            .map(({ specifier, to }) => ({ from: entry, to: to ?? specifier }));
    });
}

describe("bpmn-modeler feature entries", TREE_PARSE, () => {
    const syntheticViolations = (text: string, from = "features/camunda7.ts"): string[] =>
        featureEntryViolations(
            buildImportGraph([
                { path: from, text },
                { path: "engines/adapter/in/camunda7Feature.ts", text: "" },
                { path: "engines/domain/e.ts", text: "" },
                { path: "kernel/domain/k.ts", text: "" },
                { path: "layout/service/layoutAccessor.ts", text: "" },
                { path: "composition/z.ts", text: "" },
            ]),
        ).map(describeViolation);

    it.each([
        {
            name: "an entry that re-exports its factory from another folder's name",
            text: 'export { camunda7 } from "../engines/adapter/in/camunda7Feature";',
        },
        {
            name: "an entry that names its folder's types and the kernel's",
            text: 'export type { E } from "../engines/domain/e";\nexport type { K } from "../kernel/domain/k";',
        },
    ])("pass $name", ({ text }) => {
        expect(syntheticViolations(text)).toEqual([]);
    });

    it.each([
        {
            name: "an entry that re-exports another feature",
            text: 'export { layoutOf } from "../layout/service/layoutAccessor";',
            violation: "features/camunda7.ts -> layout/service/layoutAccessor.ts",
        },
        {
            name: "an entry that re-exports composition/",
            text: 'export { z } from "../composition/z";',
            violation: "features/camunda7.ts -> composition/z.ts",
        },
        {
            name: "an entry that re-exports a library directly",
            text: 'export { x } from "@miragon/bpmn-modeler-layout";',
            violation: "features/camunda7.ts -> @miragon/bpmn-modeler-layout",
        },
    ])("flag $name", ({ text, violation }) => {
        expect(syntheticViolations(text)).toEqual([violation]);
    });

    const siblingViolations = (text: string): string[] =>
        featureEntryViolations(
            buildImportGraph([
                { path: "features/create-append-anything.ts", text },
                { path: "features/append-menu.ts", text: "" },
                { path: "appendMenu/adapter/in/createAppendAnythingFeature.ts", text: "" },
                { path: "appendMenu/adapter/in/appendMenuFeature.ts", text: "" },
                { path: "appendMenu/service/appendMenuAccessor.ts", text: "" },
                { path: "appendMenu/service/appendMenuEntries.ts", text: "" },
            ]),
        ).map(describeViolation);

    it("passes an entry that names a shared file of the folder another factory sits in", () => {
        expect(
            siblingViolations(
                'export { createAppendAnything } from "../appendMenu/adapter/in/createAppendAnythingFeature";\n' +
                    'export type { E } from "../appendMenu/service/appendMenuEntries";',
            ),
        ).toEqual([]);
    });

    it.each([
        {
            name: "an entry that re-exports another entry's factory from its own folder",
            text: 'export { appendMenu } from "../appendMenu/adapter/in/appendMenuFeature";',
            violation:
                "features/create-append-anything.ts -> appendMenu/adapter/in/appendMenuFeature.ts",
        },
        {
            name: "an entry that re-exports another entry's accessor from its own folder",
            text: 'export { appendMenuOf } from "../appendMenu/service/appendMenuAccessor";',
            violation:
                "features/create-append-anything.ts -> appendMenu/service/appendMenuAccessor.ts",
        },
    ])("flag $name", ({ text, violation }) => {
        expect(siblingViolations(text)).toEqual([violation]);
    });

    it("flags an entry no factory file is named after", () => {
        expect(syntheticViolations("", "features/camunda9.ts")).toEqual([
            "features/camunda9.ts -> no factory file */adapter/in/camunda9Feature.ts",
        ]);
    });

    const graph = buildImportGraph(packageSources);

    it("reads the feature entries, the engines' included", () => {
        expect(graph.files).toContain("features/camunda7.ts");
    });

    it("each entry in features/ reaches only kernel/ and its factory's folder, without another entry's factory or accessor", () => {
        expect(featureEntryViolations(graph).map(describeViolation)).toEqual([]);
    });
});

interface DiModule {
    readonly [name: string]: unknown;
    readonly __depends__?: readonly DiModule[];
}

function providedDiNames(
    modules: readonly DiModule[],
    names = new Set<string>(),
    visited = new Set<DiModule>(),
): Set<string> {
    for (const module of modules) {
        if (visited.has(module)) continue;
        visited.add(module);
        Object.keys(module)
            .filter((key) => !key.startsWith("__"))
            .forEach((name) => names.add(name));
        providedDiNames(module.__depends__ ?? [], names, visited);
    }
    return names;
}

const baseModules = (base: { prototype: object }): readonly DiModule[] =>
    (base.prototype as { _modules: readonly DiModule[] })._modules;

/** didi, diagram-js and bpmn-js register these in their constructors, beside `DiagramCore`. */
const CONSTRUCTOR_DI_NAMES: readonly string[] = ["injector", "config", "bpmnjs", "moddle"];

const KERNEL_DI_NAMES: readonly string[] = [
    SURFACE_MODE_SERVICE,
    SURFACE_ROOTS,
    BOTTOM_LEFT_CORNER,
    BOTTOM_RIGHT_CORNER,
    DEBOUNCE_INPUT,
    DIAGRAM_TEMPLATE,
];

const DI_LOOKUP =
    /\b(?:get|service|optionalService|getService)\s*(?:<[^>()]*>)?\(\s*["']([\w$]+)["']/g;
const DI_INJECT = /\$inject\s*=\s*\[([^\]]*)\]/g;
const STRING_LITERAL = /["']([\w$]+)["']/g;

function literalDiNames({ path, text }: SourceFile): string[] {
    const code = stripComments(path, text);
    const looked = [...code.matchAll(DI_LOOKUP)].map(([, name]) => name);
    const injected = [...code.matchAll(DI_INJECT)].flatMap(([, list]) =>
        [...list.matchAll(STRING_LITERAL)].map(([, name]) => name),
    );
    return [...looked, ...injected];
}

/** A DI name the kernel spells out that neither a bpmn-js base nor the kernel provides. */
function kernelDiNameViolations(isAllowed: (name: string) => boolean) {
    return (sources: readonly SourceFile[]): Violation[] =>
        sources
            .filter(({ path }) => path.startsWith(KERNEL))
            .flatMap((file) =>
                [...new Set(literalDiNames(file))]
                    .filter((name) => !isAllowed(name))
                    .map((name) => ({ from: file.path, to: name })),
            );
}

/** Keyed by file and DI name; each names the step that moves the lookup into its feature. */
const KERNEL_DI_NAME_EXCEPTIONS: readonly KnownException[] = [];

describe("bpmn-modeler kernel DI names", () => {
    const syntheticViolations = (text: string): string[] =>
        kernelDiNameViolations((name) => ["eventBus", SURFACE_ROOTS].includes(name))([
            { path: "kernel/x.ts", text },
        ]).map(describeViolation);

    it.each([
        { name: "a base service", text: 'core.service<EventBus>("eventBus");' },
        { name: "a kernel name by its constant", text: "core.optionalService(DIAGRAM_TEMPLATE);" },
        { name: "a name only in a comment", text: '// get("bpmnLayouter", false)' },
    ])("pass a kernel file that looks up $name", ({ text }) => {
        expect(syntheticViolations(text)).toEqual([]);
    });

    it.each([
        {
            name: "an optional feature service",
            text: 'surface.optionalService<Layouter>("bpmnLayouter");',
        },
        { name: "a feature service by get", text: 'injector.get("bpmnLayouter", false);' },
        {
            name: "a feature service by injection",
            text: 'Fit.$inject = ["eventBus", "bpmnLayouter"];',
        },
    ])("flag a kernel file that names $name", ({ text }) => {
        expect(syntheticViolations(text)).toEqual(["kernel/x.ts -> bpmnLayouter"]);
    });

    const baseNames = providedDiNames([
        DiagramCore as DiModule,
        ...baseModules(NavigatedViewer),
        ...baseModules(Modeler),
    ]);
    const allowed = new Set([...baseNames, ...CONSTRUCTOR_DI_NAMES, ...KERNEL_DI_NAMES]);
    const violations = kernelDiNameViolations((name) => allowed.has(name))(sourcesIn("kernel"));

    it("reads the base names from the bpmn-js module tree", () => {
        expect([...baseNames]).toEqual(
            expect.arrayContaining(["eventBus", "canvas", "selection", "searchPad"]),
        );
    });

    it("kernel/ looks up no DI name but the bases' and its own", () => {
        expect(
            unexcusedViolations(violations, KERNEL_DI_NAME_EXCEPTIONS).map(describeViolation),
        ).toEqual([]);
    });

    it("lists no exception the code no longer needs", () => {
        expect(staleExceptions(violations, KERNEL_DI_NAME_EXCEPTIONS)).toEqual([]);
    });

    it("names the issue that removes each exception", () => {
        expect(exceptionsWithoutIssue(KERNEL_DI_NAME_EXCEPTIONS)).toEqual([]);
    });
});
