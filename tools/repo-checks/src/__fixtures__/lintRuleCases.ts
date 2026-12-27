/** One planted violation at a path of the repo, so the config's path globs apply to it. */
export interface LintRuleCase {
    /** As `.oxlintrc.json` spells it. */
    readonly rule: string;
    readonly path: string;
    readonly source: string;
    /** The path is an exception to the rule: Oxlint must report nothing. */
    readonly allowed?: true;
}

const ANY = "export const read = (value: any): unknown => value;";
const CONTROL_REGEX =
    "export const isClean = (name: string): boolean => !/[\\u0000-\\u001f]/.test(name);";
const DEEP_I18N_IMPORT = 'export { de } from "@miragon/bpmn-modeler-i18n/languages/de";';
const AWAIT_VALUE = "export const read = async (value: number): Promise<number> => await value;";
const EVAL = 'export const run = new Function("return 1");';
const EMPTY_ARROW = "export const dispose = (): void => {};";
const I18N_LANGUAGES = "libs/bpmn-i18n-extras/src/languages";
const INLINE_TEXT = `declare const translate: (text: string) => string;
export const label = translate("Append element");`;
const PROTOCOL_IMPORT = 'export type { Command } from "@miragon/bpmn-modeler-shared";';
const REQUIRE = 'module.exports = require("node:path");';
const SHIM_REFERENCE = '/// <reference path="./types/saxen.d.ts" />\nexport {};';
const SPREAD_INSTANCE = `class Message {
    constructor(readonly id: number) {}
    size(): number {
        return this.id;
    }
}
export const plain = { ...new Message(1) };`;
const THENABLE = "export const step = { then: 1 };";
const UNUSED_PRIVATE = `export class Pane {
    private refuse(): number {
        return 1;
    }
}`;
const VOID_OF_VOID = "declare function log(): void;\nvoid log();\nexport {};";

/** The paths `BND-PROTOCOL-PRIVATE` guards, one file each. */
const PUBLISHABLE_WORKSPACES = [
    "libs/modeler-types",
    "libs/modeler-browser",
    "libs/append-menu",
    "libs/bpmn-clipboard",
    "libs/code-link",
    "libs/element-template-chooser",
    "libs/inline-scripting",
    "libs/properties-panel",
    "libs/model-navigation",
    "libs/flow-navigation",
    "libs/definition-search",
    "libs/element-template-builder",
    "packages/bpmn-modeler",
    "packages/dmn-modeler",
];

/** The features whose harvest records read their texts constants. */
const HARVESTED = [
    "libs/append-menu/src/adapter/in/menu.ts",
    "libs/definition-search/src/adapter/in/search.tsx",
    "libs/element-ids/src/adapter/in/ids.ts",
    "libs/element-template-chooser/src/adapter/in/chooser.tsx",
    "libs/model-navigation/src/adapter/in/navigate.ts",
    "apps/bpmn-webview/src/adapter/out/formPreview.ts",
];

