import { isDiagramText, renameIn, shapeBoundsIn } from "../domain/bpmnTextFacts";
import { isOurWarning } from "../domain/logLines";
import { PEER_SHOWN_WAIT_MS } from "../domain/peerShown";
import type { FixtureElements, WideEditElements } from "../domain/fixtureCatalog";
import type { BandHitGoal } from "../domain/soakOptions";
import { classifyTry, type TryVerdict, uncleanStartOf } from "../domain/tryClassification";
import type {
    ChainAfterFollowUp,
    FollowUpResult,
    TryObservation,
    UncleanStart,
} from "../domain/tryObservation";
import type { DocumentChange } from "../port/ChainObserver";
import type { Scenario, ScenarioPorts, TryContext, TryOutcome } from "./Scenario";
import { towardHome } from "./scenarios/fixtureElements";

const FOLLOW_UP_DISTANCE = 30;
const FOLLOW_UP_WAIT_MS = 3_000;

export interface RunnerOptions {
    /** The text every fresh start writes into the room. */
    readonly fixtureText: string;
    readonly fixture: FixtureElements;
    readonly wideEdit: WideEditElements;
    readonly settleQuietMs?: number;
    readonly settleMaxMs?: number;
    readonly pollMs?: number;
    readonly peerShownWaitMs?: number;
    /** How long the follow-up drag may take to reach the room. */
    readonly followUpWaitMs?: number;
    /** Gets each try as it is judged, before anything is reset. */
    readonly onTry: (observation: TryObservation, verdict: TryVerdict) => Promise<void>;
    readonly log: (line: string) => void;
}

export interface ScenarioRun {
    readonly scenario: Scenario;
    readonly tries: number;
    /** Goes on past `tries` until this many designIQ band hits, capped by its `maxTries`. */
    readonly untilBandHits?: BandHitGoal | null;
}

interface FollowUp {
    readonly result: FollowUpResult;
    readonly error?: string;
}

const delay = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

const message = (error: unknown) =>
    error instanceof Error
        ? (error.stack ?? error.message).split("\n").slice(0, 3).join(" | ")
        : String(error);

/**
 * Runs the tries of each scenario against the chain: a clean start, the
 * scenario's act, a settle, the observation, one follow-up drag and the verdict.
 */
export class ScenarioRunner {
    private changes: DocumentChange[] = [];
    private needsFreshStart = true;
    /** Where the previous try's logs end: the follow-up drag and what it caused come after. */
    private previousTryEndedAt = 0;

    constructor(
        private readonly ports: ScenarioPorts,
        private readonly options: RunnerOptions,
    ) {}

    async run(runs: readonly ScenarioRun[]): Promise<TryVerdict[]> {
        const verdicts: TryVerdict[] = [];
        for (const { scenario, tries, untilBandHits } of runs) {
            this.needsFreshStart = true;
            let bandHits = 0;
            for (let tryIndex = 0; ; tryIndex++) {
                const wantsMore =
                    tryIndex < tries ||
                    (untilBandHits != null &&
                        bandHits < untilBandHits.hits &&
                        tryIndex < untilBandHits.maxTries);
                if (!wantsMore) break;
                const verdict = await this.runTry(scenario, tryIndex);
                if (verdict.band === "hit") bandHits += 1;
                verdicts.push(verdict);
            }
        }
        return verdicts;
    }

    private async runTry(scenario: Scenario, tryIndex: number): Promise<TryVerdict> {
        const { observer, peer } = this.ports;
        const connectionLosses = peer.connectionLosses();
        let startedAt = observer.now();
        let outcome: TryOutcome | undefined;
        let harnessError: string | undefined;
        let uncleanStart: UncleanStart | null = null;
        try {
            if (scenario.freshEditorPerTry || this.needsFreshStart) {
                await this.freshStart();
            } else {
                uncleanStart = await this.uncleanStart();
                if (uncleanStart !== null) await this.freshStart();
            }
            await observer.clearNotifications();
            await observer.takeRecorderEvents();
            this.changes = [];
            startedAt = observer.now();
            outcome = await scenario.act(this.context(tryIndex));
            await this.settle();
        } catch (error) {
            harnessError = message(error);
        }
        const observed = await this.observe(
            scenario,
            tryIndex,
            startedAt,
            outcome,
            uncleanStart,
            harnessError,
        );
        // A peer cut off from the Live Host reads a stale room, so every edit would look lost.
        const observation =
            observed.harnessError === undefined && peer.connectionLosses() !== connectionLosses
                ? { ...observed, harnessError: "the peer lost its connection to the Live Host" }
                : observed;
        const verdict = classifyTry(observation);
        this.previousTryEndedAt = observation.endedAt;
        await this.options.onTry(observation, verdict);
        this.options.log(
            `${scenario.name} #${tryIndex}: ${verdict.harnessError ? `harness error ${verdict.harnessError}` : `local ${verdict.local}, peer ${verdict.peer}${verdict.band ? `, band ${verdict.band}` : ""}${verdict.sameElement ? `, same element ${verdict.sameElement.crossing.order} ${verdict.sameElement.crossing.path} ${verdict.sameElement.verdict}` : ""}${verdict.wedged ? ", WEDGED" : ""}`}`,
        );
        if (verdict.harnessError !== null) this.needsFreshStart = true;
        else if (verdict.diverged) await this.converge(tryIndex);
        return verdict;
    }

