import { isDiagramText, renameIn, shapeBoundsIn } from "../domain/bpmnTextFacts";
import { classifyTry, type TryVerdict } from "../domain/tryClassification";
import type { FollowUpResult, TryObservation } from "../domain/tryObservation";
import type { DocumentChange } from "../port/ChainObserver";
import type { Scenario, ScenarioPorts, TryContext, TryOutcome } from "./Scenario";

// No scenario moves it, and nothing sits next to it whose hit area could take the press.
export const FOLLOW_UP_ELEMENT = "StartEvent_OrderReceived";
const FOLLOW_UP_HOME_Y = 182;
const FOLLOW_UP_DISTANCE = 30;
const FOLLOW_UP_WAIT_MS = 3_000;

export interface RunnerOptions {
    /** The text every fresh start writes into the room: the committed fixture. */
    readonly fixtureText: string;
    readonly settleQuietMs?: number;
    readonly settleMaxMs?: number;
    readonly pollMs?: number;
    /** How long the follow-up drag may take to reach the room. */
    readonly followUpWaitMs?: number;
    /** Gets each try as it is judged, before anything is reset. */
    readonly onTry: (observation: TryObservation, verdict: TryVerdict) => Promise<void>;
    readonly log: (line: string) => void;
}

export interface ScenarioRun {
    readonly scenario: Scenario;
    readonly tries: number;
    /** Goes on past `tries` until this many designIQ band hits, capped by `maxTries`. */
    readonly untilBandHits?: number | null;
    readonly maxTries?: number | null;
}

const delay = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

const message = (error: unknown) =>
    error instanceof Error
        ? (error.stack ?? error.message).split("\n").slice(0, 3).join(" | ")
        : String(error);

/**
 * Runs the tries of each scenario against the chain: a clean start, the
 * scenario's act, a settle, one follow-up drag, the observation and its verdict.
 */
export class ScenarioRunner {
    private changes: DocumentChange[] = [];
    private needsFreshStart = true;
    private lastOurNoticeAt: number | null = null;

    constructor(
        private readonly ports: ScenarioPorts,
        private readonly options: RunnerOptions,
    ) {}

    async run(runs: readonly ScenarioRun[]): Promise<TryVerdict[]> {
        const verdicts: TryVerdict[] = [];
        for (const { scenario, tries, untilBandHits, maxTries } of runs) {
            this.needsFreshStart = true;
            let bandHits = 0;
            for (let tryIndex = 0; ; tryIndex++) {
                const wantsMore =
                    tryIndex < tries ||
                    (untilBandHits != null &&
                        bandHits < untilBandHits &&
                        tryIndex < (maxTries ?? tries));
                if (!wantsMore) break;
                const verdict = await this.runTry(scenario, tryIndex);
                if (verdict.band === "hit") bandHits += 1;
                verdicts.push(verdict);
            }
        }
        return verdicts;
    }