export const LINT_RULE_CASES: readonly LintRuleCase[] = [
    {
        rule: "no-array-constructor",
        path: "libs/shared/src/noArrayConstructor.ts",
        source: "export const pair = new Array(1, 2);",
    },
    {
        rule: "no-case-declarations",
        path: "libs/shared/src/noCaseDeclarations.ts",
        source: `export function read(kind: number): number {
    switch (kind) {
        case 1:
            const one = kind;
            return one;
        default:
            return 0;
    }
}`,
    },
    {
        rule: "no-empty",
        path: "libs/shared/src/noEmpty.ts",
        source: `export function read(kind: number): number {
    if (kind > 1) {
    }
    return kind;
}`,
    },
    {
        rule: "no-fallthrough",
        path: "libs/shared/src/noFallthrough.ts",
        source: `export function read(kind: number): number {
    let result = 0;
    switch (kind) {
        case 1:
            result += 1;
        default:
            result += 2;
    }
    return result;
}`,
    },
    {
        rule: "no-prototype-builtins",
        path: "libs/shared/src/noPrototypeBuiltins.ts",
        source: 'export const has = (value: object): boolean => value.hasOwnProperty("a");',
    },
    {
        rule: "no-regex-spaces",
        path: "libs/shared/src/noRegexSpaces.ts",
        source: "export const gap = /a  b/;",
    },
    {
        rule: "no-useless-assignment",
        path: "libs/shared/src/noUselessAssignment.ts",
        source: `export function read(kind: number): number {
    let result = 0;
    result = kind;
    return result;
}`,
    },
    { rule: "no-var", path: "libs/shared/src/noVar.ts", source: "export var one = 1;" },
    {
        rule: "prefer-const",
        path: "libs/shared/src/preferConst.ts",
        source: "let one = 1;\nexport const two = one + 1;",
    },
    {
        rule: "prefer-rest-params",
        path: "libs/shared/src/preferRestParams.ts",
        source: `export function all(): unknown {
    return arguments;
}`,
    },
    {
        rule: "prefer-spread",
        path: "libs/shared/src/preferSpread.ts",
        source: "export const max = (values: number[]): number => Math.max.apply(Math, values);",
    },
    {
        rule: "preserve-caught-error",
        path: "libs/shared/src/preserveCaughtError.ts",
        source: `export function read(text: string): unknown {
    try {
        return JSON.parse(text);
    } catch (error) {
        throw new Error(String(error));
    }
}`,
    },
    {
        rule: "typescript/ban-ts-comment",
        path: "libs/shared/src/banTsComment.ts",
        source: "// @ts-ignore\nexport const one: string = 1;",
    },
    {
        rule: "typescript/no-empty-object-type",
        path: "libs/shared/src/noEmptyObjectType.ts",
        source: "export type Anything = {};",
    },
    {
        rule: "typescript/no-namespace",
        path: "libs/shared/src/noNamespace.ts",
        source: "export namespace Texts {\n    export const one = 1;\n}",
    },
    {
        rule: "typescript/no-unnecessary-type-constraint",
        path: "libs/shared/src/noUnnecessaryTypeConstraint.ts",
        source: "export const same = <T extends unknown>(value: T): T => value;",
    },
    {
        rule: "typescript/no-unsafe-function-type",
        path: "libs/shared/src/noUnsafeFunctionType.ts",
        source: "export type Handler = Function;",
    },
    {
        rule: "no-unused-vars",
        path: "libs/shared/src/noUnusedVars.ts",
        source: "const one = 1;\nexport const two = 2;",
    },
    {
        rule: "no-unused-vars",
        path: "libs/shared/src/noUnusedVarsTypeOnly.ts",
        source: "const one = { a: 1 } as const;\nexport type Key = keyof typeof one;",
    },
    {
        rule: "no-unused-vars",
        path: "libs/shared/src/noUnusedVarsUnderscore.ts",
        source: "const _one = 1;\nexport const two = (_value: number): number => 2;",
        allowed: true,
    },

    {
        rule: "typescript/no-explicit-any",
        path: "libs/shared/src/noExplicitAny.ts",
        source: ANY,
    },
    {
        rule: "typescript/no-explicit-any",
        path: "libs/properties-panel/src/provider/fork.ts",
        source: ANY,
        allowed: true,
    },
    {
        rule: "typescript/no-explicit-any",
        path: "libs/properties-panel/src/modeFilter/domain/filter.ts",
        source: ANY,
    },
    {
        rule: "typescript/no-explicit-any",
        path: "apps/modeler-bridge/src/bridge.any.spec.ts",
        source: ANY,
        allowed: true,
    },

    {
        rule: "typescript/no-require-imports",
        path: "scripts/perf/require.js",
        source: REQUIRE,
    },
    ...[
        "yarn.other.cjs",
        "apps/vscode-plugin/webpack.config.js",
        "apps/standalone/scripts/a.js",
    ].map((path) => ({
        rule: "typescript/no-require-imports",
        path,
        source: REQUIRE,
        allowed: true as const,
    })),

    {
        rule: "no-undef",
        path: "scripts/perf/noUndef.mjs",
        source: "export const title = document.title;",
    },
    {
        rule: "no-undef",
        path: "scripts/perf/noUndef.jsx",
        source: "export const title = document.title;",
    },
    {
        rule: "no-undef",
        path: "scripts/perf/noUndefNode.mjs",
        source: "export const home = process.env.HOME;",
        allowed: true,
    },
    {
        rule: "no-undef",
        path: "libs/bpmn-i18n-extras/tools/harvest-drain-other.js",
        source: "export const title = document.title;",
        allowed: true,
    },
    {
        rule: "no-undef",
        path: "libs/bpmn-i18n-extras/tools/harvest-drain-node.js",
        source: "export const home = process.env.HOME;",
    },
    {
        rule: "no-redeclare",
        path: "scripts/perf/noRedeclare.cjs",
        source: "function one() {\n    return 1;\n}\nfunction one() {\n    return 2;\n}\nmodule.exports = one;",
    },
    {
        rule: "no-redeclare",
        path: "libs/shared/src/noRedeclare.ts",
        source: "export type One = number;\nexport const One = 1;",
        allowed: true,
    },

    {
        rule: "no-empty-function",
        path: "libs/shared/src/noEmptyFunction.ts",
        source: "export function dispose(): void {}",
    },
    {
        rule: "no-empty-function",
        path: "libs/shared/src/noEmptyFunctionArrow.ts",
        source: EMPTY_ARROW,
        allowed: true,
    },
    ...[
        "apps/vscode-plugin/src/diff/adapter/out/pane.ts",
        "libs/modeler-core/src/testing/InMemoryPane.ts",
    ].map((path) => ({ rule: "no-empty-function", path, source: EMPTY_ARROW })),
    {
        rule: "no-empty-function",
        path: "apps/vscode-plugin/src/diff/adapter/out/noOp.ts",
        source: "export const dispose = (): void => {\n    // Nothing is held.\n};",
        allowed: true,
    },
    {
        rule: "no-empty-function",
        path: "apps/vscode-plugin/src/diff/adapter/out/pane.spec.ts",
        source: EMPTY_ARROW,
        allowed: true,
    },

    ...["ts", "tsx", "js", "jsx"].map((extension) => ({
        rule: "no-restricted-imports",
        path: `apps/bpmn-webview/src/i18n.${extension}`,
        source: DEEP_I18N_IMPORT,
    })),
    {
        rule: "no-restricted-imports",
        path: "apps/bpmn-webview/src/i18nOverlay.ts",
        source: `export { de } from "../../../${I18N_LANGUAGES}/de";`,
    },
    {
        rule: "no-restricted-imports",
        path: "apps/bpmn-webview/src/i18nTesting.ts",
        source: 'export { locales } from "@miragon/bpmn-modeler-i18n-extras/testing";',
        allowed: true,
    },
    {
        rule: "no-restricted-imports",
        path: "libs/bpmn-i18n-extras/src/index.ts",
        source: DEEP_I18N_IMPORT,
        allowed: true,
    },
    {
        rule: "no-restricted-imports",
        path: "apps/bpmn-webview/src/protocol.ts",
        source: PROTOCOL_IMPORT,
        allowed: true,
    },
    ...PUBLISHABLE_WORKSPACES.flatMap((workspace) => [
        { rule: "no-restricted-imports", path: `${workspace}/src/a.ts`, source: PROTOCOL_IMPORT },
        {
            rule: "no-restricted-imports",
            path: `${workspace}/src/b.ts`,
            source: 'export { HostApi } from "@miragon/bpmn-modeler-editor-chrome";',
        },
        { rule: "no-restricted-imports", path: `${workspace}/src/c.ts`, source: DEEP_I18N_IMPORT },
    ]),

    ...HARVESTED.map((path) => ({
        rule: "miragon/no-inline-translate-text",
        path,
        source: INLINE_TEXT,
    })),
    {
        rule: "miragon/no-inline-translate-text",
        path: "libs/append-menu/src/adapter/in/method.ts",
        source: `declare const i18n: { translate(text: string): string };
export const label = (count: number): string => i18n.translate(\`\${count} elements\`);`,
    },
    {
        rule: "miragon/no-inline-translate-text",
        path: "libs/append-menu/src/adapter/in/constant.ts",
        source: `declare const translate: (text: string) => string;
const TEXTS = { append: "Append element" };
export const label = translate(TEXTS.append);`,
        allowed: true,
    },
    {
        rule: "miragon/no-inline-translate-text",
        path: "libs/append-menu/src/adapter/in/menu.spec.ts",
        source: INLINE_TEXT,
        allowed: true,
    },
    {
        rule: "miragon/no-inline-translate-text",
        path: "libs/properties-panel/src/provider/label.ts",
        source: INLINE_TEXT,
        allowed: true,
    },

    {
        rule: "typescript/no-floating-promises",
        path: "libs/shared/src/noFloatingPromises.ts",
        source: "declare function save(): Promise<void>;\nsave();\nexport {};",
    },
    {
        rule: "typescript/no-floating-promises",
        path: "libs/shared/src/knownSafeCalls.ts",
        source: `import { act } from "preact/test-utils";
import { test } from "node:test";
act(() => undefined);
test("runs", () => undefined);`,
        allowed: true,
    },
    {
        rule: "typescript/restrict-template-expressions",
        path: "libs/shared/src/restrictTemplate.ts",
        source: "export const text = (value: number[]): string => `${value}`;",
    },
    {
        rule: "typescript/restrict-template-expressions",
        path: "apps/vscode-plugin/src/uri.ts",
        source: `import type { Uri } from "vscode";
export const link = (uri: Uri): string => \`<link href="\${uri}" />\`;`,
        allowed: true,
    },
    ...["apps/bpmn-webview", "libs/shared"].map((workspace) => ({
        rule: "typescript/triple-slash-reference",
        path: `${workspace}/src/shim.ts`,
        source: SHIM_REFERENCE,
    })),
    ...["bpmn-diff", "bpmn-layout", "dmn-diff"].map((library) => ({
        rule: "typescript/triple-slash-reference",
        path: `libs/${library}/src/shim.ts`,
        source: SHIM_REFERENCE,
        allowed: true as const,
    })),
    {
        rule: "typescript/triple-slash-reference",
        path: "libs/bpmn-diff/src/typesReference.ts",
        source: '/// <reference types="node" />\nimport "node";',
    },
    {
        rule: "typescript/await-thenable",
        path: "libs/shared/src/awaitThenable.ts",
        source: AWAIT_VALUE,
    },
    ...[
        "packages/bpmn-modeler/src/composition/presets/designer.ts",
        "packages/bpmn-modeler/src/testing/presetPins.ts",
    ].map((path) => ({
        rule: "typescript/await-thenable",
        path,
        source: AWAIT_VALUE,
        allowed: true as const,
    })),
    {
        rule: "typescript/no-implied-eval",
        path: "libs/shared/src/noImpliedEval.ts",
        source: EVAL,
    },
    ...[
        "apps/vscode-plugin/src/shared/adapter/out/WebviewHtml.spec.ts",
        "libs/properties-panel/scripts/generate-icons.mjs",
    ].map((path) => ({
        rule: "typescript/no-implied-eval",
        path,
        source: EVAL,
        allowed: true as const,
    })),
    {
        rule: "unicorn/no-thenable",
        path: "libs/shared/src/noThenable.ts",
        source: THENABLE,
    },
    {
        rule: "unicorn/no-thenable",
        path: "libs/modeler-core/src/deployment/domain/deploymentTargetsSchema.spec.ts",
        source: THENABLE,
        allowed: true,
    },
    {
        rule: "typescript/no-meaningless-void-operator",
        path: "libs/shared/src/noMeaninglessVoid.ts",
        source: VOID_OF_VOID,
    },
    {
        rule: "typescript/no-misused-spread",
        path: "libs/shared/src/noMisusedSpread.ts",
        source: SPREAD_INSTANCE,
    },
    ...["bpmn-modeler", "dmn-modeler"].map((name) => ({
        rule: "typescript/no-meaningless-void-operator",
        path: `packages/${name}/src/publicApi.spec.ts`,
        source: VOID_OF_VOID,
        allowed: true as const,
    })),
    {
        rule: "typescript/no-floating-promises",
        path: "libs/shared/src/thenable.ts",
        source: `declare function show(): PromiseLike<void>;
show();
export {};`,
    },
    {
        rule: "no-unused-private-class-members",
        path: "libs/shared/src/noUnusedPrivate.ts",
        source: UNUSED_PRIVATE,
    },
    ...[
        "libs/modeler-core/src/diff/service/paneRefusal.ts",
        "packages/bpmn-modeler/src/bpmnlint/domain/lintTierMachine.ts",
        "packages/bpmn-modeler/src/composition/presets/bpmnModeler.ts",
        "packages/bpmn-modeler/src/composition/presets/bpmnDesigner.ts",
    ].map((path) => ({
        rule: "no-unused-private-class-members",
        path,
        source: UNUSED_PRIVATE,
        allowed: true as const,
    })),

    {
        rule: "no-control-regex",
        path: "libs/shared/src/noControlRegex.ts",
        source: CONTROL_REGEX,
    },
    {
        rule: "no-control-regex",
        path: "libs/modeler-core/src/presence/domain/design-iq-agents.ts",
        source: CONTROL_REGEX,
        allowed: true,
    },

    {
        rule: "unicorn/no-useless-spread",
        path: "libs/shared/src/noUselessSpread.ts",
        source: `export function drain(items: Set<number>): void {
    for (const item of [...items]) {
        items.delete(item);
    }
}`,
        allowed: true,
    },
    {
        rule: "typescript/unbound-method",
        path: "libs/shared/src/unboundMethod.ts",
        source: `declare function register(run: () => void): void;
export class Command {
    readonly name = "command";
    constructor() {
        register(this.run);
    }
    run(): string {
        return this.name;
    }
}`,
        allowed: true,
    },
];
