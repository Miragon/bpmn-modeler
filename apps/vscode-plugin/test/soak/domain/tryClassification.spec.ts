import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { droppedEditLogLine } from "../../../../../libs/modeler-core/src/editorSession/domain/droppedEditNotice";
import { crossingMergeLogLine } from "../../../../../libs/modeler-core/src/editorSession/domain/crossingMergeLog";
import { fullImportLogLine } from "../../../../bpmn-webview/src/domain/fullImportLog";
import { renameIn } from "./bpmnTextFacts";
import type { LogLine } from "./logLines";
import { classifyTry, isNotable, uncleanStartOf } from "./tryClassification";
import type { OverlayMarker, SameElementObservation, TryObservation } from "./tryObservation";

const ROOM = readFileSync(new URL("../fixtures/processes/order.bpmn", import.meta.url), "utf8");
const T0 = 1_000_000;
const OUR_NOTICE = "Your last edit in order.bpmn could not be written to the file.";

const line = (at: number, text: string, level = "warning"): LogLine => ({ at, level, text });
const refusal = (at: number) =>
    line(at, "IGNORING workspace edit: Error: designiq:/x/order.bpmn has changed in the meantime");
const ourRefusal = (at: number) =>
    line(at, droppedEditLogLine("order.bpmn", "writeRefused", { via: "sync" }));

function observation(overrides: Partial<TryObservation> = {}): TryObservation {
    return {
        scenario: "race-band",
        tryIndex: 0,
        startedAt: T0,
        endedAt: T0 + 3_000,
        local: { made: true, landed: true },
        peer: { landed: true },
        roomText: ROOM,
        document: { text: ROOM, isDirty: false },
        tabDirty: false,
        canvas: { shapes: 7, containerArea: 800 * 600, overlays: [] },
        notices: [],
        ourLog: [],
        rendererLog: [],
        pageErrors: [],
        followUp: "landed",
        ...overrides,
    };
}

