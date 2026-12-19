const { FlatCompat } = require("@eslint/eslintrc");
const js = require("@eslint/js");
const globals = require("globals");
const typescriptEslintEslintPlugin = require("@typescript-eslint/eslint-plugin");
const eslintConfigPrettier = require("eslint-config-prettier/flat");
const path = require("node:path");
const noGuardedValueComparison = require("./tools/repo-checks/eslint/noGuardedValueComparison.cjs");

const compat = new FlatCompat({
    baseDirectory: __dirname,
    recommendedConfig: js.configs.recommended,
});

module.exports = [
    {
        ignores: [
            "**/dist",
            // Theia build output; a bare `**/lib` would also hide any source folder named `lib`.
            "apps/standalone/lib",
            "libs/standalone-extension/lib",
            // Gradle output of the IntelliJ plugin. Stages minified webview
            // bundles under `build/**/webview/`; linting those one-line files
            // emits tens of thousands of spurious errors. Flat config ignores
            // `.gitignore`, so it must be excluded here explicitly. Not
            // `**/build`: the merge library has a `build/` stage in `src/`.
            "apps/intellij-plugin/build",
            "**/src-gen",
            // Vitest HTML coverage reports ship their own JavaScript.
            "**/coverage",
            // Stryker's HTML mutation report ships its own JavaScript.
            "**/reports/mutation/**",
            "**/.stryker-tmp/**",
            "**/stryker-setup-*.js",
            // Theia's downloaded VS Code extensions (`theiaPluginsDir`).
            "apps/standalone/plugins",
            // The Orca plugin's build output.
            "apps/orca-plugin/plugin/**",
            "**/gen-webpack*.js",
            "**/gen-esbuild*.mjs",
            "apps/standalone/esbuild.mjs",
            "**/.browser_modules",
            "docs/**",
            // Sample workspaces shipped for manual testing (e.g. the example
            // bpmnlint plugin) — CommonJS content users copy, not repo source.
            "resources/**",
            // Compiled Extension-Host e2e tests — generated CommonJS, not source.
            // Unanchored on purpose: the nested apps/vscode-plugin config reuses
            // this list with its own base path, where a repo-rooted path never
            // matches.
            "**/test/e2e/out/**",
            // The @vscode/test-electron download — the entire VS Code app. Lives
            // here after a local `test:e2e` run; linting it explodes the heap and
            // emits 500k+ spurious errors. Flat config ignores `.gitignore`, so
            // it must be excluded here explicitly.
            "**/.vscode-test/**",
            // Conductor's scratch space holds build snapshots and scripts; gitignored only.
            ".context/**",
        ],
    },
    {
        linterOptions: {
            reportUnusedDisableDirectives: "error",
        },
    },
    {
        plugins: {
            "@typescript-eslint": typescriptEslintEslintPlugin,
        },
    },
    // Node.js globals for CommonJS config and build files
    {
        files: ["**/*.cjs", "**/webpack.config.js", "apps/standalone/scripts/**/*.js"],
        languageOptions: {
            sourceType: "commonjs",
            globals: {
                ...globals.node,
            },
        },
    },
    // Node.js globals for ESM scripts (e.g. CI helper scripts)
    {
        files: [
            "scripts/**/*.mjs",
            ".github/scripts/**/*.mjs",
            "apps/standalone/scripts/**/*.mjs",
            "libs/*/scripts/**/*.mjs",
            "packages/*/scripts/**/*.mjs",
            "tools/*/bin/**/*.mjs",
        ],
        languageOptions: {
            globals: {
                ...globals.node,
            },
        },
    },
    ...compat
        .config({
            extends: ["eslint:recommended", "plugin:@typescript-eslint/recommended"],
        })
        .map((config) => ({
            ...config,
            files: ["**/*.ts", "**/*.tsx", "**/*.js", "**/*.jsx", "**/*.vue"],
            rules: {
                ...config.rules,
                "@typescript-eslint/no-empty-function": [
                    "error",
                    {
                        allow: ["arrowFunctions"],
                    },
                ],
                "@typescript-eslint/no-unused-vars": [
                    "error",
                    {
                        argsIgnorePattern: "^_",
                        varsIgnorePattern: "^_",
                    },
                ],
            },
            languageOptions: {
                parserOptions: {
                    project: ["tsconfig.*?.json"],
                    // The project glob resolves against the current directory otherwise,
                    // so a run from a workspace would lint without type information.
                    tsconfigRootDir: __dirname,
                },
            },
        })),
    ...compat
        .config({
            extends: ["plugin:@typescript-eslint/recommended"],
        })
        .map((config) => ({
            ...config,
            files: ["**/*.ts", "**/*.tsx", "**/*.cts", "**/*.mts"],
            rules: {
                ...config.rules,
                "@typescript-eslint/no-explicit-any": "warn",
            },
        })),
    ...compat
        .config({
            extends: ["eslint:recommended"],
        })
        .map((config) => ({
            ...config,
            files: ["**/*.js", "**/*.jsx", "**/*.cjs", "**/*.mjs"],
            rules: {
                ...config.rules,
            },
        })),
    // Disable TS-specific rules that don't apply to CommonJS build/config files
    {
        files: ["**/*.cjs", "**/webpack.config.js", "apps/standalone/scripts/**/*.js"],
        rules: {
            "@typescript-eslint/no-require-imports": "off",
        },
    },
    // A port adapter stubbed with `() => {}` passes every spec that never calls
    // it, so an intended no-op here must say why in a comment. `basePath` keeps
    // the repo-rooted globs matching when a nested workspace config spreads this.
    {
        basePath: __dirname,
        files: ["**/src/**/adapter/**/*.ts", "libs/modeler-core/src/testing/**/*.ts"],
        ignores: ["**/*.spec.ts"],
        rules: {
            "@typescript-eslint/no-empty-function": ["error", { allow: [] }],
        },
    },
    // Public-API barrel guardrail (BND-PUBLIC-API-BARREL): code must reach the
    // shared i18n library and the local overlay only through their package
    // entry points, never deep-import their `languages/**` internals. The
    // curated barrels are the single seam; deep imports couple callers to locale
    // internals and defeat the parity guardrails. Scoped to exclude the overlay
    // package itself, whose internal relative imports are legitimate. The
    // overlay's test-only `/testing` entry is the one other entry point.
    {
        files: ["**/*.ts", "**/*.tsx", "**/*.js", "**/*.jsx", "**/*.vue"],
        ignores: ["libs/bpmn-i18n-extras/**"],
        rules: {
            "no-restricted-imports": [
                "error",
                {
                    patterns: [
                        {
                            group: [
                                "@miragon/bpmn-modeler-i18n/*",
                                "@miragon/bpmn-modeler-i18n-extras/*",
                                "!@miragon/bpmn-modeler-i18n-extras/testing",
                                "**/bpmn-i18n-extras/src/languages",
                                "**/bpmn-i18n-extras/src/languages/**",
                            ],
                            message:
                                "Import from the '@miragon/bpmn-modeler-i18n' / '@miragon/bpmn-modeler-i18n-extras' barrels only; languages/** internals are private (BND-PUBLIC-API-BARREL).",
                        },
                    ],
                },
            ],
        },
    },
    // Protocol-boundary guardrail (BND-PROTOCOL-PRIVATE): the publishable
    // libraries may import the public `@miragon/bpmn-modeler-types` package, but
    // never the private `@miragon/bpmn-modeler-shared` protocol package
    // (Query/Command bases, document-flush rules) or its browser runtime
    // `@miragon/bpmn-modeler-editor-chrome` (`HostApi`, panel chrome). The types
    // package itself is included so it can never depend on the protocol side,
    // keeping the split acyclic.
    //
    // The webview adapter roots (`apps/bpmn-webview/src/**`, #1377;
    // `apps/dmn-webview/src/**`, #1463) are deliberately absent: they are thin
    // host layers that speak the protocol by design. AC3 (protocol types reach
    // only the adapter + hosts) is carried by the rule's libs/packages coverage
    // plus `packages/bpmn-modeler/src/architecture.spec.ts` and
    // `packages/dmn-modeler/src/architecture.spec.ts`, which forbid each package
    // from naming the protocol.
    {
        files: [
            "libs/modeler-types/**",
            "libs/modeler-browser/**",
            "libs/append-menu/**",
            "libs/bpmn-clipboard/**",
            "libs/code-link/**",
            "libs/element-template-chooser/**",
            "libs/inline-scripting/**",
            "libs/properties-panel/**",
            "libs/model-navigation/**",
            "libs/flow-navigation/**",
            "libs/definition-search/**",
            "libs/element-template-builder/**",
            "packages/bpmn-modeler/**",
            "packages/dmn-modeler/**",
        ],
        rules: {
            // This block wins `no-restricted-imports` for its files (ESLint flat
            // config replaces, not merges, a rule's options on the last match), so
            // the BND-PUBLIC-API-BARREL i18n patterns are repeated here to keep
            // that guard active for the guarded libs too.
            "no-restricted-imports": [
                "error",
                {
                    patterns: [
                        {
                            group: [
                                "@miragon/bpmn-modeler-shared",
                                "@miragon/bpmn-modeler-shared/*",
                            ],
                            message:
                                "Import public types/utilities from '@miragon/bpmn-modeler-types'; the '@miragon/bpmn-modeler-shared' host protocol (Query/Command) is private to the bootstrap/host layers (BND-PROTOCOL-PRIVATE).",
                        },
                        {
                            group: [
                                "@miragon/bpmn-modeler-editor-chrome",
                                "@miragon/bpmn-modeler-editor-chrome/*",
                                "**/editor-chrome/src/**",
                            ],
                            message:
                                "Put shared DOM widgets in '@miragon/bpmn-modeler-browser'; the '@miragon/bpmn-modeler-editor-chrome' page runtime (host channel, panel chrome) is private to the webviews and hosts (BND-PROTOCOL-PRIVATE).",
                        },
                        {
                            group: [
                                "@miragon/bpmn-modeler-i18n/*",
                                "@miragon/bpmn-modeler-i18n-extras/*",
                                "!@miragon/bpmn-modeler-i18n-extras/testing",
                                "**/bpmn-i18n-extras/src/languages",
                                "**/bpmn-i18n-extras/src/languages/**",
                            ],
                            message:
                                "Import from the '@miragon/bpmn-modeler-i18n' / '@miragon/bpmn-modeler-i18n-extras' barrels only; languages/** internals are private (BND-PUBLIC-API-BARREL).",
                        },
                    ],
                },
            ],
        },
    },
    // Escalate no-explicit-any to `error` on the Miragon-authored publishable
    // paths (see docs/adr/dependencies.md#private-upstream-apis).
    // Last matching block wins per rule, overriding the repo-wide `warn` above.
    // The vendored bpmn-js-properties-panel fork
    // (libs/properties-panel/src outside modeFilter/) is deliberately excluded —
    // it uses `this._x` on its own ported classes pervasively and stays at
    // `warn` via the base block.
    {
        files: [
            "packages/bpmn-modeler/**/*.ts",
            "packages/bpmn-modeler/**/*.tsx",
            "libs/append-menu/**/*.ts",
            "libs/append-menu/**/*.tsx",
            "libs/bpmn-clipboard/**/*.ts",
            "libs/bpmn-clipboard/**/*.tsx",
            "libs/bpmn-diff/**/*.ts",
            "libs/bpmn-diff/**/*.tsx",
            "libs/bpmn-merge/**/*.ts",
            "libs/definition-search/**/*.ts",
            "libs/definition-search/**/*.tsx",
            "libs/element-template-builder/**/*.ts",
            "libs/element-template-builder/**/*.tsx",
            "libs/element-template-chooser/**/*.ts",
            "libs/element-template-chooser/**/*.tsx",
            "libs/inline-scripting/**/*.ts",
            "libs/inline-scripting/**/*.tsx",
            "libs/modeler-types/**/*.ts",
            "libs/modeler-types/**/*.tsx",
            "libs/modeler-browser/**/*.ts",
            "libs/properties-panel/src/modeFilter/**/*.ts",
            "libs/properties-panel/src/modeFilter/**/*.tsx",
        ],
        rules: {
            "@typescript-eslint/no-explicit-any": "error",
        },
    },
    // A guarded type's rules live in its home module; elsewhere code asks the home
    // instead of comparing the value (docs/adr/architecture-enforcement.md#architecture-tests).
    {
        files: ["**/*.ts", "**/*.tsx"],
        plugins: {
            miragon: {
                meta: { name: "miragon" },
                rules: { "no-guarded-value-comparison": noGuardedValueComparison },
            },
        },
        rules: {
            "miragon/no-guarded-value-comparison": [
                "error",
                {
                    guardedTypes: [
                        {
                            name: "ReferenceKind",
                            module: path.join(
                                __dirname,
                                "libs/modeler-types/src/references/domain/referenceKind.ts",
                            ),
                            homes: [
                                path.join(
                                    __dirname,
                                    "libs/modeler-types/src/references/domain/referenceKind.ts",
                                ),
                            ],
                            message:
                                "`ReferenceKind` compared outside its home. Add a capability to `libs/modeler-types/src/references/domain/referenceKind.ts` and ask it, or look the kind up in a `Record<ReferenceKind, …>`.",
                        },
                        {
                            name: "Engine",
                            module: path.join(
                                __dirname,
                                "libs/modeler-types/src/engine/domain/engine.ts",
                            ),
                            homes: [
                                path.join(
                                    __dirname,
                                    "libs/modeler-types/src/engine/domain/engine.ts",
                                ),
                            ],
                            message:
                                "`Engine` compared outside its home. Add a capability to `libs/modeler-types/src/engine/domain/engine.ts` and ask it.",
                        },
                        {
                            name: "SurfaceMode",
                            module: path.join(
                                __dirname,
                                "libs/modeler-types/src/surface/domain/surfaceMode.ts",
                            ),
                            homes: [
                                path.join(
                                    __dirname,
                                    "libs/modeler-types/src/surface/domain/surfaceMode.ts",
                                ),
                            ],
                            message:
                                "`SurfaceMode` compared outside its home. Add a capability to `libs/modeler-types/src/surface/domain/surfaceMode.ts` and ask it, or look the mode up in a `Record<SurfaceMode, …>`.",
                        },
                        {
                            name: "DiffOrigin",
                            module: path.join(
                                __dirname,
                                "libs/modeler-types/src/diff/domain/diff.ts",
                            ),
                            homes: [
                                path.join(__dirname, "libs/modeler-types/src/diff/domain/diff.ts"),
                            ],
                            message:
                                "`DiffOrigin` compared outside its home. Add a capability to `libs/modeler-types/src/diff/domain/diff.ts` and ask it, or look the origin up in a `Record<DiffOrigin, …>`.",
                        },
                        {
                            name: "PageVisibility",
                            module: path.join(
                                __dirname,
                                "libs/modeler-core/src/kernel/domain/pageVisibility.ts",
                            ),
                            homes: [
                                path.join(
                                    __dirname,
                                    "libs/modeler-core/src/kernel/domain/pageVisibility.ts",
                                ),
                            ],
                            message:
                                "`PageVisibility` compared outside its home. Add a rule to `libs/modeler-core/src/kernel/domain/pageVisibility.ts` and ask it.",
                        },
                    ],
                },
            ],
        },
    },
    // These features' overlay keys come from the texts constants their harvest records
    // read (libs/bpmn-i18n-extras/tools/README.md); an inline text reaches no record.
    {
        files: [
            "libs/append-menu/src/**/*.{ts,tsx}",
            "libs/definition-search/src/**/*.{ts,tsx}",
            "libs/element-ids/src/**/*.{ts,tsx}",
            "libs/element-template-chooser/src/**/*.{ts,tsx}",
            "libs/model-navigation/src/**/*.{ts,tsx}",
            "apps/bpmn-webview/src/adapter/out/formPreview.ts",
        ],
        ignores: ["**/*.spec.{ts,tsx}"],
        rules: {
            "no-restricted-syntax": [
                "error",
                ...["callee.name", "callee.property.name"].map((callee) => ({
                    selector: `CallExpression[${callee}='translate'][arguments.0.type=/^(Literal|TemplateLiteral)$/]`,
                    message:
                        "Text passed to translate() inline. Add it to the feature's texts constant, which its harvest record reads.",
                })),
            ],
        },
    },
    // Must come last: turns off ESLint rules that would conflict with Prettier.
    eslintConfigPrettier,
];
