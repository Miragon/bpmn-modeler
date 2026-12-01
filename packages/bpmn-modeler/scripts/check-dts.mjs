// Acceptance-criterion 3 (issue #1376), mechanised: the published type surface
// must not leak the private webview↔host protocol. Fails the build if a
// rolled-up entry `.d.ts` names a protocol symbol (`HostApi`/`Query`/
// `Command`), references `@miragon/bpmn-modeler-shared`, or imports any private
// workspace lib name (those are inlined, so a surviving import means the d.ts
// roll-up leaked an un-bundled dependency the consumer cannot install).
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, resolve } from "node:path";
import ts from "typescript";

import { distName, PUBLISHED_ENTRIES } from "./publishedEntries.mjs";

const PACKAGE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const ENTRY_DTS = PUBLISHED_ENTRIES.map((subpath) => `${distName(subpath)}.d.ts`);

// Whole-word protocol type names + the private protocol package. The word gate
// also covers public diff jsdoc: a bare `Query`/`Command`/`HostApi` in a
// comment would trip it (d.ts jsdoc survives the roll-up).
const FORBIDDEN_CONTENT =
    /\bHostApi\b|\bQuery\b|\bCommand\b|@miragon\/bpmn-modeler-shared|@miragon\/bpmn-modeler-core/g;

// The kernel's surface, feature and DI slot types belong to `/kernel` and `/features/*`. A
// preset facade that names one in a public signature would publish it on the wrong entry, so
// a facade takes its surface through a module-private path instead. The names are read from
// the files that declare them, so a new one is covered. `coreServices.ts` is not listed: the
// root entry already publishes its `CoreModelerServices`.
const KERNEL_TYPE_SOURCES = [
    "src/kernel/port/bpmnSurface.ts",
    "src/kernel/domain/bpmnFeature.ts",
    "src/kernel/port/kernelServices.ts",
];

const EXPORTED_TYPE = /^export\s+(?:interface|type)\s+(\w+)/gm;

// Each entry's roll-up declares the kernel types again. An enum, or a class with a private member,
// compares nominally, so a feature from one entry would not fit another's surface.
const EXPORTED_CLASS_OR_ENUM =
    /^export\s+(?:default\s+)?(?:declare\s+)?(?:abstract\s+)?(?:const\s+)?(?:class|enum)\s+(\w+)/m;

function kernelTypeNames(sourcePath) {
    const source = readFileSync(sourcePath, "utf8");
    const classOrEnum = source.match(EXPORTED_CLASS_OR_ENUM);
    if (classOrEnum) {
        throw new Error(
            `${sourcePath} exports ${classOrEnum[1]} as a class or enum; ` +
                "a kernel type must be an interface or a type alias.",
        );
    }
    return [...source.matchAll(EXPORTED_TYPE)].map((match) => match[1]);
}

// `/kernel` and `/features/*` may change in a minor release (release-and-publishing.md), so every
// name they export carries `@experimental`, except one a semver entry exports too: that one is the
// semver entry's. The check reads the roll-up, because API Extractor drops a bare re-export's JSDoc.
function isExperimentalEntry(fileName) {
    return fileName === "kernel.d.ts" || fileName.startsWith("features/");
}

function declaredNames(statement) {
    if (ts.isVariableStatement(statement)) {
        return statement.declarationList.declarations
            .filter((declaration) => ts.isIdentifier(declaration.name))
            .map((declaration) => declaration.name.text);
    }
    return statement.name && ts.isIdentifier(statement.name) ? [statement.name.text] : [];
}