describe("classifyTry", () => {
    it("keeps both edits of a clean try", () => {
        expect(classifyTry(observation())).toMatchObject({
            local: "kept",
            peer: "kept",
            diverged: false,
            wedged: false,
            blankCanvas: false,
            stuckOverlays: [],
            tabLeftDirty: false,
            harnessError: null,
        });
    });

    it("counts a peer change missing from the room as reverted", () => {
        expect(classifyTry(observation({ peer: { landed: false } })).peer).toBe("reverted");
    });

    it.each([
        ["a notice", { notices: [{ at: T0 + 500, text: OUR_NOTICE }] }, "lostWithNotice"],
        ["our log line only", { ourLog: [ourRefusal(T0 + 100)] }, "lostLogOnly"],
        ["nothing", {}, "lostSilently"],
    ] as const)("tells a lost local edit with %s", (_name, overrides, outcome) => {
        expect(
            classifyTry(observation({ local: { made: true, landed: false }, ...overrides })).local,
        ).toBe(outcome);
    });

    it.each([
        ["as dragged", "asDragged", "kept"],
        ["partly", "partial", "lostSilently"],
        ["off its axis", "offAxis", "lostSilently"],
    ] as const)("counts a drop that landed %s as %s", (_name, dragDelta, outcome) => {
        expect(classifyTry(observation({ dragDelta })).local).toBe(outcome);
    });

    it("counts a gesture that never took effect as not made, not as lost", () => {
        expect(classifyTry(observation({ local: { made: false, landed: false } })).local).toBe(
            "notMade",
        );
    });

    it("reports no local edit where the scenario makes none", () => {
        expect(classifyTry(observation({ local: undefined })).local).toBe("none");
    });

    it("finds a document that differs from the room", () => {
        expect(
            classifyTry(observation({ document: { text: `${ROOM} `, isDirty: false } })).diverged,
        ).toBe(true);
    });

    it.each([
        ["a follow-up drag without effect on a readable room", {}, true],
        ["the room is empty", { roomText: "" }, false],
        ["the canvas shows the read-only banner", { canvasOverlays: ["readOnlyBanner"] }, false],
    ])("calls the editor wedged when %s: %s", (_name, overrides, wedged) => {
        const { canvasOverlays, ...rest } = overrides as {
            canvasOverlays?: OverlayMarker[];
            roomText?: string;
        };
        const verdict = classifyTry(
            observation({
                followUp: "noEffect",
                ...rest,
                ...(canvasOverlays
                    ? { canvas: { shapes: 7, containerArea: 1, overlays: canvasOverlays } }
                    : {}),
            }),
        );
        expect(verdict.wedged).toBe(wedged);
    });

    it("counts a follow-up drag that could not be made as not probed, not wedged", () => {
        expect(classifyTry(observation({ followUp: "probeFailed" }))).toMatchObject({
            wedged: false,
            followUpFailed: true,
        });
    });

    it("still finds a blank canvas when the follow-up drag could not be made on it", () => {
        expect(
            classifyTry(
                observation({
                    followUp: "probeFailed",
                    canvas: { shapes: 0, containerArea: 1000, overlays: [] },
                }),
            ),
        ).toMatchObject({ harnessError: null, blankCanvas: true, followUpFailed: true });
    });

    it("counts a follow-up edit dropped with a log line as lost, not wedged", () => {
        expect(classifyTry(observation({ followUp: "lost" }))).toMatchObject({
            wedged: false,
            followUpLost: true,
        });
    });

    it.each([
        [{ shapes: 0, containerArea: 1000, overlays: [] }, true],
        [{ shapes: 7, containerArea: 0, overlays: [] }, true],
        [{ shapes: 7, containerArea: 1000, overlays: [] }, false],
    ])("finds a blank canvas %j", (canvas, blank) => {
        expect(classifyTry(observation({ canvas })).blankCanvas).toBe(blank);
    });

    it("does not call the canvas blank while the room holds no diagram", () => {
        expect(
            classifyTry(
                observation({
                    roomText: "",
                    canvas: { shapes: 0, containerArea: 1, overlays: [] },
                }),
            ).blankCanvas,
        ).toBe(false);
    });

    it.each<OverlayMarker>([
        "dragGroup",
        "dragging",
        "cursor",
        "directEditing",
        "busySurface",
        "readOnlyBanner",
    ])("reports the stuck overlay %s", (marker) => {
        expect(
            classifyTry(
                observation({ canvas: { shapes: 7, containerArea: 1, overlays: [marker] } }),
            ).stuckOverlays,
        ).toEqual([marker]);
    });

    it("does not report the read-only banner while the room is empty", () => {
        expect(
            classifyTry(
                observation({
                    roomText: "",
                    canvas: { shapes: 7, containerArea: 1, overlays: ["readOnlyBanner"] },
                }),
            ).stuckOverlays,
        ).toEqual([]);
    });

    it("counts save errors and File Modified Since from the renderer log and the notices", () => {
        const verdict = classifyTry(
            observation({
                rendererLog: [
                    line(
                        T0 + 1,
                        "[text file model] handleSaveError(1) - exit - resulted in a save error: FileOperationError: File Modified Since",
                        "error",
                    ),
                    line(
                        T0 + 2,
                        "[text file model] handleSaveError(1) - exit - resulted in a save error: Error: other",
                        "error",
                    ),
                ],
                notices: [
                    {
                        at: T0 + 3,
                        text: "Failed to save 'order.bpmn': The content of the file is newer. Please compare.",
                    },
                ],
            }),
        );
        expect(verdict).toMatchObject({ saveErrors: 2, fileModifiedSince: 1 });
    });

    it("takes the toasts when they show more File Modified Since than the log", () => {
        const notice = {
            at: T0 + 3,
            text: "Failed to save 'order.bpmn': The content of the file is newer.",
        };
        expect(classifyTry(observation({ notices: [notice, notice] })).fileModifiedSince).toBe(2);
    });

    it.each([
        [{ tabDirty: true }, true],
        [{ document: { text: ROOM, isDirty: true } }, true],
        [{}, false],
    ])("finds a tab left dirty %j", (overrides, dirty) => {
        expect(classifyTry(observation(overrides)).tabLeftDirty).toBe(dirty);
    });

    it.each(["sync", "save"] as const)(
        "attributes our refused write from the %s to us, as our host logs it",
        (via) => {
            const verdict = classifyTry(
                observation({
                    rendererLog: [refusal(T0 + 10)],
                    ourLog: [
                        line(T0 + 12, droppedEditLogLine("order.bpmn", "writeRefused", { via })),
                    ],
                    race: { fireDelayMs: -3, offsetMs: null },
                }),
            );
            expect(verdict.refusals).toEqual({ total: 1, ours: 1, designIq: 0 });
        },
    );

    it("attributes the refusals that are not our refused writes to designIQ", () => {
        const verdict = classifyTry(
            observation({
                rendererLog: [refusal(T0 + 10), refusal(T0 + 20), refusal(T0 + 900)],
                ourLog: [ourRefusal(T0 + 21)],
                race: { fireDelayMs: -3, offsetMs: null },
            }),
        );
        expect(verdict.refusals).toEqual({ total: 3, ours: 1, designIq: 2 });
        expect(verdict.band).toBe("hit");
    });

    it("does not call a try with only our own refused write a band hit", () => {
        const verdict = classifyTry(
            observation({
                rendererLog: [refusal(T0 + 10)],
                ourLog: [ourRefusal(T0 + 12)],
                local: { made: true, landed: false },
                race: { fireDelayMs: -3, offsetMs: null },
            }),
        );
        expect(verdict.refusals).toEqual({ total: 1, ours: 1, designIq: 0 });
        expect(verdict.band).toBe("miss");
    });

    it("leaves the band out of the verdict of a scenario that does not aim at it", () => {
        expect(classifyTry(observation({ rendererLog: [refusal(T0 + 10)] })).band).toBeNull();
    });

    it.each([
        [
            { localInRoom: true, localUndone: true, peerReverted: false, resetHintShown: false },
            "localUndone",
        ],
        [
            { localInRoom: true, localUndone: false, peerReverted: true, resetHintShown: false },
            "peerReverted",
        ],
        [
            { localInRoom: true, localUndone: true, peerReverted: true, resetHintShown: false },
            "both",
        ],
        [
            { localInRoom: true, localUndone: false, peerReverted: true, resetHintShown: true },
            "peerReverted",
        ],
        [
            { localInRoom: true, localUndone: false, peerReverted: false, resetHintShown: true },
            "cleared",
        ],
        [
            { localInRoom: false, localUndone: false, peerReverted: false, resetHintShown: true },
            "cleared",
        ],
        [
            { localInRoom: true, localUndone: false, peerReverted: false, resetHintShown: false },
            "lost",
        ],
        [
            { localInRoom: false, localUndone: false, peerReverted: false, resetHintShown: false },
            "localNotInRoom",
        ],
    ])(
        "tells what Ctrl+Z after the peer's change undid, and whether it told the reset: %j",
        (undo, outcome) => {
            expect(classifyTry(observation({ undo })).undo).toBe(outcome);
        },
    );

    it.each([
        [{ localInRoom: true, localUndone: true, peerReverted: false }, "localUndone"],
        [{ localInRoom: true, localUndone: false, peerReverted: true }, "peerReverted"],
        [{ localInRoom: true, localUndone: true, peerReverted: true }, "both"],
        [{ localInRoom: true, localUndone: false, peerReverted: false }, "nothing"],
        [{ localInRoom: false, localUndone: false, peerReverted: false }, "localNotInRoom"],
    ])("tells what Ctrl+Z after our own edit undid: %j", (undoAfterOwnEdit, outcome) => {
        expect(classifyTry(observation({ undoAfterOwnEdit })).undoAfterOwnEdit).toBe(outcome);
    });

    it("leaves Ctrl+Z after our own edit out of a try that did not press it", () => {
        expect(classifyTry(observation()).undoAfterOwnEdit).toBeNull();
    });

    const firstKey = {
        cleared: {
            localInRoom: true,
            localUndone: false,
            peerReverted: false,
            resetHintShown: true,
        },
        revertedPeer: {
            localInRoom: true,
            localUndone: false,
            peerReverted: true,
            resetHintShown: false,
        },
        lost: { localInRoom: true, localUndone: false, peerReverted: false, resetHintShown: false },
        notInRoom: {
            localInRoom: false,
            localUndone: false,
            peerReverted: false,
            resetHintShown: false,
        },
    };
    const secondKey = {
        undidOurs: { localInRoom: true, localUndone: true, peerReverted: false },
        nothing: { localInRoom: true, localUndone: false, peerReverted: false },
        notInRoom: { localInRoom: false, localUndone: false, peerReverted: false },
    };

    it.each<[string, Pick<TryObservation, "undo" | "undoAfterOwnEdit">, string | null]>([
        [
            "the hint, then our edit undone",
            { undo: firstKey.cleared, undoAfterOwnEdit: secondKey.undidOurs },
            "arrived",
        ],
        [
            "a revert, then our edit undone",
            { undo: firstKey.revertedPeer, undoAfterOwnEdit: secondKey.undidOurs },
            "arrived",
        ],
        [
            "no hint, though the second key undid our edit",
            { undo: firstKey.lost, undoAfterOwnEdit: secondKey.undidOurs },
            "silent",
        ],
        [
            "the hint, then nothing undone",
            { undo: firstKey.cleared, undoAfterOwnEdit: secondKey.nothing },
            "silent",
        ],
        [
            "no hint, and our second edit not in the room",
            { undo: firstKey.lost, undoAfterOwnEdit: secondKey.notInRoom },
            "silent",
        ],
        [
            "our first edit not in the room",
            { undo: firstKey.notInRoom, undoAfterOwnEdit: secondKey.undidOurs },
            "notJudged",
        ],
        [
            "our second edit not in the room",
            { undo: firstKey.cleared, undoAfterOwnEdit: secondKey.notInRoom },
            "notJudged",
        ],
        ["no second key", { undo: firstKey.cleared }, "notJudged"],
        ["no Ctrl+Z", {}, null],
    ])("tells whether each Ctrl+Z was shown to reach the editor: %s", (_name, undo, proof) => {
        expect(classifyTry(observation(undo)).undoProof).toBe(proof);
    });

    it("groups the notices by kind", () => {
        expect(
            classifyTry(
                observation({
                    notices: [
                        { at: T0, text: OUR_NOTICE },
                        {
                            at: T0,
                            text: "Failed to save 'order.bpmn': The content of the file is newer.",
                        },
                    ],
                }),
            ).notices.map(({ kind }) => kind),
        ).toEqual(["ourDroppedEdit", "fileModifiedSince"]);
    });

    it("never counts a harness error as a pass", () => {
        const verdict = classifyTry(observation({ harnessError: "no hit box for Task_ShipOrder" }));
        expect(verdict.harnessError).toBe("no hit box for Task_ShipOrder");
        expect(verdict.local).toBe("none");
        expect(verdict.peer).toBe("none");
    });

    it("keeps the scenario's own findings", () => {
        expect(classifyTry(observation({ findings: ["noBannerWhileEmpty"] })).findings).toEqual([
            "noBannerWhileEmpty",
        ]);
    });
});

