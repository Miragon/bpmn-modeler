import { describe, expect, it } from "vitest";

import {
    harvestNote,
    harvestRecord,
    harvestRecordPath,
    type HarvestFile,
} from "@miragon/bpmn-modeler-i18n-extras/testing";

import { NEW_MODEL_OFFER_KEYS } from "./newModelOfferTexts";

// The overlay keeps an offer text because this record names it; no browser harvest dismisses the prompt.
const NEW_MODEL_OFFER_HARVEST_FILE: HarvestFile = "harvested-new-model-offer.json";
const NEW_MODEL_OFFER_HARVEST_SUBJECT =
    "Templates the offer of an empty BPMN file without an execution platform passes to translate()";

describe("the new model offer's harvest", () => {
    it("records every key the offer passes to translate", async ({ task }) => {
        await expect(
            harvestRecord(harvestNote(NEW_MODEL_OFFER_HARVEST_SUBJECT, task), NEW_MODEL_OFFER_KEYS),
        ).toMatchFileSnapshot(harvestRecordPath(NEW_MODEL_OFFER_HARVEST_FILE));
    });
});
