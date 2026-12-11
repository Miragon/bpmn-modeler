import {
    criterionVerdicts,
    type CriterionStatus,
    type DetectorCheck,
    type RunTally,
    type ScenarioTally,
} from "./runTally";
import { RUN_LIMITS, SCENARIO_FACTS } from "./scenarioCatalog";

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

export interface RunFacts {
    readonly designIq: DesignIqFacts;
    readonly ours: { readonly commit: string; readonly dirty: boolean; readonly version: string };
    readonly vscode: { readonly version: string; readonly platform: string };
    readonly startedAt: string;
    readonly durationMs: number;
    readonly detectors: DetectorCheck;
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

function lostCell(tally: ScenarioTally): string {
    if (!SCENARIO_FACTS[tally.scenario].localEdit) return "-";
    const visible =
        tally.lostVisibly.newNotice +
        tally.lostVisibly.coveredByOpenNotice +
        tally.lostVisibly.logOnly;
    return `${visible + tally.lostSilently} (${tally.lostSilently} silent, ${visible} visible)`;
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

function median(values: readonly number[]): number | null {
    if (values.length === 0) return null;
    const sorted = [...values].sort((left, right) => left - right);
    return sorted[Math.floor(sorted.length / 2)];
}

function detailLines(tally: ScenarioTally): string[] {
    const lines: string[] = [];
    const visible = tally.lostVisibly;
    if (visible.newNotice + visible.coveredByOpenNotice + visible.logOnly > 0) {
        lines.push(
            `lost visibly: ${visible.newNotice} with a new notice, ${visible.coveredByOpenNotice} covered by an open notice, ${visible.logOnly} in the log only`,
        );
    }
    if (tally.scenario === "race-band") {
        lines.push(
            `band hits: ${tally.bandHits} designIQ refusals in ${tally.tries} aimed tries (refusals ${tally.refusals.total}, ours ${tally.refusals.ours}); ${tally.bandHitReverts} of the hits reverted the peer's change`,
        );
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
        const { localUndone, peerReverted, both, nothing } = tally.undo;
        lines.push(
            `Ctrl+Z undid: our edit only ${localUndone}, the peer's change only ${peerReverted}, both ${both}, nothing ${nothing}`,
        );
    }
    if (tally.diverged > 0) lines.push(`document and room diverged after ${tally.diverged} tries`);
    if (tally.followUpLost > 0) {
        lines.push(`follow-up drag lost with a log line in ${tally.followUpLost} tries`);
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
        ...tally.scenarios.flatMap(({ scenario }) => SCENARIO_FACTS[scenario].limits),
        ...RUN_LIMITS,
    ];
    return [
        `designIQ  ${designIqLine(facts)}`,
        `          designIQ VS Code extension ${facts.designIq.extensionVersion}, Live Host from the same commit, Node ${facts.designIq.nodeVersion}`,
        `ours      vs-code-bpmn-modeler ${facts.ours.version} at ${short(facts.ours.commit)}${facts.ours.dirty ? " (uncommitted changes)" : ""}`,
        `VS Code ${facts.vscode.version} ${facts.vscode.platform}; started ${facts.startedAt}; ${tries} tries in ${duration(facts.durationMs)}`,
        "",
        ...table([HEADER, ...tally.scenarios.map(scenarioRow)]),
        "",
        ...tally.scenarios.flatMap(detailLines),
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
    return table([
        row("", ({ facts }) => facts.designIq.stateSpec),
        row("commit", ({ facts }) => short(facts.designIq.commit)),
        count("tries", (scenario) => scenario.tries),
        count("edits lost silently", (scenario) => scenario.lostSilently),
        count(
            "edits lost visibly",
            ({ lostVisibly }) =>
                lostVisibly.newNotice + lostVisibly.coveredByOpenNotice + lostVisibly.logOnly,
        ),
        count("peer changes reverted", (scenario) => scenario.peerReverted),
        count("race band: designIQ hits", (scenario) => scenario.bandHits),
        count("race band: hits reverted", (scenario) => scenario.bandHitReverts),
        count(
            "Ctrl+Z reverted the peer",
            (scenario) => scenario.undo.peerReverted + scenario.undo.both,
        ),
        count("wedged", (scenario) => scenario.wedged),
        count("blank canvases", (scenario) => scenario.blankCanvases),
        count("stuck overlays", (scenario) => scenario.stuckOverlays),
        count("File Modified Since", (scenario) => scenario.fileModifiedSince),
        count("tabs left dirty", (scenario) => scenario.tabsLeftDirty),
        count("harness errors", (scenario) => scenario.harnessErrors),
        ...[0, 1, 2].map((index) =>
            row(
                `criterion ${criteria[0][index].criterion}`,
                (_summary) => STATUS_TEXT[criteria[summaries.indexOf(_summary)][index].status],
            ),
        ),
    ]).join("\n");
}
