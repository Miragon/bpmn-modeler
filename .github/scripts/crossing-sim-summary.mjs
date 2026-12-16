#!/usr/bin/env node
// Writes the crossing simulation's step summary from the result files its
// runs wrote (VITE_PEER_SIM_OUT), one row per configuration, then the
// criteria each failed run missed.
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
    "Imports/min",
    "Undo clears/min",
    "Undo depth p50 / p90",
    "Wall min",
];

export function summaryMarkdown(results) {
    const lines = ["## Crossing simulation", ""];
    if (results.length === 0) {
        lines.push("No run wrote a result: see the step log.");
        return `${lines.join("\n")}\n`;
    }
    lines.push(`| ${HEADER.join(" | ")} |`, `| ${HEADER.map(() => "---").join(" | ")} |`);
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
    return `${lines.join("\n")}\n`;
}

function byConfig(results) {
    const groups = new Map();
    for (const result of results) {
        groups.set(result.config, [...(groups.get(result.config) ?? []), result]);
    }
    return groups;
}

function rowOf(config, runs) {
    const sum = (count) => runs.reduce((total, run) => total + run.counts[count], 0);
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
        mean((run) => run.undo.importsPerMinute).toFixed(1),
        mean((run) => run.undo.undoClearsPerMinute).toFixed(1),
        `${depthP50} / ${depthP90}`,
        (runs.reduce((total, run) => total + run.wallS, 0) / 60).toFixed(1),
    ];
    return `| ${cells.join(" | ")} |`;
}

if (isEntryPoint(import.meta.url)) stdout.write(summaryMarkdown(readResults(argv[2] ?? ".")));
