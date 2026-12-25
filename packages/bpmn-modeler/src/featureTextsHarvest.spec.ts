import { describe, expect, it } from "vitest";

import { APPEND_MENU_KEYS } from "@miragon/bpmn-modeler-append-menu";
import { DEFINITION_SEARCH_KEYS } from "@miragon/bpmn-modeler-definition-search";
import { ID_FROM_NAME_KEYS } from "@miragon/bpmn-modeler-element-ids";
import { CHOOSER_KEYS } from "@miragon/bpmn-modeler-element-template-chooser";
import {
    harvestNote,
    harvestRecord,
    harvestRecordPath,
    type HarvestFile,
} from "@miragon/bpmn-modeler-i18n-extras/testing";
import { MODEL_NAVIGATION_KEYS } from "@miragon/bpmn-model-navigation";
import { VIEW_ISLAND_TEXTS } from "@miragon/bpmn-modeler-browser";
import { ENGINES, SURFACE_MODES, type DetectedEngine } from "@miragon/bpmn-modeler-types";

import {
    C7_POPUP_MENU_ANNOTATIONS,
    C8_POPUP_MENU_ANNOTATIONS,
} from "./engines/domain/popupMenuAnnotationOverrides";
import { LINT_CHIP_KEYS } from "./bpmnlint/domain/lintChipTexts";
import { BOTTOM_LEFT_CORNER_TEXTS } from "./kernel/domain/kernelNames";
import { mountModeStrip } from "./modeSession/adapter/in/modeStrip";
import { mountModeTabs } from "./modeSession/adapter/in/modeTabs";
import { BASE_POPUP_MENU_ANNOTATIONS } from "./popupMenuAnnotations/domain/baseAnnotations";
import { PEER_PRESENCE_KEYS } from "./peerPresence/domain/presenceTexts";
import { SIMULATE_KEYS } from "./tokenSimulation/domain/simulateTexts";

// The overlay keeps these texts because this record names them; the browser drivers open none of these features.
const FEATURE_HARVEST_FILE: HarvestFile = "harvested-modeler-features.json";
const FEATURE_HARVEST_SUBJECT =
    "Templates the modeler package's own features pass to translate() where no browser driver reaches them (the mode tabs and the deprecated mode strip, the popup-menu annotations of every surface, the element template chooser, the append menu, the ID-from-name links, the definition search, the linked form's context pad entry, the canvas corners, the view island, Simulate, the lint chip and the list of peers)";

const DETECTED_ENGINES: readonly DetectedEngine[] = [...ENGINES, undefined];

function modeStripKeys(): string[] {
    const keys: string[] = [];
    const translate = (template: string) => {
        keys.push(template);
        return template;
    };
    // The strip names the current mode ("Mode: {mode}"), which the tabs do not.
    const modeSwitches = [
        mountModeStrip({
            stripEl: document.createElement("div"),
            translate,
            onLabelChange: () => undefined,
            onSelect: () => undefined,
        }),
        mountModeTabs({
            tabsEl: document.createElement("div"),
            translate,
            onLabelChange: () => undefined,
            onSelect: () => undefined,
        }),
    ];
    for (const modeSwitch of modeSwitches) {
        for (const mode of SURFACE_MODES) {
            for (const engine of DETECTED_ENGINES) {
                modeSwitch.render({ mode, engine, busy: false });
            }
        }
        modeSwitch.destroy();
    }
    return keys;
}

function popupMenuAnnotationKeys(): string[] {
    return [{}, C7_POPUP_MENU_ANNOTATIONS, C8_POPUP_MENU_ANNOTATIONS].flatMap((overrides) =>
        BASE_POPUP_MENU_ANNOTATIONS.withOverrides(overrides).translatableTexts(),
    );
}

describe("the modeler features' harvest", () => {
    it("records every key the features no browser driver reaches pass to translate", async ({
        task,
    }) => {
        const keys = [
            ...modeStripKeys(),
            ...popupMenuAnnotationKeys(),
            ...CHOOSER_KEYS,
            ...APPEND_MENU_KEYS,
            ...ID_FROM_NAME_KEYS,
            ...DEFINITION_SEARCH_KEYS,
            ...MODEL_NAVIGATION_KEYS,
            ...Object.values(BOTTOM_LEFT_CORNER_TEXTS),
            ...Object.values(VIEW_ISLAND_TEXTS),
            ...SIMULATE_KEYS,
            ...LINT_CHIP_KEYS,
            ...PEER_PRESENCE_KEYS,
        ];

        await expect(
            harvestRecord(harvestNote(FEATURE_HARVEST_SUBJECT, task), keys),
        ).toMatchFileSnapshot(harvestRecordPath(FEATURE_HARVEST_FILE));
    });
});
