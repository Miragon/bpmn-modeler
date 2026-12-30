#!/usr/bin/env node
// Writes the crossing simulation's step summary from the result files its
// runs wrote (VITE_PEER_SIM_OUT): one row per timed configuration, then the
// criteria each failed run missed, then the merged labels judged against one
// bpmn-js playing both edits, per pairs model and strategy and per fuzz seed,
// then the element merge's lines per pairs model and its writes per fuzz seed
// and for the deletes, with the criteria each missed.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { argv, stdout } from "node:process";

import { isEntryPoint } from "./entry-point.mjs";

/** Every `.json` result in `dir`, in file-name order; none for a missing folder. */
export function readResults(dir) {
    if (!existsSync(dir)) return [];
    return readdirSync(dir)
        .filter((name) => name.endsWith(".json"))
        .sort()
        .map((name) => JSON.parse(readFileSync(join(dir, name), "utf8")));
}

const HEADER = [
    "Configuration",
    "Runs",
    "Failed",
    "Made",
    "Lost (rate)",
    "Same / adjacent / different",
    "Silent / covered",
    "Phantom / partial / drift",
    "Labels displaced / resized / unmatched / missing / far",
    "Imports/min",
    "Undo clears/min",
    "Undo depth p50 / p90",
    "Loop delay ms p50 / p90 / max",
    "Peer writes crossed p50 / p90 / max",
    "Accept latency ms p50 / p90",
    "Edits off the canvas (ms p50 / p90)",
    "Peer change shown ms p50 / p90",
    "Wall min",
];

const LABEL_CELLS = [
    "Clean merges",
    "Judged",
    "Displaced",
    "Resized",
    "Unmatched",
    "Missing",
    "Far (new)",
];

export function summaryMarkdown(results) {
    const lines = ["## Crossing simulation"];
    if (results.length === 0) {
        lines.push("", "No run wrote a result: see the step log.");
        return `${lines.join("\n")}\n`;
    }
    const timed = results.filter((result) => result.kind === undefined);
    if (timed.length > 0) lines.push("", ...timedTable(timed));
    lines.push(...labelTables(results), ...elementMergeTables(results));
    return `${lines.join("\n")}\n`;
}

function timedTable(results) {
    const lines = [tableRow(HEADER), tableRow(HEADER.map(() => "---"))];
    for (const [config, runs] of byConfig(results)) lines.push(rowOf(config, runs));
    const failed = results.filter((result) => result.violations.length > 0);
    if (failed.length > 0) {
        lines.push("", "### Criteria missed", "");
        for (const result of failed) {
            for (const violation of result.violations) {
                lines.push(`- \`${result.config}\` seed ${result.seed}: ${violation}`);
            }
        }
    }
    return lines;
}

function labelTables(results) {
    const pairs = results.filter((result) => result.kind === "pairs");
    const fuzz = results.filter((result) => result.kind === "fuzz");
    if (pairs.length === 0 && fuzz.length === 0) return [];
    const lines = [
        "",
        "### Labels against bpmn-js",
        "",
        "Clean merges judged against one bpmn-js playing both edits, each counted where a label of it is displaced (its centre x or its top more than 1 px off), resized (only its size off), unmatched (only in the merge), missing (only in the play) or far (more than 20 px from its owner, where neither side had it so). `ourHost+gate` is what VS Code writes: the `ourHost` merges its gate admits. Report-only.",
    ];
    if (pairs.length > 0) {
        const header = ["Pairs model", "Strategy", ...LABEL_CELLS];
        lines.push("", tableRow(header), tableRow(header.map(() => "---")));
        for (const result of pairs) {
            for (const [strategy, labels] of Object.entries(result.labels)) {
                lines.push(tableRow([result.model, strategy, ...labelCells(labels)]));
            }
        }
    }
    if (fuzz.length > 0) {
        const header = ["Fuzz seed", "Cases", ...LABEL_CELLS, "Undocked", "Import warnings"];
        lines.push("", tableRow(header), tableRow(header.map(() => "---")));
        for (const result of fuzz) {
            lines.push(
                tableRow([
                    result.seed,
                    result.cases,
                    ...labelCells(result.labels),
                    result.undocked,
                    result.importWarnings,
                ]),
            );
        }
    }
    return lines;
}

