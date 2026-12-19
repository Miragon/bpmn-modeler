import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it, vi } from "vitest";

// The controllers import `vscode` for runtime objects used *inside* their
// methods, never at module load — so an empty mock lets us import their
// command-ID consts as the single source of truth. Same trick the service
// specs use (see BpmnModelerService.spec.ts).
vi.mock("vscode", () => ({}));

import {
    CHANGE_ENGINE_VERSION_CMD,
    CHANGE_LANGUAGE_CMD,
    COPY_SVG_CMD,
    LOGGING_CMD,
    MIGRATE_ALL_CMD,
    NEW_BPMN_MODEL_CMD,
    NEW_DMN_MODEL_CMD,
    NEW_FORM_MODEL_CMD,
    RELOAD_MODELER_CMD,
    FORMAT_DIAGRAM_CMD,
    BPMN_DIAGRAM_ACTIVE_WHEN,
    CLEANUP_DIAGRAM_CMD,
    GENERATE_ELEMENT_IDS_CMD,
    SAVE_SVG_CMD,
    TOGGLE_CMD,
    TOGGLE_LINTING_CMD,
    TOGGLE_AUTOMATIC_FORM_PREVIEW_CMD,
} from "./modeler/bpmn/adapter/in/CommandController";
import {
    DIAGRAM_HISTORY_KEY_WHEN,
    DOCUMENT_HISTORY_KEY_WHEN,
    REDO_IN_DIAGRAM_CMD,
    UNDO_IN_DIAGRAM_CMD,
} from "./modeler/bpmn/adapter/in/EditorHistoryController";
import { DOCUMENT_HISTORY_COMMANDS } from "./modeler/bpmn/domain/editorHistoryRoute";
import { BPMN_COMPARE, DMN_COMPARE } from "./diff/adapter/in/CompareController";
import { bpmnDiffFormat, dmnDiffFormat } from "./composition/diffFeature";
import { ELEMENT_XML_SCHEME } from "./diff/adapter/out/VsCodeElementXmlDiffView";
import {
    DEPLOY_CMD,
    DEPLOY_FILES_CMD,
    DEPLOYMENT_STATUS_MENU_CMD,
    DEPLOYMENT_VIEW_ID,
    SWITCH_TARGET_CMD,
    VERIFY_DEPLOYMENT_CMD,
} from "./deployment/adapter/in/DeploymentController";
import { ADD_ONS_VIEW_ID, REFRESH_ADD_ONS_CMD } from "./addOns/adapter/in/AddOnsViewProvider";
import { REVIEW_ADD_ONS_CMD } from "./addOns/adapter/in/ReviewAddOnsCommand";
import { OPEN_BPMN_MERGE_VIEW } from "./diff/adapter/in/MergeController";
import {
    MULTI_DIFF_SHOWS_DIAGRAMS_KEY,
    OPEN_DIAGRAM_DIFF_COMMAND,
} from "./diff/adapter/in/MultiDiffController";
import { ACCEPT_ELEMENT_XML_MERGE } from "./diff/adapter/in/ElementXmlMergeController";
import {
    MERGE_RESULT_SCHEME,
    MERGE_XML_SCHEME,
} from "./diff/adapter/out/VsCodeElementXmlMergeEditor";
import { MERGE_PANE_COMMAND_IDS } from "./diff/adapter/in/MergeKeyboardController";
import {
    MERGE_PANE_COMMAND_KEYS,
    MERGE_PANE_FOCUSED_KEY,
    MERGE_PANE_TARGETED_KEY,
} from "./diff/adapter/out/VsCodeMergePaneCommandKeys";
import { MERGE_SIDE_SCHEME } from "./diff/domain/documentRevision";
import { RESOLVE_IN_MERGE_VIEW_LABEL } from "@miragon/bpmn-modeler-core";
import { MERGE_PANE_COMMANDS } from "@miragon/bpmn-modeler-shared";
import {
    ADD_MARKETPLACE_CMD,
    REMOVE_MARKETPLACE_CMD,
    UPDATE_MARKETPLACES_CMD,
} from "./templateMarketplace/adapter/in/TemplateMarketplaceController";
import { OPEN_ALL_SCRIPT_TASKS_CMD } from "./scriptTask/adapter/in/ScriptTaskCommandController";
import { FOCUS_LINT_ELEMENT_CMD } from "./modeler/bpmn/adapter/in/FocusLintElementController";
import {
    APPLY_ELEMENT_IDS_CMD,
    DISCARD_ELEMENT_IDS_CMD,
    REVEAL_ELEMENT_ID_ROW_CMD,
} from "./modeler/bpmn/adapter/in/ElementIdReviewController";
import { ELEMENT_ID_REVIEW_VIEW } from "./modeler/bpmn/adapter/out/VsCodeElementIdReview";
import {
    NEW_ELEMENT_TEMPLATE_CMD,
    OPEN_ELEMENT_TEMPLATE_EDITOR_CMD,
    TOGGLE_ELEMENT_TEMPLATE_JSON_CMD,
} from "./modeler/elementTemplate/adapter/in/ElementTemplateEditorController";
import {
    FORM_INPUT_VALUES_SCHEME,
    FORM_OUTPUT_VALUES_SCHEME,
    TOGGLE_FORM_INPUT_VALUES_CMD,
    TOGGLE_FORM_OUTPUT_VALUES_CMD,
} from "./modeler/form/adapter/in/FormValuesController";
import {
    BPMN_VIEW_TYPE,
    DEFAULT_MODELER_SETTINGS,
    DMN_VIEW_TYPE,
    ELEMENT_TEMPLATE_EDITOR_VIEW_TYPE,
    FORM_VIEW_TYPE,
    MARKETPLACE_PROVIDERS,
    ModelerSettingsSnapshot,
    parseSetting,
    SettingKey,
    settingKeyOf,
} from "@miragon/bpmn-modeler-core";
import { InMemorySettings } from "@miragon/bpmn-modeler-core/testing";
import { supportedModelerLanguages } from "@miragon/bpmn-modeler-i18n-extras";
import {
    COLOR_THEMES,
    ELEMENT_TEMPLATE_FOLDER_NAME,
    ELEMENT_TEMPLATE_SCHEMA_URL,
    SURFACE_MODES,
} from "@miragon/bpmn-modeler-types";
import { MODELER_SETTINGS_SECTION } from "./shared/domain/modelerSettingsSection";

