import type { CriterionStatus } from "./criterionVerdict";
import {
    criterionVerdicts,
    type DetectorCheck,
    type RunTally,
    type ScenarioTally,
} from "./runTally";
import type { DragDelta } from "./dragDelta";
import type { FixtureName } from "./fixtureCatalog";
import { isPanelCrossing, type PanelTiming } from "./panelCrossing";
import { PEER_SHOWN_WAIT_MS } from "./peerShown";
import { msText, toTenthMs } from "./milliseconds";
import type { NoticeNamer } from "./noticeNaming";
import type { RoomWinner } from "./sameElement";
import {
    AIM_TEXT,
    CROSSED_ORDERS,
    CROSSING_VERDICTS,
    type CrossingVerdict,
    NAMED_BY_TEXT,
    ORDER_TEXT,
    PATH_TEXT,
    ROOM_WINNERS,
    VERDICT_TEXT,
    WINNER_TEXT,
} from "./sameElementText";
import { limitsOf, RUN_LIMITS } from "./scenarioCatalog";
import { median, nearestRankPercentile, shownTimeSummary } from "./statistics";

export interface DesignIqFacts {
    /** As given on the command line, such as `main+531+532` or `.`. */
    readonly stateSpec: string;
    /** `null` for the checkout as it is. */
    readonly baseRef: string | null;
    readonly baseCommit: string;
    readonly baseDescribe: string | null;
    readonly merged: readonly { readonly label: string; readonly commit: string }[];
    readonly commit: string;
    readonly dirty: boolean;
    readonly extensionVersion: string;
    readonly nodeVersion: string;
}

interface RunFacts {
    readonly designIq: DesignIqFacts;
    readonly ours: { readonly commit: string; readonly dirty: boolean; readonly version: string };
    readonly vscode: { readonly version: string; readonly platform: string };
    readonly startedAt: string;
    readonly durationMs: number;
    readonly detectors: DetectorCheck;
    /** The designIQ band hits the race band was asked to go on for, or `null`. */
    readonly untilBandHits: number | null;
    readonly fixture: {
        readonly name: FixtureName;
        readonly bytes: number;
        readonly shapes: number;
        /** Generated and written as our editor writes it, rather than a committed file. */
        readonly generated: boolean;
    };
}

export interface StateSummary {
    readonly facts: RunFacts;
    readonly tally: RunTally;
}

const short = (commit: string) => commit.slice(0, 7);

function duration(ms: number): string {
    const seconds = Math.round(ms / 1000);
    const minutes = Math.floor(seconds / 60);
    return minutes > 0 ? `${minutes} min ${seconds % 60} s` : `${seconds} s`;
}

const STATUS_TEXT: Record<CriterionStatus, string> = {
    met: "met",
    notMet: "not met",
    notMeasured: "not measured",
};

function designIqLine({ designIq }: RunFacts): string {
    const head = `${designIq.stateSpec} = ${short(designIq.commit)}`;
    if (designIq.baseRef === null) {
        return `${head} (the checkout as it is${designIq.dirty ? ", with uncommitted changes" : ""})`;
    }
    const base = `base ${designIq.baseRef} ${short(designIq.baseCommit)}${designIq.baseDescribe ? `, ${designIq.baseDescribe}` : ""}`;
    const merged = designIq.merged.length
        ? `; merged ${designIq.merged.map(({ label, commit }) => `${label} ${short(commit)}`).join(", ")}`
        : "";
    return `${head} (${base}${merged})`;
}

function fixtureLine({ fixture }: RunFacts): string {
    const origin = fixture.generated ? ", generated, written as our editor writes it" : "";
    return `${fixture.name} (${fixture.shapes} shapes, ${Math.round(fixture.bytes / 1024)} KiB${origin})`;
}

const seconds = (ms: number) => `${ms / 1000} s`;

function shownMsText(rank: number | "aboveTimeout" | null): string {
    if (rank === "aboveTimeout") return `above ${seconds(PEER_SHOWN_WAIT_MS)}`;
    return rank === null ? "-" : `${rank} ms`;
}

