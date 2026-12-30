/** The repository the Live Host serves; the fixture's room is a file in it. */
export const SOAK_REPOSITORY = "soak/models";

export const FIXTURE_NAMES = ["order", "large-500"] as const;

export type FixtureName = (typeof FIXTURE_NAMES)[number];

export function isFixtureName(text: string): text is FixtureName {
    return (FIXTURE_NAMES as readonly string[]).includes(text);
}

/** The elements each scenario acts on, by role. */
export interface FixtureElements {
    /** The task our side moves or renames. */
    readonly ours: string;
    /** The task the peer renames: another element than ours, so a merge keeps both. */
    readonly peers: string;
    /** The element Ctrl+Z's local edit moves. */
    readonly undoTarget: string;
    /** The follow-up drag's element: no scenario moves it, and nothing next to it can take the press. */
    readonly followUp: string;
}

/**
 * The elements of `wide-edit`, among those of {@link FixtureElements}, which
 * the runner reveals. The two deleted ones share no flow, so each deletion is
 * an edit of its own that the host can merge or drop alone.
 */
export interface WideEditElements {
    /** Deleted by us and renamed by the peer: its deletion clashes. */
    readonly clashing: string;
    /** Deleted by us alone: its deletion merges. */
    readonly deleted: string;
    /** Flows from or to `deleted` and is renamed by the peer, so the host cannot tell without a try that that deletion merges. */
    readonly neighbour: string;
    /** Renamed by the peer first, to open the page's import throttle. */
    readonly primer: string;
}

/** `generated`: the 500-node model of scripts/perf, written as our editor writes it. */
type FixtureSource =
    { readonly kind: "file" } | { readonly kind: "generated"; readonly preset: 500 };

export interface FixtureProfile {
    readonly name: FixtureName;
    readonly fileName: string;
    readonly elements: FixtureElements;
    readonly wideEdit: WideEditElements;
    readonly source: FixtureSource;
}

export const FIXTURE_PROFILES: Record<FixtureName, FixtureProfile> = {
    "order": {
        name: "order",
        fileName: "order.bpmn",
        elements: {
            ours: "Task_ShipOrder",
            peers: "Task_CheckOrder",
            undoTarget: "EndEvent_OrderShipped",
            followUp: "StartEvent_OrderReceived",
        },
        wideEdit: {
            clashing: "EndEvent_OrderShipped",
            deleted: "StartEvent_OrderReceived",
            neighbour: "Task_CheckOrder",
            primer: "Task_ShipOrder",
        },
        source: { kind: "file" },
    },
    // Four tasks of the top-left corner: a task's press point, unlike an
    // event's, is clear of its label. Each row has free canvas below it, so a
    // drag down never drops onto the next row.
    "large-500": {
        name: "large-500",
        fileName: "large-500.bpmn",
        elements: {
            ours: "svc_0_1",
            peers: "user_0_2",
            undoTarget: "svc_1_1",
            followUp: "user_1_2",
        },
        wideEdit: {
            clashing: "svc_0_1",
            deleted: "svc_1_1",
            neighbour: "user_1_2",
            primer: "user_0_2",
        },
        source: { kind: "generated", preset: 500 },
    },
};

/** The room every participant opens: `<owner>/<repo>/<path>`. */
export function soakRoomOf(profile: FixtureProfile): string {
    return `${SOAK_REPOSITORY}/processes/${profile.fileName}`;
}
