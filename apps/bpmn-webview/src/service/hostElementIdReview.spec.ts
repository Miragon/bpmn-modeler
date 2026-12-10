import { describe, expect, it, vi } from "vitest";

import {
    ApplyElementIdsQuery,
    type Command,
    ElementIdProposalsCommand,
    ElementIdProposalsQuery,
    ElementIdsAppliedCommand,
    type Query,
} from "@miragon/bpmn-modeler-shared";
import type { ElementIdProposals, ElementIdRow } from "@miragon/bpmn-modeler-types";

import type { SurfaceHandle } from "../port/surface";
import { createHostElementIdReview } from "./hostElementIdReview";

const row: ElementIdRow = {
    id: "Activity_1",
    name: "Check stock",
    type: "bpmn:ServiceTask",
    kind: "activity",
    status: "rename",
    newId: "serviceTask_checkStock",
    clash: false,
    shownId: "Activity_1",
    startsUnchecked: false,
};

function setUp() {
    const posted: (Command | Query)[] = [];
    const editable = {
        newDiagram: vi.fn(),
        proposeElementIds: vi.fn((_unchecked?: readonly string[]): ElementIdProposals => ({
            rows: [row],
        })),
        renameElementIds: vi.fn(() => 2),
    };
    let surface: object = editable;
    let readOnly = false;
    const review = createHostElementIdReview(
        { postMessage: (message) => posted.push(message) },
        () => surface as SurfaceHandle,
        () => readOnly,
    );
    return {
        posted,
        editable,
        review,
        lockEditing: () => {
            readOnly = true;
        },
        switchToViewer: () => {
            surface = { exportDiagram: vi.fn() };
        },
        switchToModeler: () => {
            surface = editable;
        },
    };
}

describe("createHostElementIdReview", () => {
    it("lists the rows the review starts with when the host opens it", () => {
        const { posted, editable, review } = setUp();

        review.handlers.ElementIdProposalsQuery(new ElementIdProposalsQuery(null));

        expect(editable.proposeElementIds).toHaveBeenCalledWith(undefined);
        expect(posted).toEqual([new ElementIdProposalsCommand("listed", [row])]);
    });

    it("lists the rows again after a change, with the IDs the host unchecked", () => {
        const { posted, editable, review } = setUp();
        review.handlers.ElementIdProposalsQuery(new ElementIdProposalsQuery(null));
        review.handlers.ElementIdProposalsQuery(new ElementIdProposalsQuery(["Activity_1"]));

        review.refresh();

        expect(editable.proposeElementIds).toHaveBeenLastCalledWith(["Activity_1"]);
        expect(posted).toHaveLength(3);
    });

    it("lets the package decide what starts unchecked on its own listings until the host sends its set", () => {
        const { editable, review } = setUp();
        review.handlers.ElementIdProposalsQuery(new ElementIdProposalsQuery(null));

        review.refresh();

        expect(editable.proposeElementIds).toHaveBeenLastCalledWith(undefined);
    });

    it("lists nothing while no review is open", () => {
        const { posted, review } = setUp();

        review.refresh();

        expect(posted).toEqual([]);
    });

    it("renames the checked rows, reports that it did and stops listing", () => {
        const { posted, editable, review } = setUp();
        review.handlers.ElementIdProposalsQuery(new ElementIdProposalsQuery(null));

        review.handlers.ApplyElementIdsQuery(new ApplyElementIdsQuery(["Process_1"]));
        review.refresh();

        expect(editable.renameElementIds).toHaveBeenCalledWith(["Process_1"]);
        expect(posted.at(-1)).toEqual(new ElementIdsAppliedCommand());
        expect(posted).toHaveLength(2);
    });

    it("keeps the review open while the canvas is read-only, as the lock refused the rename", () => {
        const { posted, editable, review, lockEditing } = setUp();
        review.handlers.ElementIdProposalsQuery(new ElementIdProposalsQuery(null));
        lockEditing();

        review.handlers.ApplyElementIdsQuery(new ApplyElementIdsQuery(["Process_1"]));

        expect(editable.renameElementIds).toHaveBeenCalledWith(["Process_1"]);
        expect(posted).toEqual([
            new ElementIdProposalsCommand("listed", [row]),
            new ElementIdProposalsCommand("listed", [row]),
        ]);
    });

    it("keeps listing when the rename fails, so the review stays current", () => {
        const { posted, editable, review } = setUp();
        review.handlers.ElementIdProposalsQuery(new ElementIdProposalsQuery(null));
        editable.renameElementIds.mockImplementationOnce(() => {
            throw new Error("Element with id Activity_2 already exists");
        });

        expect(() =>
            review.handlers.ApplyElementIdsQuery(new ApplyElementIdsQuery(["Process_1"])),
        ).toThrow("already exists");
        review.refresh();

        expect(posted).toEqual([
            new ElementIdProposalsCommand("listed", [row]),
            new ElementIdProposalsCommand("listed", [row]),
        ]);
    });

    it("stops listing once the host closes the review", () => {
        const { posted, review } = setUp();
        review.handlers.ElementIdProposalsQuery(new ElementIdProposalsQuery(null));

        review.handlers.CloseElementIdReviewQuery();
        review.refresh();

        expect(posted).toHaveLength(1);
    });

    it("says View mode cannot rename, and lists the rows again once it can", () => {
        const { posted, editable, review, switchToViewer, switchToModeler } = setUp();
        review.handlers.ElementIdProposalsQuery(new ElementIdProposalsQuery(["Activity_1"]));
        switchToViewer();

        review.refresh();
        review.handlers.ApplyElementIdsQuery(new ApplyElementIdsQuery([]));
        switchToModeler();
        review.refresh();

        expect(editable.renameElementIds).not.toHaveBeenCalled();
        expect(posted.slice(1)).toEqual([
            new ElementIdProposalsCommand("unsupported", []),
            new ElementIdProposalsCommand("unsupported", []),
            new ElementIdProposalsCommand("listed", [row]),
        ]);
    });
});