const SRC_DIR = __dirname;

// The shipped manifest, parsed once. Drift between it and the code below is a
// runtime "command not found" / silent-`undefined`-setting bug invisible to the
// rest of the unit suite, which mocks `vscode` away entirely.
const manifest = JSON.parse(
    readFileSync(resolve(__dirname, "../package.json"), "utf-8"),
) as Manifest;

interface Manifest {
    activationEvents: string[];
    contributes: {
        commands: { command: string; title: string; category?: string }[];
        keybindings: { command: string; key: string; mac?: string; when?: string }[];
        menus: Record<string, { command: string; when?: string; group?: string }[]>;
        viewsContainers: Record<string, { id: string; title: string; icon: string }[]>;
        views: Record<string, { type?: string; id: string; name: string; when?: string }[]>;
        customEditors: {
            viewType: string;
            priority: string | { textEditor: string; diffEditor?: string };
            selector: { filenamePattern: string }[];
        }[];
        configurationDefaults: Record<string, Record<string, unknown>>;
        jsonValidation: { fileMatch: string | string[]; url: string }[];
        configuration: {
            properties: Record<
                string,
                {
                    default?: unknown;
                    type?: string;
                    scope?: string;
                    enum?: string[];
                    enumItemLabels?: string[];
                    maxItems?: number;
                    items?: {
                        oneOf?: {
                            type?: string;
                            properties?: Record<string, { enum?: string[] }>;
                        }[];
                    };
                }
            >;
        };
    };
}

/** All command IDs the code actually registers, sourced from the controllers. */
const CODE_COMMAND_IDS = [
    UNDO_IN_DIAGRAM_CMD,
    REDO_IN_DIAGRAM_CMD,
    TOGGLE_CMD,
    LOGGING_CMD,
    COPY_SVG_CMD,
    SAVE_SVG_CMD,
    OPEN_ALL_SCRIPT_TASKS_CMD,
    CHANGE_ENGINE_VERSION_CMD,
    MIGRATE_ALL_CMD,
    CHANGE_LANGUAGE_CMD,
    TOGGLE_LINTING_CMD,
    TOGGLE_AUTOMATIC_FORM_PREVIEW_CMD,
    NEW_BPMN_MODEL_CMD,
    NEW_DMN_MODEL_CMD,
    NEW_FORM_MODEL_CMD,
    RELOAD_MODELER_CMD,
    FORMAT_DIAGRAM_CMD,
    CLEANUP_DIAGRAM_CMD,
    GENERATE_ELEMENT_IDS_CMD,
    APPLY_ELEMENT_IDS_CMD,
    DISCARD_ELEMENT_IDS_CMD,
    REVEAL_ELEMENT_ID_ROW_CMD,
    BPMN_COMPARE.selectForCompare,
    BPMN_COMPARE.compareWithSelected,
    BPMN_COMPARE.compareSelected,
    DMN_COMPARE.selectForCompare,
    DMN_COMPARE.compareWithSelected,
    DMN_COMPARE.compareSelected,
    DEPLOY_CMD,
    SWITCH_TARGET_CMD,
    DEPLOY_FILES_CMD,
    VERIFY_DEPLOYMENT_CMD,
    DEPLOYMENT_STATUS_MENU_CMD,
    ADD_MARKETPLACE_CMD,
    UPDATE_MARKETPLACES_CMD,
    REMOVE_MARKETPLACE_CMD,
    FOCUS_LINT_ELEMENT_CMD,
    TOGGLE_FORM_INPUT_VALUES_CMD,
    TOGGLE_FORM_OUTPUT_VALUES_CMD,
    OPEN_ELEMENT_TEMPLATE_EDITOR_CMD,
    TOGGLE_ELEMENT_TEMPLATE_JSON_CMD,
    NEW_ELEMENT_TEMPLATE_CMD,
    REFRESH_ADD_ONS_CMD,
    REVIEW_ADD_ONS_CMD,
    OPEN_BPMN_MERGE_VIEW,
    OPEN_DIAGRAM_DIFF_COMMAND,
    ACCEPT_ELEMENT_XML_MERGE,
    ...Object.values(MERGE_PANE_COMMAND_IDS),
];

const LEGACY_NAMESPACE = ["miragon", "camundaModeler"].join("."); // built so this file is not its own false positive

/** Recursively collects production `.ts` files under `src` (excludes specs). */
function productionSourceFiles(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const full = resolve(dir, entry.name);
        if (entry.isDirectory()) {
            return productionSourceFiles(full);
        }
        const isTs = entry.name.endsWith(".ts");
        const isTest = entry.name.endsWith(".spec.ts") || entry.name.endsWith(".test.ts");
        return isTs && !isTest ? [full] : [];
    });
}

