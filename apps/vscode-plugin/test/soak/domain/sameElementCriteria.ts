import { type CriterionVerdict, harnessGaps, statusOf, sum } from "./criterionVerdict";
import { msText } from "./milliseconds";
import type { NoticeNamer } from "./noticeNaming";
import type { DetectorCheck, RunTally } from "./runTally";
import { mergedForcedLosses } from "./sameElementTally";
import {
    CROSSED_ORDERS,
    CROSSING_VERDICTS,
    type CrossingVerdict,
    NAMED_BY_TEXT,
    NO_CROSSING_PATHS,
    ORDER_TEXT,
    PATH_TEXT,
    VERDICT_TEXT,
} from "./sameElementText";
import { forcesLoss, isSameElementScenario, SCENARIO_NAMES } from "./scenarioCatalog";
import { median, nearestRankPercentile } from "./statistics";

/** Forced losses whose notice was timed before criterion 1 can read "met". */
export const MIN_FORCED_LOSSES = 100;

/** Crossings of each order before criterion 3 can read "met". */
export const MIN_SAME_ELEMENT_CROSSINGS = 100;

/**
 * #2008 asks for a notice "about 1 s after the drop", but the core alone waits
 * NOTICE_DELAY_MS = 1000 ms, so "within 1 s" can never hold. A proposal until
 * #2008 decides the threshold.
 */
export const NOTICE_P95_PROPOSAL_MS = 1_200;

function timingText(label: string, samples: readonly number[]): string {
    return `${label}: median ${msText(median(samples))}, p95 ${msText(nearestRankPercentile(samples, 0.95))}`;
}

const LOSS_FORCING_SCENARIOS = SCENARIO_NAMES.filter(forcesLoss);

/** Every forced loss gets a notice naming the element, in time; no loss anywhere goes without one. */
export function criterionOne(tally: RunTally, detectors: DetectorCheck): CriterionVerdict {
    const losses = mergedForcedLosses(tally.scenarios.map(({ forcedLosses }) => forcedLosses));
    const logOnly = sum(tally.scenarios, (scenario) => scenario.lostLogOnly);
    const silent = sum(tally.scenarios, (scenario) => scenario.lostSilently);
    const timed = losses.dropToNoticeMs;
    const p95 = nearestRankPercentile(timed, 0.95);
    const namedBy = (Object.entries(losses.namedBy) as [NoticeNamer, number][])
        .map(([by, count]) => `${NAMED_BY_TEXT[by]} ${count}`)
        .join(", ");
    const naming = [
        ...(namedBy ? [`by ${namedBy}`] : []),
        `${losses.namedOthersToo} naming elements not edited too`,
    ].join("; ");
    const lines = [
        `forced losses: ${losses.drops} drops: ${losses.named} with a notice naming the element (${naming}), ${losses.unnamed} with a notice that names nothing, ${losses.withoutNotice} without a notice`,
        ...(timed.length > 0
            ? [
                  `${timingText("notice after the drop", timed)} over ${timed.length} drops (threshold ${NOTICE_P95_PROPOSAL_MS} ms, a proposal); clock ± ${msText(median(losses.clockUncertaintiesMs))} (median)`,
                  timingText("notice after the gesture", losses.gestureToNoticeMs),
              ]
            : []),
        `lost without a notice in all scenarios: ${logOnly + silent} (${logOnly} in our log only)`,
    ];
    const gaps: string[] = [];
    const forcing = tally.scenarios.filter(({ scenario }) => forcesLoss(scenario));
    if (sum(forcing, (scenario) => scenario.tries) === 0) {
        gaps.push(`no loss forced: ${LOSS_FORCING_SCENARIOS.join(", ")} not run`);
    } else if (timed.length < MIN_FORCED_LOSSES) {
        gaps.push(`only ${timed.length} forced losses timed, ${MIN_FORCED_LOSSES} needed`);
    }
    if (losses.clockUnusable > 0) {
        gaps.push(
            `${losses.clockUnusable} drops not timed: the clocks put the notice before the drop`,
        );
    }
    if (!detectors.noticeDom) gaps.push("notice detector blind");
    gaps.push(...harnessGaps(tally));
    const failed =
        logOnly + silent + losses.unnamed + losses.namedOthersToo + losses.withoutNotice > 0 ||
        (p95 !== null && p95 > NOTICE_P95_PROPOSAL_MS);
    return {
        criterion: 1,
        status: statusOf(failed, gaps),
        lines: [...lines, ...gaps.map((gap) => `not measured: ${gap}`)],
    };
}

/** The same element: in every crossing the peer wins everywhere and the user is told. */
export function criterionThree(tally: RunTally): CriterionVerdict {
    const sameElement = tally.scenarios.filter(({ scenario }) => isSameElementScenario(scenario));
    const lines: string[] = [];
    const gaps: string[] = [];
    let failed = false;
    for (const order of CROSSED_ORDERS) {
        const counts = (verdict: CrossingVerdict) =>
            sum(sameElement, ({ sameElement: tallied }) => tallied.verdicts[order][verdict] ?? 0);
        const crossings = sum(sameElement, ({ sameElement: tallied }) =>
            Object.values(tallied.verdicts[order]).reduce(
                (total, count) => total + (count ?? 0),
                0,
            ),
        );
        const mixedNames = sameElement.flatMap(
            ({ sameElement: tallied }) => tallied.mixedNames[order] ?? [],
        );
        const verdicts = CROSSING_VERDICTS.map(
            (verdict) =>
                `${VERDICT_TEXT[verdict]} ${counts(verdict)}${verdict === "mixed" && mixedNames.length > 0 ? ` (${mixedNames.map((name) => JSON.stringify(name)).join(", ")})` : ""}`,
        );
        lines.push(`${ORDER_TEXT[order]}: ${crossings} crossings: ${verdicts.join(", ")}`);
        if (crossings > counts("peerWonAndTold")) failed = true;
        if (sameElement.length > 0 && crossings < MIN_SAME_ELEMENT_CROSSINGS) {
            gaps.push(
                `${ORDER_TEXT[order]}: only ${crossings} crossings, ${MIN_SAME_ELEMENT_CROSSINGS} needed`,
            );
        }
    }
    const noCrossing = NO_CROSSING_PATHS.map((path) => ({
        path,
        count: sum(sameElement, ({ sameElement: tallied }) => tallied.noCrossing[path] ?? 0),
    })).filter(({ count }) => count > 0);
    if (noCrossing.length > 0) {
        const total = noCrossing.reduce((all, { count }) => all + count, 0);
        lines.push(
            `no crossing: ${total} tries (${noCrossing.map(({ path, count }) => `${PATH_TEXT[path]} ${count}`).join(", ")})`,
        );
    }
    if (sameElement.length === 0) gaps.push("same element not run");
    gaps.push(...harnessGaps(tally));
    return {
        criterion: 3,
        status: statusOf(failed, gaps),
        lines: [...lines, ...gaps.map((gap) => `not measured: ${gap}`)],
    };
}