function peerShownLine(tally: ScenarioTally): string | null {
    const samples = tally.peerShownSamples;
    if (samples.length === 0 && tally.peerShownUntimed === 0) return null;
    const { notShown, medianMs, p95Ms } = shownTimeSummary(samples);
    const uncertainty = median(tally.clockUncertaintiesMs);
    return [
        `peer's change shown: median ${shownMsText(medianMs)}, p95 ${shownMsText(p95Ms)} over ${samples.length} tries`,
        ...(uncertainty !== null
            ? [
                  `page clock within ± ${toTenthMs(uncertainty)} ms (median), ± ${toTenthMs(Math.max(...tally.clockUncertaintiesMs))} ms at most`,
              ]
            : []),
        ...(notShown > 0 ? [`${notShown} not shown within ${seconds(PEER_SHOWN_WAIT_MS)}`] : []),
        ...(tally.peerShownUntimed > 0
            ? [`${tally.peerShownUntimed} drawn but not timed: the page's clock could not be read`]
            : []),
    ].join("; ");
}

const PANEL_TIMING_TEXT: Record<PanelTiming, string> = {
    crossedFieldKept: "the field showed our value",
    crossedFieldReplaced: "another value",
    committedBeforePeer: "committed before the peer",
    peerBeforeTyped: "peer before the typing ended",
    notShown: "not shown",
};

/** In the order of `text`, which names every kind, so a new kind cannot drop out of the totals. */
function countsOf<Kind extends string>(
    counts: Record<Kind, number>,
    text: Record<Kind, string>,
): { readonly kind: Kind; readonly count: number }[] {
    return (Object.keys(text) as Kind[]).map((kind) => ({ kind, count: counts[kind] ?? 0 }));
}

const totalOfCounts = (counts: readonly { readonly count: number }[]) =>
    counts.reduce((total, { count }) => total + count, 0);

const countsText = <Kind extends string>(
    counts: readonly { readonly kind: Kind; readonly count: number }[],
    text: Record<Kind, string>,
) => counts.map(({ kind, count }) => `${text[kind]} ${count}`).join(", ");

function crossingLine({ panelTimings }: ScenarioTally): string | null {
    const counts = countsOf(panelTimings, PANEL_TIMING_TEXT);
    const total = totalOfCounts(counts);
    if (total === 0) return null;
    const crossings = counts.filter(({ kind }) => isPanelCrossing(kind));
    const others = counts.filter(({ kind }) => !isPanelCrossing(kind));
    return `crossings: ${totalOfCounts(crossings)} of ${total} (the peer's change painted while our value waited in the debounce: ${countsText(crossings, PANEL_TIMING_TEXT)}); ${countsText(others, PANEL_TIMING_TEXT)}`;
}

const DRAG_DELTA_TEXT: Record<DragDelta, string> = {
    asDragged: "as dragged",
    partial: "partial",
    overshot: "overshot",
    reversed: "reversed",
    offAxis: "off axis",
    notMoved: "not moved",
};

function dropLine({ dragDeltas }: ScenarioTally): string | null {
    const counts = countsOf(dragDeltas, DRAG_DELTA_TEXT);
    const total = totalOfCounts(counts);
    if (total === 0) return null;
    const others = counts.filter(({ kind }) => kind !== "asDragged");
    return `drop as dragged ${dragDeltas.asDragged} of ${total} (${countsText(others, DRAG_DELTA_TEXT)})`;
}

function table(rows: readonly (readonly string[])[]): string[] {
    const widths = rows[0].map((_, column) =>
        Math.max(...rows.map((row) => (row[column] ?? "").length)),
    );
    return rows.map((row) =>
        row
            .map((cell, column) => (column === row.length - 1 ? cell : cell.padEnd(widths[column])))
            .join("  ")
            .trimEnd(),
    );
}

/** The user sees no notice for a loss that only our log names. */
const lostSilently = (tally: ScenarioTally) => tally.lostLogOnly + tally.lostSilently;

function lostCell(tally: ScenarioTally): string {
    if (tally.localEdits + tally.notMade === 0) return "-";
    const silent = lostSilently(tally);
    return `${silent + tally.lostWithNotice} (${silent} silent, ${tally.lostWithNotice} with a notice)`;
}

function scenarioRow(tally: ScenarioTally): string[] {
    const notices = Object.values(tally.noticesByKind).reduce(
        (total, count) => total + (count ?? 0),
        0,
    );
    return [
        tally.scenario,
        String(tally.tries),
        lostCell(tally),
        String(tally.peerReverted),
        String(tally.wedged),
        String(tally.blankCanvases),
        String(tally.stuckOverlays),
        String(tally.fileModifiedSince),
        String(tally.tabsLeftDirty),
        String(notices),
        String(tally.notMade),
        String(tally.harnessErrors),
    ];
}

