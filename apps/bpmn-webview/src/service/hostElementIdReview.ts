import {
    type ApplyElementIdsQuery,
    ElementIdProposalsCommand,
    type ElementIdProposalsQuery,
    ElementIdsAppliedCommand,
} from "@miragon/bpmn-modeler-shared";
import { isEditableSurface } from "@miragon/bpmn-modeler/mode";

import type { SurfaceHandle } from "../port/surface";
import type { HostChannel } from "../port/hostChannel";

interface HostElementIdReviewHandlers {
    ElementIdProposalsQuery(query: ElementIdProposalsQuery): void;
    ApplyElementIdsQuery(query: ApplyElementIdsQuery): void;
    CloseElementIdReviewQuery(): void;
}

export interface HostElementIdReview {
    readonly handlers: HostElementIdReviewHandlers;
    /** Lists the open review's rows again: after a diagram change, a host import or a new surface. */
    refresh(): void;
}

const UNSUPPORTED = new ElementIdProposalsCommand("unsupported", []);

/**
 * Serves the element ID review a host shows in its own panel. The host keeps
 * which rows are unchecked and sends them with every query; this lists the rows
 * for them until the host applies or closes the review.
 */
export function createHostElementIdReview(
    host: HostChannel,
    getSurface: () => SurfaceHandle,
    isReadOnly: () => boolean = () => false,
): HostElementIdReview {
    let open = false;
    // The host's last set, for this page's own refreshes; `undefined` lets the package decide.
    let unchecked: readonly string[] | undefined;

    function list(): void {
        const surface = getSurface();
        if (!isEditableSurface(surface)) {
            host.postMessage(UNSUPPORTED);
            return;
        }
        host.postMessage(
            new ElementIdProposalsCommand("listed", surface.proposeElementIds(unchecked).rows),
        );
    }

    return {
        handlers: {
            ElementIdProposalsQuery: (query) => {
                open = true;
                unchecked = query.unchecked ?? undefined;
                list();
            },
            ApplyElementIdsQuery: (query) => {
                const surface = getSurface();
                if (!isEditableSurface(surface)) {
                    host.postMessage(UNSUPPORTED);
                    return;
                }
                // Closed first: the rename's own change must not list the rows again.
                open = false;
                try {
                    // A read-only canvas refuses the rename and reports it, so the review stays.
                    surface.renameElementIds(query.unchecked);
                } catch (error) {
                    open = true;
                    throw error;
                }
                if (isReadOnly()) {
                    open = true;
                    list();
                    return;
                }
                host.postMessage(new ElementIdsAppliedCommand());
            },
            CloseElementIdReviewQuery: () => {
                open = false;
            },
        },
        refresh: () => {
            if (open) {
                list();
            }
        },
    };
}