describe("classifyTry's timing and crossings", () => {
    const peerShown = {
        writtenAt: T0,
        shownMs: 84.2,
        domMs: 80,
        clockUncertaintyMs: 1,
        outcome: "shown",
    } as const;

    it("carries the peer's shown time, the panel crossing and the drag delta", () => {
        expect(
            classifyTry(
                observation({ peerShown, panelTiming: "crossedFieldKept", dragDelta: "asDragged" }),
            ),
        ).toMatchObject({
            peerShown: "shown",
            peerShownMs: 84.2,
            peerShownClockUncertaintyMs: 1,
            panelTiming: "crossedFieldKept",
            dragDelta: "asDragged",
        });
    });

    it("leaves them out of a try that did not measure them", () => {
        expect(classifyTry(observation())).toMatchObject({
            peerShown: null,
            peerShownMs: null,
            peerShownClockUncertaintyMs: null,
            panelTiming: null,
            dragDelta: null,
        });
    });

    it("passes over a try whose peer change was drawn and whose drop landed as dragged", () => {
        expect(isNotable(classifyTry(observation({ peerShown, dragDelta: "asDragged" })))).toBe(
            false,
        );
    });
});

describe("classifyTry on the same element", () => {
    const ID = "Task_ShipOrder";
    const names = { before: "Ship order", ours: "Ours 3", peers: "Peer 3" };
    const peers = renameIn(ROOM, ID, "Peer 3");
    const ours = renameIn(ROOM, ID, "Ours 3");
    const sameElement: SameElementObservation = {
        elementId: ID,
        names,
        aim: "throttleHeld",
        aimDelayMs: null,
        aimMissed: null,
        peerSawOurs: false,
        editorOpenAtEnter: true,
        peerShownBeforeEnter: false,
        drawnLabel: "Peer 3",
    };
    const sameLinesDrop = line(
        T0 + 40,
        droppedEditLogLine("order.bpmn", "staleRevision", {
            via: "sync",
            documentRevision: 4,
            refusedMerge: "sameLines",
            editedElements: [{ elementId: ID, elementName: "Ship order" }],
        }),
    );
    const notice = {
        at: T0 + 1_060.5,
        text: 'Your last edit of "Ship order" in order.bpmn was discarded: the file changed at the same time.',
    };
    const peerFirst = (overrides: Partial<TryObservation> = {}) =>
        observation({
            scenario: "same-element-peer-first",
            local: { made: true, landed: false },
            peer: undefined,
            roomText: peers,
            document: { text: peers, isDirty: false },
            documentTimeline: [{ at: T0 + 20, text: peers }],
            ourLog: [sameLinesDrop],
            notices: [notice],
            sameElement,
            lostEditClocks: {
                gesture: { startedAt: T0, endedAt: T0 + 8 },
                workbench: { offsetMs: 0, uncertaintyMs: 0.5 },
                hostWall: { offsetMs: 0, uncertaintyMs: 1 },
            },
            ...overrides,
        });

    it("judges a forced loss: the peer won everywhere, the notice named the element, and when", () => {
        const verdict = classifyTry(peerFirst());
        expect(verdict.sameElement).toEqual({
            aim: "throttleHeld",
            aimDelayMs: null,
            aimMissed: null,
            crossing: { order: "peerFirst", path: "hostMergeRefused", dropReason: "sameLines" },
            winners: { room: "peers", document: "peers", canvas: "peers" },
            roomName: "Peer 3",
            verdict: "peerWonAndTold",
            notice: {
                namesElement: true,
                by: "nameBefore",
                namesTypedText: false,
                namesOtherElements: false,
            },
        });
        expect(verdict.lostEdit).toEqual({
            outcome: "timed",
            dropToNoticeMs: 1_020,
            gestureToNoticeMs: 1_060.5,
            uncertaintyMs: 2,
            noticeText: notice.text,
        });
        expect(verdict.local).toBe("lostWithNotice");
        expect(isNotable(verdict)).toBe(true);
    });

    it("counts our name that reached the document as kept, and leaves the rest to criterion 3", () => {
        const mixed = renameIn(ROOM, ID, "Ours 3Peer 3");
        const verdict = classifyTry(
            peerFirst({
                scenario: "same-element-ours-first",
                roomText: mixed,
                document: { text: mixed, isDirty: false },
                documentTimeline: [
                    { at: T0 + 20, text: ours },
                    { at: T0 + 200, text: mixed },
                ],
                ourLog: [],
                notices: [],
                sameElement: { ...sameElement, aim: "roomCrossing", drawnLabel: "Ours 3Peer 3" },
            }),
        );
        expect(verdict.local).toBe("kept");
        expect(verdict.sameElement).toMatchObject({
            crossing: { order: "oursFirst", path: "roomCrossing" },
            verdict: "mixed",
            roomName: "Ours 3Peer 3",
            notice: null,
        });
        expect(verdict.lostEdit).toEqual({ outcome: "noDrop" });
        expect(isNotable(verdict)).toBe(true);
    });

    it("keeps a forced loss whose notice never showed", () => {
        const verdict = classifyTry(peerFirst({ notices: [] }));
        expect(verdict.lostEdit).toEqual({ outcome: "noNotice" });
        expect(verdict.sameElement?.verdict).toBe("peerWonSilently");
    });

    it("times and judges the host's drop, not an earlier warning of the page", () => {
        const unrelated = line(T0 + 30, "template marketplace: a template could not be read");
        const verdict = classifyTry(peerFirst({ ourLog: [unrelated, sameLinesDrop] }));
        expect(verdict.sameElement?.crossing).toEqual({
            order: "peerFirst",
            path: "hostMergeRefused",
            dropReason: "sameLines",
        });
        expect(verdict.lostEdit).toMatchObject({ outcome: "timed", dropToNoticeMs: 1_020 });
    });

    it("judges the naming of the notice it timed, not of an earlier one", () => {
        const earlier = {
            at: T0 - 500,
            text: "Your last edit of Task_Other in order.bpmn was discarded.",
        };
        const verdict = classifyTry(peerFirst({ notices: [earlier, notice] }));
        expect(verdict.lostEdit).toMatchObject({ outcome: "timed", noticeText: notice.text });
        expect(verdict.sameElement?.notice).toMatchObject({ namesElement: true });
    });

    it("judges no same element on other scenarios", () => {
        expect(classifyTry(observation())).toMatchObject({ sameElement: null, lostEdit: null });
    });
});