const HEADER = [
    "scenario",
    "tries",
    "edits lost",
    "peer reverted",
    "wedged",
    "blank",
    "overlays",
    "File Modified Since",
    "tab dirty",
    "notices",
    "not made",
    "harness errors",
];

function detailLines(tally: ScenarioTally, untilBandHits: number | null): string[] {
    const lines: string[] = [];
    if (lostSilently(tally) > 0) {
        lines.push(
            `lost silently: ${tally.lostLogOnly} in our log only, ${tally.lostSilently} not logged either`,
        );
    }
    if (tally.scenario === "race-band") {
        lines.push(
            `band hits: ${tally.bandHits} designIQ refusals in ${tally.tries} aimed tries (refusals ${tally.refusals.total}, ours ${tally.refusals.ours}); ${tally.bandHitReverts} of the hits reverted the peer's change`,
        );
        if (untilBandHits !== null && tally.bandHits < untilBandHits) {
            lines.push(
                `asked for ${untilBandHits} designIQ band hits, got ${tally.bandHits} in ${tally.tries + tally.harnessErrors} tries: --max-tries ended the run`,
            );
        }
        const offset = median(tally.offsetsMs);
        if (offset !== null) {
            lines.push(
                `measured offsets (peer's change minus ours): median ${offset.toFixed(1)} ms over ${tally.offsetsMs.length} tries`,
            );
        }
    } else if (tally.refusals.total > 0) {
        lines.push(`refusals ${tally.refusals.total}, ours ${tally.refusals.ours}`);
    }
    if (tally.scenario === "undo-after-peer") {
        const { cleared, lost, localUndone, peerReverted, both, localNotInRoom } = tally.undo;
        const afterOwnEdit = tally.undoAfterOwnEdit;
        const proof = tally.undoProof;
        lines.push(
            `both Ctrl+Z keys shown to reach the editor in ${proof.arrived} tries, no sign of one in ${proof.silent}, not judged in ${proof.notJudged}`,
            `Ctrl+Z after the peer's change: told the undo history was reset ${cleared}, nothing undone and no hint ${lost}, undid our edit only ${localUndone}, the peer's change only ${peerReverted}, both ${both}; our edit not in the room before the key ${localNotInRoom}`,
            `Ctrl+Z after our own edit on top undid: our edit only ${afterOwnEdit.localUndone}, the peer's change only ${afterOwnEdit.peerReverted}, both ${afterOwnEdit.both}, nothing ${afterOwnEdit.nothing}; our edit not in the room before the key ${afterOwnEdit.localNotInRoom}`,
        );
    }
    lines.push(...sameElementLines(tally), ...mergeCostLines(tally));
    for (const line of [peerShownLine(tally), crossingLine(tally), dropLine(tally)]) {
        if (line !== null) lines.push(line);
    }
    if (tally.diverged > 0) lines.push(`document and room diverged after ${tally.diverged} tries`);
    if (tally.followUpLost > 0) {
        lines.push(`follow-up drag lost with a log line in ${tally.followUpLost} tries`);
    }
    if (tally.followUpFailed > 0) {
        lines.push(`follow-up drag could not be made in ${tally.followUpFailed} tries`);
    }
    if (tally.followUpFileModifiedSince + tally.followUpTabsLeftDirty > 0) {
        lines.push(
            `after the follow-up drag: ${tally.followUpFileModifiedSince} "File Modified Since", ${tally.followUpTabsLeftDirty} tries left the tab dirty`,
        );
    }
    for (const [reason, count] of Object.entries(tally.uncleanStarts)) {
        lines.push(`started unclean, the previous try left ${reason}: ${count} tries`);
    }
    if (tally.saveErrors > tally.fileModifiedSince) {
        lines.push(`other save errors: ${tally.saveErrors - tally.fileModifiedSince}`);
    }
    const markers = Object.entries(tally.overlayMarkers);
    if (markers.length > 0) {
        lines.push(
            `overlays: ${markers.map(([marker, count]) => `${marker} ${count}`).join(", ")}`,
        );
    }
    for (const [finding, count] of Object.entries(tally.findings)) {
        lines.push(`finding: ${finding} in ${count} tries`);
    }
    if (tally.pageErrors > 0) lines.push(`page errors: ${tally.pageErrors}`);
    for (const { text, count } of tally.noticeTexts) lines.push(`${count}× ${text}`);
    return lines.map((line) => `  ${tally.scenario}: ${line}`);
}