describe("package.json ↔ code contract", () => {
    it("contributes automatic form preview as an application preference and native command", () => {
        expect(
            manifest.contributes.configuration.properties[
                "miragon.bpmnModeler.formPreview.automatic"
            ],
        ).toMatchObject({
            type: "boolean",
            default: true,
            scope: "application",
        });
        expect(
            manifest.contributes.commands.find(
                ({ command }) => command === TOGGLE_AUTOMATIC_FORM_PREVIEW_CMD,
            ),
        ).toMatchObject({
            title: "Toggle Automatic Form Preview",
            category: "Miragon BPMN Modeler",
        });
    });
    // Only where the Element IDs panel can take the review: VS Code 1.80 on.
    it("offers Generate IDs from Names in the palette and the BPMN editor's title overflow, without a key", () => {
        expect(
            manifest.contributes.commands.find(
                ({ command }) => command === GENERATE_ELEMENT_IDS_CMD,
            ),
        ).toMatchObject({ title: "Generate IDs from Names", category: "Miragon BPMN Modeler" });
        expect(manifest.contributes.menus.commandPalette).toContainEqual({
            command: GENERATE_ELEMENT_IDS_CMD,
            when: `${BPMN_DIAGRAM_ACTIVE_WHEN} && bpmn-modeler.elementIdReviewAvailable`,
        });
        const titleEntry = manifest.contributes.menus["editor/title"].find(
            ({ command }) => command === GENERATE_ELEMENT_IDS_CMD,
        );
        expect(titleEntry).toEqual({
            command: GENERATE_ELEMENT_IDS_CMD,
            group: "1_modeler",
            when: `activeWebviewPanelId == '${BPMN_VIEW_TYPE}' && bpmn-modeler.elementIdReviewAvailable`,
        });
        expect(
            manifest.contributes.keybindings.filter(
                ({ command }) => command === GENERATE_ELEMENT_IDS_CMD,
            ),
        ).toEqual([]);
    });

    // In a text tab beside a hidden diagram, Shift+Alt+F must not reach the diagram.
    it("binds Shift+Alt+F to Format Diagram only while a BPMN tab is the active editor", () => {
        expect(
            manifest.contributes.keybindings.filter(
                ({ command }) => command === FORMAT_DIAGRAM_CMD,
            ),
        ).toEqual([
            { command: FORMAT_DIAGRAM_CMD, key: "shift+alt+f", when: BPMN_DIAGRAM_ACTIVE_WHEN },
        ]);
    });

    it("names the active BPMN diagram once for the page commands", () => {
        expect(BPMN_DIAGRAM_ACTIVE_WHEN).toBe(`activeCustomEditorId == '${BPMN_VIEW_TYPE}'`);
    });

    // They act on the shown diagram and refuse any other tab, so the palette leaves them out there.
    it.each([
        FORMAT_DIAGRAM_CMD,
        CLEANUP_DIAGRAM_CMD,
        COPY_SVG_CMD,
        SAVE_SVG_CMD,
        OPEN_ALL_SCRIPT_TASKS_CMD,
    ])("offers %s in the palette only while a BPMN diagram is active", (command) => {
        expect(
            manifest.contributes.menus.commandPalette.filter((entry) => entry.command === command),
        ).toEqual([{ command, when: BPMN_DIAGRAM_ACTIVE_WHEN }]);
    });

    // Its use is right after editing a template, often in a text tab beside the diagram it reloads.
    it("offers Reload Modeler in the palette while any modeler tab is open", () => {
        expect(
            manifest.contributes.menus.commandPalette.filter(
                (entry) => entry.command === RELOAD_MODELER_CMD,
            ),
        ).toEqual([{ command: RELOAD_MODELER_CMD, when: "bpmn-modeler.openCustomEditors > 0" }]);
    });

    // VS Code's own undo of the shared document would take back a co-writer's change.
    it("binds Ctrl+Z, Ctrl+Shift+Z and Ctrl+Y in the BPMN editor to its own history, and offers both in the palette", () => {
        const historyKeys = manifest.contributes.keybindings.filter(({ command }) =>
            [UNDO_IN_DIAGRAM_CMD, REDO_IN_DIAGRAM_CMD].includes(command),
        );
        expect(historyKeys).toEqual([
            {
                command: UNDO_IN_DIAGRAM_CMD,
                key: "ctrl+z",
                mac: "cmd+z",
                when: DIAGRAM_HISTORY_KEY_WHEN,
            },
            {
                command: REDO_IN_DIAGRAM_CMD,
                key: "ctrl+shift+z",
                mac: "cmd+shift+z",
                when: DIAGRAM_HISTORY_KEY_WHEN,
            },
            {
                command: REDO_IN_DIAGRAM_CMD,
                key: "ctrl+y",
                mac: "cmd+y",
                when: DIAGRAM_HISTORY_KEY_WHEN,
            },
        ]);
        // No editor-area focus key: VS Code's undo reads none, and the desktop app has no editorAreaFocus.
        const activeTabOutsideText = `${BPMN_DIAGRAM_ACTIVE_WHEN} && !inputFocus && !terminalFocus`;
        expect(DIAGRAM_HISTORY_KEY_WHEN).toBe(
            `${activeTabOutsideText} && !filesExplorerFocus || ${activeTabOutsideText} && !config.explorer.enableUndo`,
        );
        for (const [command, title] of [
            [UNDO_IN_DIAGRAM_CMD, "Undo in Diagram"],
            [REDO_IN_DIAGRAM_CMD, "Redo in Diagram"],
        ]) {
            expect(
                manifest.contributes.commands.find((entry) => entry.command === command),
            ).toEqual({
                command,
                title,
                category: "Miragon BPMN Modeler",
            });
            expect(manifest.contributes.menus.commandPalette).toContainEqual({
                command,
                when: BPMN_DIAGRAM_ACTIVE_WHEN,
            });
        }
    });

    // While a BPMN tab is active the extension holds the built-in `undo` and `redo`, which the keys would reach.
    it("binds the undo keys of a text input and the Explorer beside a BPMN tab to VS Code's own undo", () => {
        const documentKeys = manifest.contributes.keybindings.filter(({ command }) =>
            Object.values(DOCUMENT_HISTORY_COMMANDS).includes(command),
        );
        expect(documentKeys).toEqual([
            {
                command: DOCUMENT_HISTORY_COMMANDS.undo,
                key: "ctrl+z",
                mac: "cmd+z",
                when: DOCUMENT_HISTORY_KEY_WHEN,
            },
            {
                command: DOCUMENT_HISTORY_COMMANDS.redo,
                key: "ctrl+shift+z",
                mac: "cmd+shift+z",
                when: DOCUMENT_HISTORY_KEY_WHEN,
            },
            {
                command: DOCUMENT_HISTORY_COMMANDS.redo,
                key: "ctrl+y",
                mac: "cmd+y",
                when: DOCUMENT_HISTORY_KEY_WHEN,
            },
        ]);
        expect(DOCUMENT_HISTORY_KEY_WHEN).toBe(
            `${BPMN_DIAGRAM_ACTIVE_WHEN} && inputFocus && !terminalFocus || ${BPMN_DIAGRAM_ACTIVE_WHEN} && filesExplorerFocus && config.explorer.enableUndo`,
        );
        // A contributed `undo` would show a second "Undo" in the palette.
        for (const builtIn of ["undo", "redo"]) {
            expect(
                manifest.contributes.keybindings.filter(({ command }) => command === builtIn),
            ).toEqual([]);
            expect(
                manifest.contributes.commands.filter(({ command }) => command === builtIn),
            ).toEqual([]);
        }
    });

    // A tab beside Problems and Output, there only while a review is open.
    it("shows the element ID review in its own Panel tab while a review is open", () => {
        expect(manifest.contributes.viewsContainers.panel).toEqual([
            { id: "bpmn-modeler-element-ids", title: "Element IDs", icon: "./icons/komet.svg" },
        ]);
        expect(manifest.contributes.views["bpmn-modeler-element-ids"]).toEqual([
            {
                id: ELEMENT_ID_REVIEW_VIEW,
                name: "Element IDs",
                when: "bpmn-modeler.elementIdReviewOpen",
            },
        ]);
    });

    it("offers Apply and Discard in the review's title bar and the palette while it is open", () => {
        expect(manifest.contributes.menus["view/title"]).toEqual(
            expect.arrayContaining([
                {
                    command: APPLY_ELEMENT_IDS_CMD,
                    when: `view == ${ELEMENT_ID_REVIEW_VIEW} && bpmn-modeler.elementIdReviewCanApply`,
                    group: "navigation@1",
                },
                {
                    command: DISCARD_ELEMENT_IDS_CMD,
                    when: `view == ${ELEMENT_ID_REVIEW_VIEW}`,
                    group: "navigation@2",
                },
            ]),
        );
        expect(manifest.contributes.menus.commandPalette).toEqual(
            expect.arrayContaining([
                { command: APPLY_ELEMENT_IDS_CMD, when: "bpmn-modeler.elementIdReviewCanApply" },
                { command: DISCARD_ELEMENT_IDS_CMD, when: "bpmn-modeler.elementIdReviewOpen" },
                { command: REVEAL_ELEMENT_ID_ROW_CMD, when: "false" },
            ]),
        );
    });

    // No `scope`: a workspace can share whether its IDs follow names. The spelling has no
    // setting: it comes from the lint rule `@miragon/rules/element-id-naming`.
    it("lets a workspace choose whether generated IDs follow names", () => {
        const { properties } = manifest.contributes.configuration;

        expect(properties[`${MODELER_SETTINGS_SECTION}.elementIds.followName`]).toMatchObject({
            type: "boolean",
            default: false,
        });
        expect(
            properties[`${MODELER_SETTINGS_SECTION}.elementIds.followName`].scope,
        ).toBeUndefined();
        expect(properties[`${MODELER_SETTINGS_SECTION}.elementIds.style`]).toBeUndefined();
    });

    it("activates to clean up restored form values documents", () => {
        expect(manifest.activationEvents).toEqual(
            expect.arrayContaining([
                `onFileSystem:${FORM_INPUT_VALUES_SCHEME}`,
                `onFileSystem:${FORM_OUTPUT_VALUES_SCHEME}`,
            ]),
        );
    });

    it("activates to end restored merge panes", () => {
        expect(manifest.activationEvents).toContain(`onFileSystem:${MERGE_SIDE_SCHEME}`);
    });

    it("offers Resolve in BPMN Merge View on Merge Changes rows while a BPMN conflict can be resolved", () => {
        expect(
            manifest.contributes.commands.find(({ command }) => command === OPEN_BPMN_MERGE_VIEW),
        ).toMatchObject({
            title: RESOLVE_IN_MERGE_VIEW_LABEL,
            category: "Miragon BPMN Modeler",
            icon: "$(git-merge)",
        });
        // A row's `resourceExtname` is the active editor's, so no row can be told apart.
        expect(manifest.contributes.menus["scm/resourceState/context"]).toEqual([
            {
                command: OPEN_BPMN_MERGE_VIEW,
                group: "navigation",
                when: "scmProvider == git && scmResourceGroup == merge && bpmn-modeler.hasResolvableBpmnConflicts && config.git.enabled && !git.missing",
            },
        ]);
    });

    // The row's context key is set only by the running extension, and no editor,
    // view or command of it may have run in a freshly opened window.
    it("activates in a workspace with a BPMN file, so a Merge Changes row offers the merge view before any editor opened", () => {
        expect(manifest.activationEvents).toContain("workspaceContains:**/*.bpmn");
    });

    it("offers Open Diagram Diff in a multi diff editor's title while it compares a diagram, gated on the key the controller sets", () => {
        const multiDiff = "activeEditor == multiDiffEditor";

        expect(manifest.contributes.menus["editor/title"]).toContainEqual({
            command: OPEN_DIAGRAM_DIFF_COMMAND,
            group: "navigation",
            when: `${multiDiff} && ${MULTI_DIFF_SHOWS_DIAGRAMS_KEY}`,
        });
        expect(manifest.contributes.menus.commandPalette).toContainEqual({
            command: OPEN_DIAGRAM_DIFF_COMMAND,
            when: multiDiff,
        });
    });

    it("offers Resolve in BPMN Merge View in the editor title and the palette for a resolvable file only", () => {
        const when = "resource in bpmn-modeler.resolvableBpmnConflicts";

        expect(manifest.contributes.menus["editor/title"]).toContainEqual({
            command: OPEN_BPMN_MERGE_VIEW,
            group: "navigation",
            when,
        });
        expect(manifest.contributes.menus.commandPalette).toContainEqual({
            command: OPEN_BPMN_MERGE_VIEW,
            when,
        });
    });

    it("offers each merge pane command by its key while a merge pane has the focus, and in the palette while one is the target, gated on the key the adapter sets for it", () => {
        for (const command of MERGE_PANE_COMMANDS) {
            const id = MERGE_PANE_COMMAND_IDS[command];
            const commandKey = MERGE_PANE_COMMAND_KEYS[command];
            expect(
                manifest.contributes.commands.find((entry) => entry.command === id),
            ).toMatchObject({ category: "Miragon BPMN Modeler" });
            expect(
                manifest.contributes.keybindings
                    .filter((entry) => entry.command === id)
                    .map(({ when }) => when),
            ).toStrictEqual([`${MERGE_PANE_FOCUSED_KEY} && ${commandKey}`]);
            expect(
                manifest.contributes.menus.commandPalette.filter((entry) => entry.command === id),
            ).toStrictEqual([{ command: id, when: `${MERGE_PANE_TARGETED_KEY} && ${commandKey}` }]);
        }
    });

    // Alt+F5 is the compare editor's next change; each Ctrl+K chord's second key no default binding uses.
    it("binds the merge panes' keys as the ADR records them", () => {
        const keys = Object.fromEntries(
            manifest.contributes.keybindings
                .filter(({ command }) => command.startsWith("bpmn-modeler.merge"))
                .map(({ command, key, mac }) => [command, mac ? `${key} | ${mac}` : key]),
        );

        expect(keys).toStrictEqual({
            [MERGE_PANE_COMMAND_IDS.keep]: "ctrl+k k | cmd+k k",
            [MERGE_PANE_COMMAND_IDS.keepInside]: "ctrl+k shift+k | cmd+k shift+k",
            [MERGE_PANE_COMMAND_IDS.leaveOut]: "ctrl+k l | cmd+k l",
            [MERGE_PANE_COMMAND_IDS.keepRemovedWith]: "ctrl+k shift+f | cmd+k shift+f",
            [MERGE_PANE_COMMAND_IDS.mergeXml]: "ctrl+k x | cmd+k x",
            [MERGE_PANE_COMMAND_IDS.undo]: "ctrl+k backspace | cmd+k backspace",
            [MERGE_PANE_COMMAND_IDS.next]: "alt+f5",
            [MERGE_PANE_COMMAND_IDS.previous]: "shift+alt+f5",
            [MERGE_PANE_COMMAND_IDS.build]: "ctrl+k b | cmd+k b",
        });
    });

    it("never filters a Source Control row by its extension nor puts an icon on every row", () => {
        const rows = manifest.contributes.menus["scm/resourceState/context"] ?? [];

        expect(rows.filter((entry) => entry.when?.includes("resourceExtname"))).toEqual([]);
        expect(rows.filter((entry) => entry.group === "inline")).toEqual([]);
    });

    it("activates to close restored element XML diffs", () => {
        expect(manifest.activationEvents).toContain(`onFileSystem:${ELEMENT_XML_SCHEME}`);
    });

    it("activates to close restored element XML merges", () => {
        expect(manifest.activationEvents).toEqual(
            expect.arrayContaining([
                `onFileSystem:${MERGE_XML_SCHEME}`,
                `onFileSystem:${MERGE_RESULT_SCHEME}`,
            ]),
        );
    });

    it("offers accepting an element XML merge in its editor's title only", () => {
        expect(manifest.contributes.menus["editor/title"]).toEqual(
            expect.arrayContaining([
                {
                    command: ACCEPT_ELEMENT_XML_MERGE,
                    group: "navigation",
                    when: `resourceScheme == ${MERGE_RESULT_SCHEME}`,
                },
            ]),
        );
        expect(manifest.contributes.menus.commandPalette).toEqual(
            expect.arrayContaining([{ command: ACCEPT_ELEMENT_XML_MERGE, when: "false" }]),
        );
    });

    // The preview opens on its own only once the extension runs. A glob cannot read the
    // configured config folder, so this wakes it for any template folder.
    it("activates where element templates live", () => {
        expect(manifest.activationEvents).toContain(
            `workspaceContains:**/${ELEMENT_TEMPLATE_FOLDER_NAME}/**/*.json`,
        );
    });

    it("declares exactly the commands the controllers register", () => {
        const declared = manifest.contributes.commands.map((c) => c.command);

        expect(new Set(declared)).toEqual(new Set(CODE_COMMAND_IDS));
    });

    it("references only declared commands and VS Code's own undo from menus and keybindings", () => {
        const declared = new Set([
            ...manifest.contributes.commands.map((c) => c.command),
            ...Object.values(DOCUMENT_HISTORY_COMMANDS),
        ]);

        const referenced = [
            ...manifest.contributes.keybindings.map((k) => k.command),
            ...Object.values(manifest.contributes.menus).flatMap((entries) =>
                entries.map((e) => e.command),
            ),
        ];

        const undeclared = referenced.filter((command) => !declared.has(command));
        expect(undeclared).toEqual([]);
    });

    // Add-ons comes first: Deploy's container shows only while an editor is open, so it would push Add-ons around.
    it("gives Add-ons and Deploy each their own container, titled as their one view", () => {
        expect(manifest.contributes.viewsContainers.activitybar).toEqual([
            { id: "bpmn-modeler-add-ons", title: "Add-ons", icon: "./icons/puzzle.svg" },
            { id: "bpmn-modeler-deploy", title: "Deploy", icon: "$(rocket)" },
        ]);
        expect(manifest.contributes.views["bpmn-modeler-add-ons"]).toEqual([
            {
                type: "webview",
                id: ADD_ONS_VIEW_ID,
                name: "Add-ons",
                when: "workspaceFolderCount > 0",
            },
        ]);
        expect(manifest.contributes.views["bpmn-modeler-deploy"]).toEqual([
            {
                type: "webview",
                id: DEPLOYMENT_VIEW_ID,
                name: "Deploy",
                when: "bpmn-modeler.openCustomEditors > 0",
            },
        ]);
    });

    // VS Code and Theia draw an activity bar icon as a mask, so only its outline counts.
    it("draws the Add-ons icon as an outline in the host's colour", () => {
        const icon = readFileSync(resolve(__dirname, "../icons/puzzle.svg"), "utf-8");

        expect(icon).toContain('stroke="currentColor"');
        expect(icon).toContain('fill="none"');
    });

    it("offers the refresh in the Add-ons view's title bar and while a folder is open", () => {
        expect(
            manifest.contributes.commands.find(({ command }) => command === REFRESH_ADD_ONS_CMD),
        ).toMatchObject({ title: "Refresh Add-ons", category: "Miragon BPMN Modeler" });
        expect(manifest.contributes.menus["view/title"]).toContainEqual({
            command: REFRESH_ADD_ONS_CMD,
            when: `view == ${ADD_ONS_VIEW_ID}`,
            group: "navigation",
        });
        expect(manifest.contributes.menus.commandPalette).toContainEqual({
            command: REFRESH_ADD_ONS_CMD,
            when: "workspaceFolderCount > 0",
        });
    });

    // The view exists only while a folder is open, so the command is offered only then.
    it("offers Review Add-ons in the palette while a folder is open", () => {
        expect(
            manifest.contributes.commands.find(({ command }) => command === REVIEW_ADD_ONS_CMD),
        ).toMatchObject({ title: "Review Add-ons", category: "Miragon BPMN Modeler" });
        expect(manifest.contributes.menus.commandPalette).toContainEqual({
            command: REVIEW_ADD_ONS_CMD,
            when: "workspaceFolderCount > 0",
        });
        expect(
            manifest.contributes.menus["view/title"].map(({ command }) => command),
        ).not.toContain(REVIEW_ADD_ONS_CMD);
    });

    it("declares exactly the custom-editor viewTypes the code uses", () => {
        const declared = manifest.contributes.customEditors.map((e) => e.viewType);

        expect(new Set(declared)).toEqual(
            new Set([
                BPMN_VIEW_TYPE,
                DMN_VIEW_TYPE,
                FORM_VIEW_TYPE,
                ELEMENT_TEMPLATE_EDITOR_VIEW_TYPE,
            ]),
        );
    });

    // VS Code downloads a schema only from a trusted domain or a URL an extension contributes.
    // No `fileMatch`, because a template's folder does not tell C7 from C8; its `$schema` does.
    it("trusts exactly the template schemas without assigning them to any file", () => {
        const unassigned = manifest.contributes.jsonValidation.filter(
            ({ fileMatch }) => fileMatch.length === 0,
        );

        expect(new Set(unassigned)).toEqual(
            new Set(
                Object.values(ELEMENT_TEMPLATE_SCHEMA_URL).map((url) => ({ fileMatch: [], url })),
            ),
        );
    });

    it("opens element templates in the template editor and leaves other JSON alone", () => {
        expect(manifest.contributes.customEditors).toContainEqual(
            expect.objectContaining({
                viewType: ELEMENT_TEMPLATE_EDITOR_VIEW_TYPE,
                priority: "option",
                selector: [{ filenamePattern: "*.json" }],
            }),
        );
        // A glob cannot read the configured config folder, so this opens any template folder.
        expect(
            manifest.contributes.configurationDefaults["workbench.editorAssociations"][
                `**/${ELEMENT_TEMPLATE_FOLDER_NAME}/**/*.json`
            ],
        ).toBe(ELEMENT_TEMPLATE_EDITOR_VIEW_TYPE);
        // A `when` clause cannot read the config folder, so it leaves the rule to the context key.
        expect(manifest.contributes.menus["editor/title"]).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    command: OPEN_ELEMENT_TEMPLATE_EDITOR_CMD,
                    when: "resourceExtname =~ /^\\.json$/i && !activeCustomEditorId && !bpmn-modeler.templateEditorShowsFile && bpmn-modeler.isElementTemplate",
                }),
                expect.objectContaining({
                    command: TOGGLE_ELEMENT_TEMPLATE_JSON_CMD,
                    when: `activeWebviewPanelId == '${ELEMENT_TEMPLATE_EDITOR_VIEW_TYPE}'`,
                }),
            ]),
        );
    });

    it("offers every new model in the New File menu", () => {
        expect(manifest.contributes.menus["file/newFile"].map((entry) => entry.command)).toEqual([
            NEW_BPMN_MODEL_CMD,
            NEW_DMN_MODEL_CMD,
            NEW_FORM_MODEL_CMD,
            NEW_ELEMENT_TEMPLATE_CMD,
        ]);
    });

    it("associates forms with JSON validation and the visual editor", () => {
        expect(manifest.contributes.customEditors).toContainEqual(
            expect.objectContaining({
                viewType: FORM_VIEW_TYPE,
                priority: "default",
                selector: [{ filenamePattern: "*.form" }],
            }),
        );
        expect(manifest.contributes.configurationDefaults["files.associations"]["*.form"]).toBe(
            "json",
        );
        expect(
            manifest.contributes.configurationDefaults["workbench.editorAssociations"]["*.form"],
        ).toBe(FORM_VIEW_TYPE);
        expect(manifest.contributes.jsonValidation).toContainEqual({
            fileMatch: "**/*.form",
            url: "./schemas/form.schema.json",
        });
    });

    it.each([BPMN_VIEW_TYPE, DMN_VIEW_TYPE])(
        "opts the %s editor into diffs explicitly",
        (viewType) => {
            // Since VS Code 1.129 a custom editor is excluded from `vscode.diff`
            // unless `priority.diffEditor` opts in; the string form silently drops
            // the visual diff back to the text diff.
            const editor = manifest.contributes.customEditors.find((e) => e.viewType === viewType);

            expect(editor?.priority).toEqual({ textEditor: "default", diffEditor: "default" });
        },
    );

    // The formats' services are never called here; only their extension is read.
    it.each([
        { commands: BPMN_COMPARE, extension: bpmnDiffFormat({} as never).extension },
        { commands: DMN_COMPARE, extension: dmnDiffFormat({} as never).extension },
    ])(
        "offers the $commands.label compare commands only in the Explorer, on $extension files",
        ({ commands, extension }) => {
            const explorer = manifest.contributes.menus["explorer/context"] ?? [];
            const palette = manifest.contributes.menus.commandPalette ?? [];
            const ids = [
                commands.selectForCompare,
                commands.compareWithSelected,
                commands.compareSelected,
            ];

            for (const id of ids) {
                expect(palette).toContainEqual({ command: id, when: "false" });
                expect(explorer.find((entry) => entry.command === id)?.when).toContain(
                    `resourceExtname == ${extension}`,
                );
                expect(manifest.contributes.commands.find((c) => c.command === id)?.title).toMatch(
                    new RegExp(`\\(${commands.label}\\)$`),
                );
            }
        },
    );

    const declaredKeys = Object.keys(manifest.contributes.configuration.properties)
        .filter((key) => key.startsWith(`${MODELER_SETTINGS_SECTION}.`))
        .map((key) => key.slice(MODELER_SETTINGS_SECTION.length + 1));

    it("reads, writes and watches every VS Code setting only in modelerConfiguration.ts", () => {
        // Its keys are typed `SettingKey`, so the manifest row below covers every key asked;
        // a VS Code setting it reads is named there in full.
        const modelerConfigurationFile = resolve(
            SRC_DIR,
            "shared/adapter/out/modelerConfiguration.ts",
        );
        const offenders = productionSourceFiles(SRC_DIR).filter(
            (file) =>
                file !== modelerConfigurationFile &&
                /\b(?:getConfiguration|affectsConfiguration|onDidChangeConfiguration)\(/.test(
                    readFileSync(file, "utf-8"),
                ),
        );

        expect(offenders).toEqual([]);
    });

    it("names settings by exactly the keys the manifest declares", () => {
        // A `Record` literal makes the compiler hold this list to the SettingKey union.
        const settingKeys: Record<SettingKey, true> = {
            "alignToOrigin": true,
            "showTransactionBoundaries": true,
            "configFolder": true,
            "persistCodeLinkMap": true,
            "c8ApiVersion": true,
            "colorTheme": true,
            "defaultMode": true,
            "favouriteBpmnElements": true,
            "language": true,
            "scripting.spin": true,
            "marketplaces": true,
            "linting.enabled": true,
            "formPreview.automatic": true,
            "elementIds.followName": true,
        };

        expect(new Set(Object.keys(settingKeys))).toEqual(new Set(declaredKeys));
    });

    it("gives the core and its in-memory settings the defaults the manifest declares", () => {
        // `scripting.spin` → `scriptingSpin`, by the core's own key map.
        const snapshotKeyOf = new Map<string, string>(
            (Object.keys(DEFAULT_MODELER_SETTINGS) as (keyof ModelerSettingsSnapshot)[]).map(
                (key) => [settingKeyOf(key), key],
            ),
        );
        const manifestDefaults = Object.fromEntries(
            Object.entries(manifest.contributes.configuration.properties)
                .filter(([key]) => key.startsWith(`${MODELER_SETTINGS_SECTION}.`))
                .map(([key, property]) => [
                    snapshotKeyOf.get(key.slice(MODELER_SETTINGS_SECTION.length + 1)) ?? key,
                    property.default,
                ]),
        );

        expect(DEFAULT_MODELER_SETTINGS).toEqual(manifestDefaults);
        expect(new InMemorySettings().values).toEqual(manifestDefaults);
    });

    it.each(
        (["colorTheme", "defaultMode"] as const).flatMap((key) =>
            (
                manifest.contributes.configuration.properties[
                    `${MODELER_SETTINGS_SECTION}.${settingKeyOf(key)}`
                ].enum ?? []
            ).map((value) => ({ key, value })),
        ),
    )("reads the $key $value the manifest offers as itself", ({ key, value }) => {
        expect(parseSetting(key, value)).toBe(value);
    });

    it.each<{ key: keyof ModelerSettingsSnapshot; accepted: readonly string[] }>([
        { key: "colorTheme", accepted: COLOR_THEMES },
        { key: "defaultMode", accepted: SURFACE_MODES },
    ])(
        "offers exactly the $key values the core accepts, each with a label",
        ({ key, accepted }) => {
            const { enum: offered = [], enumItemLabels: labels = [] } =
                manifest.contributes.configuration.properties[
                    `${MODELER_SETTINGS_SECTION}.${settingKeyOf(key)}`
                ];

            expect([...offered].sort()).toEqual([...accepted].sort());
            expect(labels).toHaveLength(offered.length);
        },
    );

    it("offers every language the modeler ships, labelled as the language picker labels it", () => {
        const { enum: locales = [], enumItemLabels: labels = [] } =
            manifest.contributes.configuration.properties[`${MODELER_SETTINGS_SECTION}.language`];
        const byLocale = (a: { locale: string }, b: { locale: string }) =>
            a.locale.localeCompare(b.locale);
        const offered = locales.map((locale, index) => ({ locale, label: labels[index] }));
        const shipped = supportedModelerLanguages.map(({ locale, label }) => ({ locale, label }));

        expect(labels).toHaveLength(locales.length);
        expect(offered.sort(byLocale)).toEqual(shipped.sort(byLocale));
    });

    it("documents every language the modeler ships", () => {
        const languageSupportPage = readFileSync(
            resolve(__dirname, "../../../docs/vscode/features/language-support.md"),
            "utf-8",
        );
        const documented = [...languageSupportPage.matchAll(/^\| `([^`]+)` \|/gm)].map(
            ([, locale]) => locale,
        );

        expect(documented.sort()).toEqual(
            supportedModelerLanguages.map(({ locale }) => locale).sort(),
        );
    });

    it("offers exactly the marketplace providers in an object entry", () => {
        const objectEntry = manifest.contributes.configuration.properties[
            `${MODELER_SETTINGS_SECTION}.marketplaces`
        ].items?.oneOf?.find((entryForm) => entryForm.type === "object");

        expect(objectEntry?.properties?.provider.enum).toEqual([...MARKETPLACE_PROVIDERS]);
    });

    it("pins as many favourite elements as the manifest allows", () => {
        const maxItems =
            manifest.contributes.configuration.properties[
                `${MODELER_SETTINGS_SECTION}.favouriteBpmnElements`
            ].maxItems ?? 0;
        const oneTooMany = Array.from({ length: maxItems + 1 }, (_, index) => `bpmn:Task${index}`);

        expect(maxItems).toBeGreaterThan(0);
        expect(parseSetting("favouriteBpmnElements", oneTooMany)).toHaveLength(maxItems);
    });

    it("never uses the legacy miragon.camundaModeler prefix anywhere in src", () => {
        const offenders = productionSourceFiles(SRC_DIR).filter((file) =>
            readFileSync(file, "utf-8").includes(LEGACY_NAMESPACE),
        );

        expect(offenders).toEqual([]);
    });

    // Context menus render only `title`, not `category` — a title identical to a
    // VS Code built-in in the same menu group is visually indistinguishable.
    it("never shadows a built-in VS Code title in a shared context menu", () => {
        const VSCODE_BUILTIN_MENU_TITLES = new Set(
            [
                "Select for Compare",
                "Compare with Selected",
                "Compare Selected",
                "Open to the Side",
                "Open With...",
                "Open Timeline",
                "Copy Path",
                "Copy Relative Path",
                "Rename...",
                "Delete",
                "Cut",
                "Copy",
                "Paste",
                "Find in Folder...",
                "Reveal in Finder",
                "Reveal in File Explorer",
                "Open in Integrated Terminal",
            ].map((t) => t.toLowerCase().trim()),
        );

        const SHARED_MENUS = ["explorer/context", "editor/title", "editor/title/context"];

        const commandsInSharedMenus = new Set(
            SHARED_MENUS.flatMap(
                (menu) => manifest.contributes.menus[menu]?.map((e) => e.command) ?? [],
            ),
        );

        const titleByCommand = new Map(
            manifest.contributes.commands.map((c) => [c.command, c.title]),
        );

        const collisions = [...commandsInSharedMenus]
            .map((cmd) => ({ cmd, title: titleByCommand.get(cmd) }))
            .filter(
                ({ title }) => title && VSCODE_BUILTIN_MENU_TITLES.has(title.toLowerCase().trim()),
            );

        expect(collisions).toEqual([]);
    });

    it("actually sets every custom when-clause context key it gates UI on", () => {
        // Non-builtin keys referenced in `when` clauses; a menu/keybinding gated
        // on a key nothing ever sets is silently dead.
        const contextKeys = [
            "bpmn-modeler.openCustomEditors",
            "bpmn-modeler.compareSelectionActive",
            "bpmn-modeler.dmnCompareSelectionActive",
            "bpmn-modeler.isElementTemplate",
            "bpmn-modeler.templateEditorShowsFile",
            "bpmn-modeler.resolvableBpmnConflicts",
            "bpmn-modeler.hasResolvableBpmnConflicts",
            "bpmn-modeler.mergePaneFocused",
            "bpmn-modeler.mergePaneTargeted",
            "bpmn-modeler.mergePane.canKeep",
            "bpmn-modeler.mergePane.canKeepInside",
            "bpmn-modeler.mergePane.canLeaveOut",
            "bpmn-modeler.mergePane.canKeepRemovedFlows",
            "bpmn-modeler.mergePane.canMergeXml",
            "bpmn-modeler.mergePane.canUndo",
            "bpmn-modeler.mergePane.canStep",
            "bpmn-modeler.mergePane.offersBuild",
            "bpmn-modeler.elementIdReviewAvailable",
            "bpmn-modeler.elementIdReviewOpen",
            "bpmn-modeler.elementIdReviewCanApply",
        ];

        const sources = productionSourceFiles(SRC_DIR).map((file) => readFileSync(file, "utf-8"));

        for (const key of contextKeys) {
            // The key may be referenced via a local const, so we only require it
            // to co-occur with a `setContext` call in the same file.
            const isSet = sources.some(
                (source) => source.includes("setContext") && source.includes(key),
            );
            expect(isSet, `no setContext call found for "${key}"`).toBe(true);
        }
    });
});
