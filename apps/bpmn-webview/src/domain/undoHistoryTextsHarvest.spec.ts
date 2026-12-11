import { describe, expect, it } from "vitest";

import { UNDO_HISTORY_RESET_KEYS } from "@miragon/bpmn-modeler-editor-chrome";
import {
    harvestNote,
    harvestRecord,
    harvestRecordPath,
    type HarvestFile,
} from "@miragon/bpmn-modeler-i18n-extras/testing";

// No browser harvest resets the undo history.
const UNDO_HISTORY_HARVEST_FILE: HarvestFile = "harvested-undo-history.json";
const UNDO_HISTORY_HARVEST_SUBJECT =
    "Templates the hint of an undo or redo that finds its history reset passes to translate()";

describe("the undo history hint's harvest", () => {
    it("records every key the hint passes to translate", async ({ task }) => {
        await expect(
            harvestRecord(harvestNote(UNDO_HISTORY_HARVEST_SUBJECT, task), UNDO_HISTORY_RESET_KEYS),
        ).toMatchFileSnapshot(harvestRecordPath(UNDO_HISTORY_HARVEST_FILE));
    });
});
