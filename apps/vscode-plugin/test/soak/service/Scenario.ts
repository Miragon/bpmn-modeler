import type { DragDelta } from "../domain/dragDelta";
import type { LostEditClocks } from "../domain/lostEditTiming";
import type { FixtureElements, WideEditElements } from "../domain/fixtureCatalog";
import type { PanelTiming } from "../domain/panelCrossing";
import type { PeerShownObservation } from "../domain/peerShown";
import type { ScenarioName } from "../domain/scenarioCatalog";
import type {
    RaceObservation,
    SameElementObservation,
    UndoAfterPeerObservation,
    UndoObservation,
} from "../domain/tryObservation";
import type { CanvasGestures } from "../port/CanvasGestures";
import type { ChainObserver, DocumentChange } from "../port/ChainObserver";
import type { ChainPeer } from "../port/ChainPeer";
import type { PeerLink } from "../port/PeerLink";

export interface ScenarioPorts {
    readonly peer: ChainPeer;
    readonly peerLink: PeerLink;
    readonly gestures: CanvasGestures;
    readonly observer: ChainObserver;
}

/** What a scenario gets for one try. */
export interface TryContext extends ScenarioPorts {
    readonly tryIndex: number;
    readonly fixture: FixtureElements;
    readonly wideEdit: WideEditElements;
    /** The text every fresh start writes into the room. */
    readonly fixtureText: string;
    /** How long a scenario waits for the peer's change to be drawn. */
    readonly peerShownWaitMs: number;
    /** Waits until neither VS Code, the room nor a log changed for a while. */
    settle(): Promise<void>;
    /** Polls `condition` until it holds; false after `timeoutMs`. */
    waitFor(condition: () => Promise<boolean>, timeoutMs: number): Promise<boolean>;
    delay(ms: number): Promise<void>;
}

/** The changes of a try's whole window, once it settled. */
interface SettledTry {
    readonly roomText: string;
    readonly changes: readonly DocumentChange[];
}

/** What a try did, judged against the settled room. */
export interface TryOutcome {
    readonly local?: { readonly made: boolean; landed(roomText: string): boolean };
    readonly peer?: { landed(roomText: string): boolean };
    race?(settled: SettledTry): RaceObservation;
    readonly peerShown?: PeerShownObservation;
    panel?(settled: SettledTry): {
        readonly timing: PanelTiming;
        readonly valueWhenShown: string | null;
        readonly findings: readonly string[];
    };
    dragDelta?(roomText: string): DragDelta;
    readonly undo?: UndoAfterPeerObservation;
    readonly undoAfterOwnEdit?: UndoObservation;
    readonly findings?: readonly string[];
    /** The runner adds what the canvas drew of the element after the settle. */
    sameElement?(settled: SettledTry): Omit<SameElementObservation, "drawnLabel">;
    readonly lostEditClocks?: LostEditClocks;
}

export interface Scenario {
    readonly name: ScenarioName;
    /** Opens a new editor for each try, so no state carries over, such as the undo stack. */
    readonly freshEditorPerTry: boolean;
    act(context: TryContext): Promise<TryOutcome>;
}
