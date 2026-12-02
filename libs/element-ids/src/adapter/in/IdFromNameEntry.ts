import { h } from "@bpmn-io/properties-panel/preact";
import type { Translate } from "@miragon/bpmn-modeler-types";

import type { DiagramElementLike } from "../../domain/candidates";
import { ID_FROM_NAME_TEXTS } from "../../domain/idFromNameTexts";
import type { ElementIdProposal } from "../../service/ElementIdsService";

/** Props the provider puts on the entry; the panel spreads the whole entry onto the component. */
export interface IdFromNameEntryProps {
    readonly element: DiagramElementLike;
    readonly proposalFor: (element: DiagramElementLike) => ElementIdProposal | undefined;
    readonly renameFromName: (element: DiagramElementLike) => void;
    /** The host's own review of the whole diagram; without one, the entry offers only one element. */
    readonly openReview: (() => void) | undefined;
    readonly translate: Translate;
}

const DISABLED_REASONS: Readonly<Partial<Record<ElementIdProposal["status"] | "none", string>>> = {
    none: ID_FROM_NAME_TEXTS.nameMissing,
    skipped: ID_FROM_NAME_TEXTS.nameMissing,
    matches: ID_FROM_NAME_TEXTS.alreadyFollowsName,
};

/** "Generate from name · Review all IDs…" under the ID field; the panel's preact renders it. */
export function IdFromNameEntry({
    element,
    proposalFor,
    renameFromName,
    openReview,
    translate,
}: IdFromNameEntryProps) {
    const proposal = proposalFor(element);
    const disabledReason = DISABLED_REASONS[proposal?.status ?? "none"];
    return h(
        "div",
        { "class": "bio-properties-panel-entry eid-id-actions", "data-entry-id": "idFromName" },
        h(
            "button",
            {
                type: "button",
                class: "eid-link",
                disabled: disabledReason !== undefined,
                title: disabledReason
                    ? translate(disabledReason)
                    : translate(ID_FROM_NAME_TEXTS.rename, { id: proposal?.newId ?? "" }),
                onClick: () => renameFromName(element),
            },
            translate(ID_FROM_NAME_TEXTS.generate),
        ),
        openReview && h("span", { "class": "eid-separator", "aria-hidden": "true" }, "·"),
        openReview &&
            h(
                "button",
                { type: "button", class: "eid-link", onClick: openReview },
                translate(ID_FROM_NAME_TEXTS.review),
            ),
    );
}
