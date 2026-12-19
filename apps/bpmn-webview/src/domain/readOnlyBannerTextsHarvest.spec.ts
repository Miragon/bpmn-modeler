import { describe, expect, it } from "vitest";

import { READ_ONLY_BANNER_KEYS } from "@miragon/bpmn-modeler-editor-chrome";
import {
    harvestNote,
    harvestRecord,
    harvestRecordPath,
    type HarvestFile,
} from "@miragon/bpmn-modeler-i18n-extras/testing";

// No browser harvest feeds the page an unreadable text.
const READ_ONLY_BANNER_HARVEST_FILE: HarvestFile = "harvested-read-only-banner.json";
const READ_ONLY_BANNER_HARVEST_SUBJECT =
    "Templates the banner of a canvas whose document cannot be read passes to translate()";

describe("the read-only banner's harvest", () => {
    it("records every key the banner passes to translate", async ({ task }) => {
        await expect(
            harvestRecord(
                harvestNote(READ_ONLY_BANNER_HARVEST_SUBJECT, task),
                READ_ONLY_BANNER_KEYS,
            ),
        ).toMatchFileSnapshot(harvestRecordPath(READ_ONLY_BANNER_HARVEST_FILE));
    });
});