const FUZZ_ROWS = {
    fuzz: (result) => `seed ${result.seed}`,
    deleteModify: () => "delete × modify",
    propertyEdits: () => "property edits",
};

function elementMergeTables(results) {
    const pairs = results.filter((result) => result.kind === "pairs");
    const fuzz = results.filter((result) => result.kind in FUZZ_ROWS);
    if (pairs.length === 0 && fuzz.length === 0) return [];
    const lines = [
        "",
        "### Element merge",
        "",
        "What VS Code writes where both sides changed one element. D: two kinds of edit of one element, kept where the write holds both, with those whose labels lie elsewhere than bpmn-js lays them. S: one property both changed, where the peer wins with a notice. A property of an element both sides changed is lost where a write drops one side's change, mixed where it holds neither side's value; the element merge's labels are judged against bpmn-js playing both edits.",
    ];
    if (pairs.length > 0) {
        const header = [
            "Pairs model",
            "D tasks",
            "D events, gateways, flows",
            "S",
            "S flow label",
            "Different elements",
            "Properties lost / mixed",
            "Element-merge labels off",
        ];
        lines.push("", tableRow(header), tableRow(header.map(() => "---")));
        for (const result of pairs) lines.push(tableRow(pairsCells(result)));
    }
    if (fuzz.length > 0) {
        const header = [
            "Fuzz",
            "Cases",
            "Element-merge writes",
            "Labels judged / written",
            "Labels off",
            "Properties lost / mixed",
            "Delete × modify, same element: written / cases",
            "Linked: written / cases",
        ];
        lines.push("", tableRow(header), tableRow(header.map(() => "---")));
        for (const result of fuzz) lines.push(tableRow(fuzzCells(result)));
    }
    const missed = [...pairs, ...fuzz].filter((result) => result.violations.length > 0);
    if (missed.length > 0) {
        lines.push("", "### Element merge criteria missed", "");
        for (const result of missed) {
            for (const violation of result.violations) {
                lines.push(`- ${resultName(result)}: ${violation}`);
            }
        }
    }
    return lines;
}

function resultName(result) {
    if (result.kind === "pairs") return `pairs \`${result.model}\``;
    return result.kind === "fuzz" ? `fuzz seed ${result.seed}` : FUZZ_ROWS[result.kind](result);
}

function pairsCells(result) {
    const { dTasks, dOthers, s, sFlowLabel, different } = result.lines;
    return [
        result.model,
        keptCell(dTasks),
        keptCell(dOthers),
        `${s.refused}/${s.pairs} refused, ${s.peerWins} peer wins, ${s.localWins} local, ${s.mixed} mixed`,
        `${sFlowLabel.peerWins}/${sFlowLabel.pairs}`,
        `${different.written}/${different.pairs} written, ${different.misplaced} misplaced, ${different.derived} derived, ${different.lost} lost, ${different.labelsOff} labels off`,
        propertyCells(result.properties),
        result.elementLabelsOff,
    ];
}

function keptCell(line) {
    return `${line.kept}/${line.pairs}, ${line.labelsOff} with a label off`;
}

function fuzzCells(result) {
    const { same, linked } = result.deleteModify;
    return [
        FUZZ_ROWS[result.kind](result),
        result.cases,
        result.paths.element ?? 0,
        `${result.elementLabels.judged} / ${result.elementLabels.cleanMerges}`,
        result.elementLabelsOff,
        propertyCells(result.properties),
        `${same.written}/${same.cases}`,
        `${linked.written}/${linked.cases}`,
    ];
}

function propertyCells(properties) {
    const tallies = Object.values(properties);
    const sum = (name) => tallies.reduce((total, tally) => total + tally[name], 0);
    return `${sum("lost")} / ${sum("mixed")}`;
}