function isExported(statement) {
    return (ts.canHaveModifiers(statement) ? (ts.getModifiers(statement) ?? []) : []).some(
        (modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword,
    );
}

function isTaggedExperimental(statement) {
    return ts.getJSDocTags(statement).some((tag) => tag.tagName.text === "experimental");
}

// Each exported name and whether one of its declarations carries the tag: an overloaded
// function is documented on its first signature only.
function exportedNames(dts) {
    const source = ts.createSourceFile("entry.d.ts", dts, ts.ScriptTarget.Latest, true);
    const taggedLocals = new Map();
    const exported = new Map();
    const listedExports = [];
    for (const statement of source.statements) {
        if (ts.isExportDeclaration(statement)) {
            const clause = statement.exportClause;
            for (const element of clause && ts.isNamedExports(clause) ? clause.elements : []) {
                listedExports.push([
                    element.name.text,
                    (element.propertyName ?? element.name).text,
                ]);
            }
            continue;
        }
        for (const name of declaredNames(statement)) {
            const tagged = isTaggedExperimental(statement) || taggedLocals.get(name) === true;
            taggedLocals.set(name, tagged);
            if (isExported(statement)) exported.set(name, tagged);
        }
    }
    for (const [name, local] of listedExports) {
        exported.set(name, taggedLocals.get(local) === true);
    }
    return exported;
}

function untaggedExports(dts, semverNames) {
    return [...exportedNames(dts)]
        .filter(([name, tagged]) => !tagged && !semverNames.has(name))
        .map(([name]) => name);
}

// API Extractor renames a colliding declaration to `Name_2`.
function namedIn(dts, names) {
    return names.filter((name) => new RegExp(`\\b${name}(?:_\\d+)?\\b`).test(dts));
}

export function checkDts({
    packageRoot = PACKAGE_ROOT,
    distDir = resolve(packageRoot, "dist"),
    configPath = resolve(packageRoot, "inlined-libraries.json"),
    entries = ENTRY_DTS,
    kernelTypeSources = KERNEL_TYPE_SOURCES.map((source) => resolve(packageRoot, source)),
} = {}) {
    // Every inlined workspace lib is a private name — none may survive as an
    // import in the flattened d.ts. Deriving the list from the build config
    // keeps this gate from drifting when a lib is added (the hand-kept list
    // missed `@miragon/bpmn-modeler-layout`). The public npm `@miragon/*`
    // packages (`-i18n`, `bpmnlint-plugin-rules`, `create-append-c7`) are not
    // in the config and stay allowed.
    const privateLibs = JSON.parse(readFileSync(configPath, "utf8")).map((library) => library.name);

    const kernelTypes = kernelTypeSources.flatMap(kernelTypeNames);

    const semverNames = new Set(
        entries
            .filter((entry) => !isExperimentalEntry(entry))
            .flatMap((entry) => [...exportedNames(readEntry(distDir, entry)).keys()]),
    );

    for (const entry of entries) {
        const experimental = isExperimentalEntry(entry);
        checkEntry(distDir, entry, {
            privateLibs,
            kernelTypes: experimental ? [] : kernelTypes,
            semverNames: experimental ? semverNames : undefined,
        });
    }

    return { checkedEntries: entries.length, privateLibs: privateLibs.length };
}

function readEntry(distDir, fileName) {
    const dtsPath = resolve(distDir, fileName);
    try {
        return readFileSync(dtsPath, "utf8");
    } catch {
        throw new Error(`${dtsPath} not found — run the lib build first.`);
    }
}

function checkEntry(distDir, fileName, { privateLibs, kernelTypes, semverNames }) {
    const dts = readEntry(distDir, fileName);

    const failures = [];

    const contentHits = [...dts.matchAll(FORBIDDEN_CONTENT)].map((m) => m[0]);
    if (contentHits.length > 0) {
        failures.push(`leaked protocol symbols: ${[...new Set(contentHits)].join(", ")}`);
    }

    const leakedKernelTypes = namedIn(dts, kernelTypes);
    if (leakedKernelTypes.length > 0) {
        failures.push(`leaked kernel types: ${leakedKernelTypes.join(", ")}`);
    }

    const untagged = semverNames ? untaggedExports(dts, semverNames) : [];
    if (untagged.length > 0) {
        failures.push(`untagged experimental exports: ${untagged.join(", ")}`);
    }

    // Invalid-ambient guard: a function re-exported from a bundled lib can be
    // rolled up with its implementation *body* (api-extractor resolves the lib
    // via its `types: ./src/index.ts` source), producing `declare function …() {`
    // or `declare async function …` — both illegal in a `.d.ts`. Surface it
    // here rather than only when a downstream `tsc` chokes on the published file.
    if (
        /\bdeclare\s+async\s+function\b/.test(dts) ||
        /\bdeclare\s+function\b[^;{]*\)[^;]*\{/.test(dts)
    ) {
        failures.push(
            "invalid ambient declaration: a `declare function` carries a body " +
                "(surface it as a local wrapper so the dts plugin emits a clean signature)",
        );
    }

    for (const lib of privateLibs) {
        // Match only as a real module specifier — single/double quoted, never a
        // backtick (JSDoc wraps `@miragon/...` prose mentions in backticks, and
        // d.ts import specifiers are never template literals).
        const escaped = lib.replace(/[.*+?^${}()|[\]\\/-]/g, "\\$&");
        if (new RegExp(`["']${escaped}(/[^"']*)?["']`).test(dts)) {
            failures.push(`leaked private-lib import: ${lib}`);
        }
    }

    if (failures.length > 0) {
        throw new Error(`dist/${fileName} leaks private surface:\n  ` + failures.join("\n  "));
    }
}

function isMain() {
    return process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
}

if (isMain()) {
    try {
        const { checkedEntries, privateLibs } = checkDts();
        console.log(
            `check-dts: ${checkedEntries} entries are clean against ${privateLibs} private libs.`,
        );
    } catch (error) {
        console.error(`check-dts: ${error.message}`);
        process.exitCode = 1;
    }
}