describe("uncleanStartOf", () => {
    const clean = {
        roomText: ROOM,
        document: { text: ROOM, isDirty: false },
        tabDirty: false,
        canvas: { shapes: 7, containerArea: 800 * 600, overlays: [] },
    };

    it("accepts a drawn diagram whose document matches the room", () => {
        expect(uncleanStartOf(clean)).toBeNull();
    });

    it("names a failed save since the try as the cause of a dirty document", () => {
        const fileModifiedSince = line(
            T0,
            "[text file model] handleSaveError(3) - exit - resulted in a save error: Error: Unable to write file 'designiq:/x/order.bpmn' (Error: File Modified Since)",
            "error",
        );
        expect(
            uncleanStartOf({
                ...clean,
                document: { text: ROOM, isDirty: true },
                rendererLogSinceTry: [fileModifiedSince],
            }),
        ).toEqual({
            reason: "a dirty document, its save failed with File Modified Since",
            leftDirty: true,
        });
        expect(uncleanStartOf({ ...clean, rendererLogSinceTry: [fileModifiedSince] })).toBeNull();
    });

    it.each([
        ["no document", { document: null }, "no document"],
        [
            "a diverged document",
            { document: { text: `${ROOM} `, isDirty: false } },
            "a document unlike the room",
        ],
        ["a dirty document", { document: { text: ROOM, isDirty: true } }, "a dirty document"],
        ["a dirty tab", { tabDirty: true }, "a dirty tab"],
        [
            "an empty room",
            { roomText: "", document: { text: "", isDirty: false } },
            "a room with no diagram",
        ],
        [
            "no shapes drawn",
            { canvas: { shapes: 0, containerArea: 1000, overlays: [] } },
            "a blank canvas",
        ],
        [
            "a canvas of no area",
            { canvas: { shapes: 7, containerArea: 0, overlays: [] } },
            "a blank canvas",
        ],
        [
            "a stuck overlay",
            { canvas: { shapes: 7, containerArea: 1000, overlays: ["dragGroup" as const] } },
            "a stuck overlay",
        ],
    ])("names %s", (_name, overrides, reason) => {
        expect(uncleanStartOf({ ...clean, ...overrides })?.reason).toBe(reason);
    });

    it.each([
        ["a dirty document", { document: { text: ROOM, isDirty: true } }, true],
        ["a dirty tab", { tabDirty: true }, true],
        ["a blank canvas", { canvas: { shapes: 0, containerArea: 1000, overlays: [] } }, false],
    ])("tells whether %s was left dirty", (_name, overrides, leftDirty) => {
        expect(uncleanStartOf({ ...clean, ...overrides })?.leftDirty).toBe(leftDirty);
    });
});