    private async runTry(scenario: Scenario, tryIndex: number): Promise<TryVerdict> {
        const { observer } = this.ports;
        const findings: string[] = [];
        let startedAt = observer.now();
        let outcome: TryOutcome | undefined;
        let harnessError: string | undefined;
        try {
            if (scenario.freshEditorPerTry || this.needsFreshStart) {
                await this.freshStart();
            } else if (!(await this.isCleanStart())) {
                findings.push("start recovered: the previous try left the chain unclean");
                await this.freshStart();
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
        const observation = await this.observe(
            scenario,
            tryIndex,
            startedAt,
            outcome,
            findings,
            harnessError,
        );
        const verdict = classifyTry(observation);
        const ourNotice = verdict.notices.map(({ kind }) => kind).lastIndexOf("ourDroppedEdit");
        if (ourNotice >= 0) this.lastOurNoticeAt = observation.notices[ourNotice].at;
        await this.options.onTry(observation, verdict);
        this.options.log(
            `${scenario.name} #${tryIndex}: ${verdict.harnessError ? `harness error ${verdict.harnessError}` : `local ${verdict.local}, peer ${verdict.peer}${verdict.band ? `, band ${verdict.band}` : ""}${verdict.wedged ? ", WEDGED" : ""}`}`,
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
        findings: string[],
        harnessError: string | undefined,
    ): Promise<TryObservation> {
        const { observer, peer } = this.ports;
        try {
            const roomText = peer.text();
            const settled = { roomText, changes: [...this.changes] };
            const document = await observer.documentState();
            const tabDirty = await observer.tabDirty();
            const canvas = await observer.canvas();
            const followUp: FollowUpResult = harnessError ? "notProbed" : await this.followUp();
            const endedAt = observer.now();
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
                ...(outcome?.undo ? { undo: outcome.undo } : {}),
                roomText,
                document,
                tabDirty,
                canvas,
                notices: await observer.notices(startedAt),
                ourNoticeShownBefore: this.lastOurNoticeAt,
                ourLog: await observer.ourLog(startedAt, endedAt),
                rendererLog: await observer.rendererLog(startedAt, endedAt),
                pageErrors: await observer.pageErrors(startedAt),
                followUp,
                documentTimeline: this.changes,
                findings: [...findings, ...(outcome?.findings ?? [])],
            };
        } catch (error) {
            return {
                scenario: scenario.name,
                tryIndex,
                startedAt,
                endedAt: observer.now(),
                harnessError: harnessError ?? `observing the try failed: ${message(error)}`,
                roomText: "",
                document: null,
                tabDirty: false,
                canvas: { shapes: 0, containerArea: 0, overlays: [] },
                notices: [],
                ourNoticeShownBefore: null,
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
    private async followUp(): Promise<FollowUpResult> {
        const { observer, peer, gestures } = this.ports;
        if (!isDiagramText(peer.text()) || (await observer.readOnlyBanner()) !== null) {
            return "notProbed";
        }
        for (let attempt = 0; attempt < 2; attempt++) {
            const before = shapeBoundsIn(peer.text(), FOLLOW_UP_ELEMENT);
            if (!before) return "notProbed";
            const from = observer.now();
            const dy = before.y > FOLLOW_UP_HOME_Y ? -FOLLOW_UP_DISTANCE : FOLLOW_UP_DISTANCE;
            // A selected neighbour's context pad covers the end event.
            await gestures.clickEmptyCanvas();
            await gestures.drag(FOLLOW_UP_ELEMENT, 0, dy);
            const landed = await this.waitFor(
                async () => shapeBoundsIn(peer.text(), FOLLOW_UP_ELEMENT)?.y !== before.y,
                this.options.followUpWaitMs ?? FOLLOW_UP_WAIT_MS,
            );
            await this.settle();
            if (landed) return "landed";
            const logged = await observer.ourLog(from, observer.now());
            if (logged.some(({ level }) => level === "warning" || level === "error")) return "lost";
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
        this.needsFreshStart = false;
    }

    private async isCleanStart(): Promise<boolean> {
        const { observer, peer } = this.ports;
        const room = peer.text();
        const document = await observer.documentState();
        const canvas = await observer.canvas();
        return (
            document !== null &&
            document.text === room &&
            !document.isDirty &&
            !(await observer.tabDirty()) &&
            isDiagramText(room) &&
            canvas.shapes > 0 &&
            canvas.overlays.length === 0
        );
    }

    /** designIQ's binding brings a diverged document back on the next room change. */
    private async converge(tryIndex: number): Promise<void> {
        const { peer, observer } = this.ports;
        try {
            peer.write(renameIn(peer.text(), "Task_CheckOrder", `Converge ${tryIndex}`));
            await this.settle();
            const document = await observer.documentState();
            if (document?.text !== peer.text()) this.needsFreshStart = true;
        } catch {
            this.needsFreshStart = true;
        }
    }
}