    private async observe(
        scenario: Scenario,
        tryIndex: number,
        startedAt: number,
        outcome: TryOutcome | undefined,
        uncleanStart: UncleanStart | null,
        harnessError: string | undefined,
    ): Promise<TryObservation> {
        const { observer, peer } = this.ports;
        try {
            const roomText = peer.text();
            const settled = { roomText, changes: [...this.changes] };
            const document = await observer.documentState();
            const tabDirty = await observer.tabDirty();
            const canvas = await observer.canvas();
            const sameElement = outcome?.sameElement?.(settled);
            const drawnLabel = sameElement
                ? await observer.drawnLabel(sameElement.elementId)
                : null;
            // The follow-up drag's own log lines and notices must not explain the try's loss.
            const endedAt = observer.now();
            const panel = outcome?.panel?.(settled);
            const followUp: FollowUp = harnessError
                ? { result: "notProbed" }
                : await this.followUp();
            const afterFollowUp = harnessError ? undefined : await this.chainSince(endedAt + 1);
            return {
                scenario: scenario.name,
                tryIndex,
                startedAt,
                endedAt,
                ...(harnessError !== undefined ? { harnessError } : {}),
                ...(outcome?.local
                    ? {
                          local: {
                              made: outcome.local.made,
                              landed: outcome.local.landed(roomText),
                          },
                      }
                    : {}),
                ...(outcome?.peer ? { peer: { landed: outcome.peer.landed(roomText) } } : {}),
                ...(outcome?.race ? { race: outcome.race(settled) } : {}),
                ...(outcome?.peerShown ? { peerShown: outcome.peerShown } : {}),
                ...(panel
                    ? { panelTiming: panel.timing, panelValueWhenShown: panel.valueWhenShown }
                    : {}),
                ...(outcome?.dragDelta ? { dragDelta: outcome.dragDelta(roomText) } : {}),
                ...(outcome?.undo ? { undo: outcome.undo } : {}),
                ...(outcome?.undoAfterOwnEdit
                    ? { undoAfterOwnEdit: outcome.undoAfterOwnEdit }
                    : {}),
                ...(sameElement ? { sameElement: { ...sameElement, drawnLabel } } : {}),
                ...(outcome?.lostEditClocks ? { lostEditClocks: outcome.lostEditClocks } : {}),
                roomText,
                document,
                tabDirty,
                canvas,
                notices: (await observer.notices(startedAt)).filter(({ at }) => at <= endedAt),
                ourLog: await observer.ourLog(startedAt, endedAt),
                rendererLog: await observer.rendererLog(startedAt, endedAt),
                pageErrors: await observer.pageErrors(startedAt),
                followUp: followUp.result,
                ...(followUp.error !== undefined ? { followUpError: followUp.error } : {}),
                ...(afterFollowUp ? { afterFollowUp } : {}),
                ...(uncleanStart ? { uncleanStart } : {}),
                documentTimeline: this.changes,
                findings: [...(outcome?.findings ?? []), ...(panel?.findings ?? [])],
            };
        } catch (error) {
            return {
                scenario: scenario.name,
                tryIndex,
                startedAt,
                endedAt: observer.now(),
                harnessError: harnessError ?? `observing the try failed: ${message(error)}`,
                ...(uncleanStart ? { uncleanStart } : {}),
                roomText: "",
                document: null,
                tabDirty: false,
                canvas: { shapes: 0, containerArea: 0, overlays: [] },
                notices: [],
                ourLog: [],
                rendererLog: [],
                pageErrors: [],
                followUp: "notProbed",
            };
        }
    }

    private context(tryIndex: number): TryContext {
        return {
            ...this.ports,
            tryIndex,
            fixture: this.options.fixture,
            wideEdit: this.options.wideEdit,
            fixtureText: this.options.fixtureText,
            peerShownWaitMs: this.options.peerShownWaitMs ?? PEER_SHOWN_WAIT_MS,
            settle: () => this.settle(),
            waitFor: (condition, timeoutMs) => this.waitFor(condition, timeoutMs),
            delay,
        };
    }