const countList = <Key extends string>(
    counts: Partial<Record<Key, number>>,
    text: (key: Key) => string,
) =>
    (Object.entries(counts) as [Key, number | undefined][])
        .filter(([, count]) => (count ?? 0) > 0)
        .map(([key, count]) => `${text(key)} ${count}`)
        .join(", ");

function sameElementAimLine({ sameElement }: ScenarioTally): string {
    const crossings = CROSSED_ORDERS.flatMap((order) => {
        const paths = countList(sameElement.paths[order], (path) => PATH_TEXT[path]);
        return paths ? [`${ORDER_TEXT[order]} (${paths})`] : [];
    });
    const dropReasons = countList(sameElement.dropReasons, (reason) => reason);
    const missed = countList(sameElement.aimsMissed, (reason) => reason);
    const noCrossing = countList(sameElement.noCrossing, (path) => PATH_TEXT[path]);
    return [
        `aim: ${countList(sameElement.aims, (aim) => AIM_TEXT[aim])}`,
        ...(crossings.length > 0 ? [`crossings: ${crossings.join(", ")}`] : []),
        ...(dropReasons ? [`drop reasons: ${dropReasons}`] : []),
        ...(noCrossing ? [`no crossing: ${noCrossing}${missed ? ` (${missed})` : ""}`] : []),
        ...(sameElement.lastAimDelayMs !== null
            ? [
                  `staircase at ${sameElement.lastAimDelayMs >= 0 ? "+" : ""}${sameElement.lastAimDelayMs} ms`,
              ]
            : []),
    ].join("; ");
}

function sameElementWinnerLine({ sameElement }: ScenarioTally): string {
    const { room, document, canvas } = sameElement.winners;
    const canvasByRoomWinner: Partial<Record<RoomWinner, number>> = canvas;
    const mixedNames = [
        ...new Set(Object.values(sameElement.mixedNames).flatMap((names) => names ?? [])),
    ];
    const winners = ROOM_WINNERS.map((winner) => {
        const counts = [room, document, canvasByRoomWinner].map((view) => view[winner] ?? 0);
        if (counts.every((count) => count === 0)) return null;
        const names =
            winner === "mixed" && mixedNames.length > 0
                ? ` (${mixedNames.map((name) => JSON.stringify(name)).join(", ")})`
                : "";
        return `${WINNER_TEXT[winner]} ${counts.join("/")}${names}`;
    }).filter((text): text is string => text !== null);
    return `winner room/document/canvas: ${winners.join(", ")}`;
}

const medianAndP95 = (samples: readonly number[]) =>
    `median ${msText(median(samples))}, p95 ${msText(nearestRankPercentile(samples, 0.95))}`;

function forcedLossLines({ forcedLosses }: ScenarioTally): string[] {
    if (forcedLosses.drops === 0) return [];
    const by = countList<NoticeNamer>(forcedLosses.namedBy, (key) => NAMED_BY_TEXT[key]);
    const lines = [
        `notice named the element in ${forcedLosses.named} of ${forcedLosses.drops} drops${by ? ` (by ${by})` : ""}, elements not edited too in ${forcedLosses.namedOthersToo}, our typed text in ${forcedLosses.namedTypedText}; with a notice that names nothing ${forcedLosses.unnamed}; no notice ${forcedLosses.withoutNotice}`,
    ];
    if (forcedLosses.dropToNoticeMs.length > 0) {
        lines.push(
            `drop log line to notice: ${medianAndP95(forcedLosses.dropToNoticeMs)} over ${forcedLosses.dropToNoticeMs.length} drops (clock ± ${msText(median(forcedLosses.clockUncertaintiesMs))}); gesture to notice: ${medianAndP95(forcedLosses.gestureToNoticeMs)}`,
        );
    }
    if (forcedLosses.clockUnusable > 0) {
        lines.push(
            `${forcedLosses.clockUnusable} drops not timed: the clocks put the notice before the drop`,
        );
    }
    return lines;
}