describe("classifyTry after the follow-up drag", () => {
    const fileModifiedSince = line(
        T0 + 3_300,
        "[text file model] handleSaveError(3) - exit - resulted in a save error: Error: Unable to write file 'designiq:/x/order.bpmn' (Error: File Modified Since)",
        "error",
    );

    it("counts a save that failed after the follow-up drag and the tab it left dirty", () => {
        expect(
            classifyTry(
                observation({
                    afterFollowUp: {
                        rendererLog: [fileModifiedSince],
                        tabDirty: false,
                        documentDirty: true,
                    },
                }),
            ),
        ).toMatchObject({
            fileModifiedSince: 0,
            tabLeftDirty: false,
            afterFollowUp: { fileModifiedSince: 1, leftDirty: true },
        });
    });

    it("carries why the try started unclean", () => {
        const uncleanStart = { reason: "a dirty document", leftDirty: true };
        expect(classifyTry(observation({ uncleanStart })).uncleanStart).toEqual(uncleanStart);
    });
});

describe("isNotable", () => {
    const SHOWN_RESET = {
        localInRoom: true,
        localUndone: false,
        peerReverted: false,
        resetHintShown: true,
    };

    it("passes over a clean try", () => {
        expect(isNotable(classifyTry(observation()))).toBe(false);
    });

    it("passes over a clean try that started unclean: the previous try is the notable one", () => {
        expect(
            isNotable(
                classifyTry(
                    observation({ uncleanStart: { reason: "a dirty document", leftDirty: true } }),
                ),
            ),
        ).toBe(false);
    });

    it.each<[string, Partial<TryObservation>]>([
        ["a harness error", { harnessError: "boom" }],
        ["a lost edit", { local: { made: true, landed: false } }],
        ["a reverted peer change", { peer: { landed: false } }],
        ["a follow-up drag that could not be made", { followUp: "probeFailed" }],
        ["a finding", { findings: ["something"] }],
        [
            "a save that failed after the follow-up drag",
            {
                afterFollowUp: {
                    rendererLog: [
                        line(
                            T0 + 3_300,
                            "[text file model] handleSaveError(3) - exit - resulted in a save error: Error: Unable to write file 'designiq:/x/order.bpmn' (Error: File Modified Since)",
                            "error",
                        ),
                    ],
                    tabDirty: false,
                    documentDirty: false,
                },
            },
        ],
        [
            "a tab the follow-up drag left dirty",
            { afterFollowUp: { rendererLog: [], tabDirty: true, documentDirty: false } },
        ],
        [
            "a peer change not drawn within the wait",
            {
                peerShown: {
                    writtenAt: T0,
                    shownMs: null,
                    domMs: null,
                    clockUncertaintyMs: 1,
                    outcome: "notShown",
                },
            },
        ],
        ["a drop that did not land as dragged", { dragDelta: "partial" }],
        [
            "a Ctrl+Z that did not undo our own edit",
            {
                undo: { ...SHOWN_RESET, peerReverted: false },
                undoAfterOwnEdit: { localInRoom: true, localUndone: false, peerReverted: false },
            },
        ],
        [
            "a Ctrl+Z after the peer's change that showed no reset hint",
            {
                undo: { ...SHOWN_RESET, resetHintShown: false },
                undoAfterOwnEdit: { localInRoom: true, localUndone: true, peerReverted: false },
            },
        ],
        [
            "an own edit that was not in the room before Ctrl+Z",
            {
                undo: SHOWN_RESET,
                undoAfterOwnEdit: { localInRoom: false, localUndone: false, peerReverted: false },
            },
        ],
    ])("keeps a try with %s", (_name, overrides) => {
        expect(isNotable(classifyTry(observation(overrides)))).toBe(true);
    });

    it("passes over Ctrl+Z keys that both reached the editor and kept the peer's change", () => {
        const undoAfterOwnEdit = { localInRoom: true, localUndone: true, peerReverted: false };
        expect(isNotable(classifyTry(observation({ undo: SHOWN_RESET, undoAfterOwnEdit })))).toBe(
            false,
        );
    });
});