    private async waitFor(condition: () => Promise<boolean>, timeoutMs: number): Promise<boolean> {
        const deadline = this.ports.observer.now() + timeoutMs;
        for (;;) {
            if (await condition()) return true;
            if (this.ports.observer.now() > deadline) return false;
            await delay(this.options.pollMs ?? 20);
        }
    }

    /** Quiet means no document event, no room change and no log line for `settleQuietMs`. */
    private async settle(): Promise<void> {
        const { observer, peer } = this.ports;
        const quietMs = this.options.settleQuietMs ?? 1_500;
        const started = observer.now();
        let lastActivityAt = started;
        let logActivity = await observer.logActivity();
        let peerChangeAt = peer.lastChangeAt();
        while (observer.now() - started < (this.options.settleMaxMs ?? 15_000)) {
            const events = await observer.takeRecorderEvents();
            this.changes.push(...events.changes);
            const nextLogActivity = await observer.logActivity();
            const nextPeerChangeAt = peer.lastChangeAt();
            if (
                events.changes.length > 0 ||
                events.saves > 0 ||
                nextLogActivity !== logActivity ||
                nextPeerChangeAt !== peerChangeAt
            ) {
                lastActivityAt = observer.now();
                logActivity = nextLogActivity;
                peerChangeAt = nextPeerChangeAt;
            }
            if (observer.now() - lastActivityAt >= quietMs) return;
            await delay(this.options.pollMs ?? 100);
        }
    }

    /**
     * One drag of at least two grid steps, checked in the room, tried twice.
     * The page exposes no command stack, so a wedge is inferred from it.
     */
    private async followUp(): Promise<FollowUp> {
        try {
            return { result: await this.probe() };
        } catch (error) {
            return { result: "probeFailed", error: message(error) };
        }
    }

    private async probe(): Promise<FollowUpResult> {
        const { observer, peer, gestures } = this.ports;
        const { followUp } = this.options.fixture;
        if (!isDiagramText(peer.text()) || (await observer.readOnlyBanner()) !== null) {
            return "notProbed";
        }
        const home = shapeBoundsIn(this.options.fixtureText, followUp)?.y ?? 0;
        for (let attempt = 0; attempt < 2; attempt++) {
            const before = shapeBoundsIn(peer.text(), followUp);
            if (!before) return "notProbed";
            const from = observer.now();
            const dy = towardHome(peer.text(), followUp, "y", home, FOLLOW_UP_DISTANCE);
            // A selected neighbour's context pad can cover the follow-up element.
            await gestures.clickEmptyCanvas();
            await gestures.drag(followUp, 0, dy);
            const landed = await this.waitFor(
                async () => shapeBoundsIn(peer.text(), followUp)?.y !== before.y,
                this.options.followUpWaitMs ?? FOLLOW_UP_WAIT_MS,
            );
            await this.settle();
            if (landed) return "landed";
            if ((await observer.ourLog(from, observer.now())).some(isOurWarning)) return "lost";
        }
        return "noEffect";
    }

    private async freshStart(): Promise<void> {
        const { gestures, peer } = this.ports;
        await gestures.closeEditors();
        if (peer.text() !== this.options.fixtureText) peer.write(this.options.fixtureText);
        await delay(500);
        await gestures.openModel();
        await this.settle();
        // After the settle: our editor fits a large diagram to the canvas once it is drawn.
        await gestures.reveal(Object.values(this.options.fixture));
        this.needsFreshStart = false;
    }

    /** designIQ saves about 0.3 s after the follow-up drag, so the drag's 1.5 s settle usually covers that save. */
    private async chainSince(from: number): Promise<ChainAfterFollowUp> {
        const { observer } = this.ports;
        return {
            rendererLog: await observer.rendererLog(from, observer.now()),
            tabDirty: await observer.tabDirty(),
            documentDirty: (await observer.documentState())?.isDirty ?? false,
        };
    }

    private async uncleanStart(): Promise<UncleanStart | null> {
        const { observer, peer } = this.ports;
        return uncleanStartOf({
            roomText: peer.text(),
            document: await observer.documentState(),
            tabDirty: await observer.tabDirty(),
            canvas: await observer.canvas(),
            rendererLogSinceTry: await observer.rendererLog(
                this.previousTryEndedAt,
                observer.now(),
            ),
        });
    }

    /** designIQ's binding brings a diverged document back on the next room change. */
    private async converge(tryIndex: number): Promise<void> {
        const { peer, observer } = this.ports;
        try {
            peer.write(renameIn(peer.text(), this.options.fixture.peers, `Converge ${tryIndex}`));
            await this.settle();
            const document = await observer.documentState();
            if (document?.text !== peer.text()) this.needsFreshStart = true;
        } catch {
            this.needsFreshStart = true;
        }
    }
}