function sameElementLines(tally: ScenarioTally): string[] {
    if (Object.keys(tally.sameElement.aims).length === 0) return [];
    return [sameElementAimLine(tally), sameElementWinnerLine(tally), ...forcedLossLines(tally)];
}

const fullImportCount = ({ mergeCost }: ScenarioTally) =>
    Object.values(mergeCost.fullImports).reduce((total, count) => total + count, 0);

function mergeCostLines(tally: ScenarioTally): string[] {
    const { mergeMs, inParts, outcomes, fullImports } = tally.mergeCost;
    const imports = fullImportCount(tally);
    const text = (key: string) => key;
    return [
        mergeMs.length === 0
            ? "merges of crossing edits: none logged"
            : `merges of crossing edits: ${mergeMs.length}, median ${msText(median(mergeMs))}, at most ${msText(Math.max(...mergeMs))}, tried in parts ${inParts}; ${countList(outcomes, text)}`,
        imports === 0
            ? "full imports: none logged"
            : `full imports: ${imports} (${countList(fullImports, text)})`,
    ];
}

function blindDetectors(detectors: DetectorCheck): string[] {
    return [
        ...(detectors.refusalLog
            ? []
            : [
                  "refusal detector blind: VS Code's renderer log showed no refused edit the soak caused",
              ]),
        ...(detectors.noticeDom
            ? []
            : ["notice detector blind: the toast the soak showed was not seen"]),
        ...(detectors.saveErrorLog
            ? []
            : ["save-error detector blind: the failed save the soak caused was not logged"]),
    ];
}

export function formatRunSummary({ facts, tally }: StateSummary): string {
    const tries = tally.scenarios.reduce(
        (total, scenario) => total + scenario.tries + scenario.harnessErrors,
        0,
    );
    const verdicts = criterionVerdicts(tally, facts.detectors);
    const notMeasured = [
        ...verdicts.flatMap(({ criterion, lines }) =>
            lines
                .filter((line) => line.startsWith("not measured: "))
                .map((line) => `criterion ${criterion}: ${line.slice("not measured: ".length)}`),
        ),
        ...blindDetectors(facts.detectors),
        ...limitsOf(
            tally.scenarios.map(({ scenario }) => scenario),
            facts.fixture.bytes,
        ),
        ...RUN_LIMITS,
    ];
    return [
        `designIQ  ${designIqLine(facts)}`,
        `          designIQ VS Code extension ${facts.designIq.extensionVersion}, Live Host from the same commit, Node ${facts.designIq.nodeVersion}`,
        `ours      vs-code-bpmn-modeler ${facts.ours.version} at ${short(facts.ours.commit)}${facts.ours.dirty ? " (uncommitted changes)" : ""}`,
        `fixture   ${fixtureLine(facts)}`,
        `VS Code ${facts.vscode.version} ${facts.vscode.platform}; started ${facts.startedAt}; ${tries} tries in ${duration(facts.durationMs)}`,
        "",
        ...table([HEADER, ...tally.scenarios.map(scenarioRow)]),
        "",
        ...tally.scenarios.flatMap((scenario) => detailLines(scenario, facts.untilBandHits)),
        "",
        ...verdicts.flatMap(({ criterion, status, lines }) => [
            `criterion ${criterion}: ${STATUS_TEXT[status]}`,
            ...lines
                .filter((line) => !line.startsWith("not measured: "))
                .map((line) => `  ${line}`),
        ]),
        "",
        "Not measured:",
        ...notMeasured.map((line) => `  - ${line}`),
    ].join("\n");
}

const totalOf = (tally: RunTally, pick: (scenario: ScenarioTally) => number) =>
    tally.scenarios.reduce((total, scenario) => total + pick(scenario), 0);