describe("the merges and full imports of a try", () => {
    const cost = { ms: 12, attempts: 1, unitsTried: 0, gateRuns: 1, characters: 4_600 };
    const merge = line(T0 + 10, crossingMergeLogLine("order.bpmn", cost, "merged"), "info");
    const fullImport = (id: string) =>
        line(T0 + 20, `[webview:order.bpmn] ${fullImportLogLine(`${id} has no bounds`)}`, "info");

    it("reads them from our log, with the reasons free of the model's ids", () => {
        const verdict = classifyTry(
            observation({ ourLog: [merge, fullImport("Task_ShipOrder_di"), merge] }),
        );

        expect(verdict.merges).toEqual([
            { ...cost, outcome: "merged" },
            { ...cost, outcome: "merged" },
        ]);
        expect(verdict.fullImports).toEqual(["… has no bounds"]);
        expect(isNotable(verdict)).toBe(false);
    });

    it.each([
        ["the document", { document: { text: '<bpmn:task id="Task_Gone" />', isDirty: false } }],
        [
            "an earlier text of the document",
            { documentTimeline: [{ at: T0, text: '<bpmn:task id="Task_Gone" />' }] },
        ],
    ])("knows an id that only %s held", (_name, overrides) => {
        const verdict = classifyTry(
            observation({ ourLog: [fullImport("Task_Gone")], ...overrides }),
        );

        expect(verdict.fullImports).toEqual(["… has no bounds"]);
    });

    it("takes none from a try the harness failed", () => {
        expect(classifyTry(observation({ ourLog: [merge], harnessError: "boom" }))).toMatchObject({
            merges: [],
            fullImports: [],
        });
    });
});
