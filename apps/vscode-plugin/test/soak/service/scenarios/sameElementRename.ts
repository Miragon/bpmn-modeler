import { nameIn } from "../../domain/bpmnTextFacts";
import type { LostEditClocks } from "../../domain/lostEditTiming";
import { kindOfNotice } from "../../domain/noticeKinds";
import { pageClockOffset } from "../../domain/pageClock";
import type { PeerShownObservation } from "../../domain/peerShown";
import { sameLabel } from "../../domain/sameLabel";
import type { SameElementNames } from "../../domain/sameElement";
import type { TryContext } from "../Scenario";

const CLOCK_SAMPLES = 3;

/** Our task, renamed by both sides: one line, so the two renames cannot be merged. */
export interface SameElementRename {
    readonly elementId: string;
    readonly names: SameElementNames;
}

export function sameElementRenameOf(context: TryContext): SameElementRename {
    const elementId = context.fixture.ours;
    return {
        elementId,
        names: {
            before: nameIn(context.peer.text(), elementId) ?? "",
            ours: `Ours ${context.tryIndex}`,
            peers: `Peer ${context.tryIndex}`,
        },
    };
}

/** Opens the label editor on the element and types the name; whether it shows what was typed. */
export async function typeInLabelEditor(
    context: TryContext,
    rename: SameElementRename,
): Promise<boolean> {
    const { gestures, observer } = context;
    await gestures.clickElement(rename.elementId);
    await context.delay(300);
    await gestures.doubleClickElement(rename.elementId);
    await gestures.press("Control+A");
    await gestures.type(rename.names.ours);
    const editor = await observer.labelEditor();
    return editor.open && sameLabel(editor.text, rename.names.ours);
}

/** Taken before the gesture, like the page's clock, so nothing sits between the keys and the writes. */
export async function lostEditClockOffsets(
    context: TryContext,
): Promise<Pick<LostEditClocks, "workbench" | "hostWall">> {
    const { observer } = context;
    return {
        workbench: pageClockOffset(await observer.workbenchClockSamples(CLOCK_SAMPLES)),
        hostWall: pageClockOffset(await observer.hostWallClockSamples(CLOCK_SAMPLES)),
    };
}

export async function pressEnter(context: TryContext): Promise<LostEditClocks["gesture"]> {
    const startedAt = context.observer.now();
    await context.gestures.press("Enter");
    return { startedAt, endedAt: context.observer.now() };
}

/** The workbench stamps notices on its own clock; a little slack keeps one stamped just before `from`. */
const NOTICE_CLOCK_SLACK_MS = 100;

export function waitForOurNotice(
    context: TryContext,
    from: number,
    timeoutMs: number,
): Promise<boolean> {
    return context.waitFor(
        async () =>
            (await context.observer.notices(from - NOTICE_CLOCK_SLACK_MS)).some(
                ({ text }) => kindOfNotice(text) === "ourDroppedEdit",
            ),
        timeoutMs,
    );
}

/** `null` when the peer's change was not seen painted, or its time could not be told. */
export function paintedBefore(shown: PeerShownObservation, at: number): boolean | null {
    return shown.outcome === "shown" && shown.shownMs !== null
        ? shown.writtenAt + shown.shownMs < at
        : null;
}