function labelCells(labels) {
    return [
        labels.cleanMerges,
        labels.judged,
        labels.displaced,
        labels.resized,
        labels.unmatched,
        labels.missing,
        labels.far,
    ];
}

function tableRow(cells) {
    return `| ${cells.join(" | ")} |`;
}

function byConfig(results) {
    const groups = new Map();
    for (const result of results) {
        groups.set(result.config, [...(groups.get(result.config) ?? []), result]);
    }
    return groups;
}

function rowOf(config, runs) {
    const sum = (count) => runs.reduce((total, run) => total + (run.counts[count] ?? 0), 0);
    const mean = (value) => runs.reduce((total, run) => total + value(run), 0) / runs.length;
    const made = sum("made");
    const lost = sum("lost");
    const rate = ((100 * lost) / (made || 1)).toFixed(1);
    const depthP50 = Math.round(mean((run) => run.undo.undoDepthAtEdit?.p50 ?? 0));
    const depthP90 = Math.max(...runs.map((run) => run.undo.undoDepthAtEdit?.p90 ?? 0));
    const cells = [
        config,
        runs.length,
        runs.filter((run) => run.violations.length > 0).length,
        made,
        `${lost} (${rate} %)`,
        `${sum("sameLost")} / ${sum("adjacentLost")} / ${sum("differentLost")}`,
        `${sum("silentLost")} / ${sum("coveredLost")}`,
        `${sum("phantom")} / ${sum("partial")} / ${sum("canvasDrift")}`,
        runs.every((run) => run.counts.labelsDisplaced === undefined)
            ? "–"
            : ["labelsDisplaced", "labelsResized", "labelsUnmatched", "labelsMissing", "farLabels"]
                  .map(sum)
                  .join(" / "),
        mean((run) => run.undo.importsPerMinute).toFixed(1),
        mean((run) => run.undo.undoClearsPerMinute).toFixed(1),
        `${depthP50} / ${depthP90}`,
        spreadCell(runs.map((run) => run.loopDelayMs)),
        spreadCell(runs.map((run) => run.peerWritesCrossed)),
        latencyCell(runs.map((run) => run.acceptLatency)),
        offCanvasCell(runs),
        latencyCell(runs.map((run) => run.peerShownMs)),
        (runs.reduce((total, run) => total + run.wallS, 0) / 60).toFixed(1),
    ];
    return tableRow(cells);
}

function meanMedian(spreads) {
    return Math.round(spreads.reduce((total, { p50 }) => total + p50, 0) / spreads.length);
}

function spreadCell(measured) {
    const spreads = measured.filter((spread) => spread !== undefined);
    if (spreads.length === 0) return "–";
    const highest = (figure) => Math.max(...spreads.map((spread) => spread[figure]));
    return `${meanMedian(spreads)} / ${highest("p90")} / ${highest("max")}`;
}

function offCanvasCell(runs) {
    const counted = runs.filter((run) => run.editsOffCanvas !== undefined);
    if (counted.length === 0) return "–";
    const edits = counted.reduce((total, run) => total + run.editsOffCanvas, 0);
    return edits === 0 ? "0" : `${edits} (${latencyCell(runs.map((run) => run.offCanvasMs))})`;
}

// A run too late to measure one reads "not measurable" (runTiming.ts in apps/bpmn-webview).
function latencyCell(measured) {
    const taken = measured.filter((latency) => latency !== undefined);
    if (taken.length === 0) return "–";
    const spreads = taken.filter((latency) => typeof latency === "object");
    if (spreads.length === 0) return "not measurable";
    const figures = `${meanMedian(spreads)} / ${Math.max(...spreads.map(({ p90 }) => p90))}`;
    return spreads.length === taken.length
        ? figures
        : `${figures} (${spreads.length} of ${taken.length} runs)`;
}

if (isEntryPoint(import.meta.url)) stdout.write(summaryMarkdown(readResults(argv[2] ?? ".")));