/** Two or more states in columns, one row per count. */
export function formatSideBySide(summaries: readonly StateSummary[]): string {
    const row = (label: string, cell: (summary: StateSummary) => string) => [
        label,
        ...summaries.map(cell),
    ];
    const count = (label: string, pick: (scenario: ScenarioTally) => number) =>
        row(label, ({ tally }) => String(totalOf(tally, pick)));
    const criteria = summaries.map(({ tally, facts }) => criterionVerdicts(tally, facts.detectors));
    const timedScenarios = [
        ...new Set(
            summaries.flatMap(({ tally }) =>
                tally.scenarios
                    .filter(({ peerShownSamples }) => peerShownSamples.length > 0)
                    .map(({ scenario }) => scenario),
            ),
        ),
    ];
    const shownP95 = (summary: StateSummary, scenario: string) => {
        const samples =
            summary.tally.scenarios.find((tally) => tally.scenario === scenario)
                ?.peerShownSamples ?? [];
        return samples.length === 0
            ? "-"
            : shownMsText(shownTimeSummary(samples).p95Ms).replace(/ ms$/, "");
    };
    const sameElementCount = (verdict: CrossingVerdict) => (scenario: ScenarioTally) =>
        (scenario.sameElement.verdicts.peerFirst[verdict] ?? 0) +
        (scenario.sameElement.verdicts.oursFirst[verdict] ?? 0);
    const noticeP95 = ({ tally }: StateSummary) => {
        const samples = tally.scenarios.flatMap(({ forcedLosses }) => forcedLosses.dropToNoticeMs);
        const p95 = nearestRankPercentile(samples, 0.95);
        return p95 === null ? "-" : String(toTenthMs(p95));
    };
    const mergeTime =
        (pick: (samples: readonly number[]) => number | null) =>
        ({ tally }: StateSummary) => {
            const samples = tally.scenarios.flatMap(({ mergeCost }) => mergeCost.mergeMs);
            return samples.length === 0 ? "-" : String(pick(samples));
        };
    return table([
        row("", ({ facts }) => facts.designIq.stateSpec),
        row("commit", ({ facts }) => short(facts.designIq.commit)),
        count("tries", (scenario) => scenario.tries),
        count("edits lost silently", lostSilently),
        count("edits lost with a notice", (scenario) => scenario.lostWithNotice),
        count("peer changes reverted", (scenario) => scenario.peerReverted),
        count("race band: designIQ hits", (scenario) => scenario.bandHits),
        count("race band: hits reverted", (scenario) => scenario.bandHitReverts),
        count(
            "Ctrl+Z reverted the peer",
            (scenario) =>
                scenario.undo.peerReverted +
                scenario.undo.both +
                scenario.undoAfterOwnEdit.peerReverted +
                scenario.undoAfterOwnEdit.both,
        ),
        count("Ctrl+Z shown to reach the editor", (scenario) => scenario.undoProof.arrived),
        count("wedged", (scenario) => scenario.wedged),
        count("follow-up drag not made", (scenario) => scenario.followUpFailed),
        count("blank canvases", (scenario) => scenario.blankCanvases),
        count("stuck overlays", (scenario) => scenario.stuckOverlays),
        count("File Modified Since", (scenario) => scenario.fileModifiedSince),
        count("tabs left dirty", (scenario) => scenario.tabsLeftDirty),
        count(
            "after the follow-up: File Modified Since",
            (scenario) => scenario.followUpFileModifiedSince,
        ),
        count("after the follow-up: tabs left dirty", (scenario) => scenario.followUpTabsLeftDirty),
        count("tries started on a dirty tab", (scenario) => scenario.dirtyStarts),
        count("harness errors", (scenario) => scenario.harnessErrors),
        ...CROSSING_VERDICTS.map((verdict) =>
            count(`same element: ${VERDICT_TEXT[verdict]}`, sameElementCount(verdict)),
        ),
        row("notice after the drop p95 (ms)", noticeP95),
        row("merge of a crossing edit, median (ms)", mergeTime(median)),
        row(
            "merge of a crossing edit, at most (ms)",
            mergeTime((samples) => Math.max(...samples)),
        ),
        count("merges tried in parts", ({ mergeCost }) => mergeCost.inParts),
        count("full imports", fullImportCount),
        ...timedScenarios.map((scenario) =>
            row(`${scenario}: peer shown p95 (ms)`, (summary) => shownP95(summary, scenario)),
        ),
        ...criteria[0].map(({ criterion }) =>
            row(`criterion ${criterion}`, (summary) => {
                const verdict = criteria[summaries.indexOf(summary)].find(
                    (candidate) => candidate.criterion === criterion,
                );
                return verdict ? STATUS_TEXT[verdict.status] : "-";
            }),
        ),
    ]).join("\n");
}
