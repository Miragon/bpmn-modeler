import { type DesignIqStateSpec, parseDesignIqStateSpec } from "./designIqState";
import { FIXTURE_NAMES, type FixtureName, isFixtureName } from "./fixtureCatalog";
import { isScenarioName, SCENARIO_NAMES, type ScenarioName } from "./scenarioCatalog";

export const DEFAULT_TRIES: Record<ScenarioName, number> = {
    "race-band": 100,
    "drag-across-peer": 10,
    "label-typing": 10,
    "panel-typing": 10,
    "peer-empties": 5,
    "undo-after-peer": 10,
    "save": 10,
    "save-large-change": 10,
};

export interface BandHitGoal {
    readonly hits: number;
    readonly maxTries: number;
}

interface SoakPlan {
    readonly designIqCheckout: string;
    readonly remote: string;
    readonly states: readonly { readonly text: string; readonly spec: DesignIqStateSpec }[];
    /** `null`: the default set, which depends on the fixture's size (`defaultScenarios`). */
    readonly scenarios: readonly ScenarioName[] | null;
    readonly tries: Record<ScenarioName, number>;
    /** The race band goes on past its tries until this many designIQ refusals, or `maxTries`. */
    readonly untilBandHits: BandHitGoal | null;
    readonly vscodeVersion: string | null;
    /** The Node that runs designIQ's install, build and Live Host (designIQ needs >= 23.6). */
    readonly designIqNode: string | null;
    readonly fixture: FixtureName;
    readonly keep: boolean;
}

export type ParsedSoakOptions =
    | { readonly kind: "plan"; readonly plan: SoakPlan }
    | { readonly kind: "help" }
    | { readonly kind: "usageError"; readonly message: string };

export const USAGE = `Usage: soak:real-chain --designiq <checkout> [options]

  --designiq <path>          a designIQ checkout (required)
  --state <spec>             designIQ code to test, repeatable; "." (default) is the
                             checkout as it is, else <ref>[+<pr>|+<branch>]..., such
                             as main+531+532: merged locally in a throwaway worktree
  --remote <name>            where refs and PRs are fetched from (default origin)
  --scenarios <list>|all     ${SCENARIO_NAMES.join(", ")};
                             default: all, save-large-change only on a fixture over 192 KiB
  --tries <n>|<name>=<n>,default=<n>
  --until-band-hits <n>      the race band goes on until n designIQ refusals...
  --max-tries <n>            ...or this many tries (required with --until-band-hits)
  --vscode <version>         default: the newest stable the extension allows
  --designiq-node <path>     Node >= 23.6 for designIQ (or SOAK_DESIGNIQ_NODE)
  --fixture <name>           the model in the room: ${FIXTURE_NAMES.join(", ")} (default order);
                             large-500 is generated, 500 flow nodes, over 192 KiB
  --keep                     keep the worktrees and the run folder`;

const positive = (text: string) => (/^\d+$/.test(text) && Number(text) > 0 ? Number(text) : null);

function triesOf(
    text: string,
    tries: Record<ScenarioName, number>,
): Record<ScenarioName, number> | string {
    const all = positive(text);
    if (all !== null) {
        return Object.fromEntries(SCENARIO_NAMES.map((name) => [name, all])) as Record<
            ScenarioName,
            number
        >;
    }
    const next = { ...tries };
    const entries = text.split(",").map((entry) => entry.split("="));
    const fallback = entries.find(([name]) => name === "default");
    if (fallback) {
        const value = positive(fallback[1] ?? "");
        if (value === null) return `--tries: "${text}" holds no count for default`;
        for (const name of SCENARIO_NAMES) next[name] = value;
    }
    for (const [name, value] of entries) {
        if (name === "default") continue;
        if (!isScenarioName(name)) return `--tries: unknown scenario "${name}"`;
        const count = positive(value ?? "");
        if (count === null) return `--tries: "${text}" holds no count for ${name}`;
        next[name] = count;
    }
    return next;
}

export function parseSoakOptions(
    argv: readonly string[],
    env: { readonly SOAK_DESIGNIQ_NODE?: string },
): ParsedSoakOptions {
    let designIqCheckout: string | null = null;
    let remote = "origin";
    const stateTexts: string[] = [];
    let scenarios: readonly ScenarioName[] | null = null;
    let tries = { ...DEFAULT_TRIES };
    let untilBandHits: number | null = null;
    let maxTries: number | null = null;
    let vscodeVersion: string | null = null;
    let designIqNode: string | null = env.SOAK_DESIGNIQ_NODE || null;
    let fixture: FixtureName = "order";
    let keep = false;
    const error = (message: string): ParsedSoakOptions => ({ kind: "usageError", message });

    for (let index = 0; index < argv.length; index++) {
        const [option, inline] = argv[index].split(/=(.*)/s, 2);
        if (option === "--help" || option === "-h") return { kind: "help" };
        if (option === "--keep") {
            keep = true;
            continue;
        }
        const value = inline ?? argv[++index];
        if (!option.startsWith("--")) return error(`unexpected argument ${option}`);
        const known = [
            "--designiq",
            "--remote",
            "--state",
            "--scenarios",
            "--tries",
            "--until-band-hits",
            "--max-tries",
            "--vscode",
            "--designiq-node",
            "--fixture",
        ];
        if (!known.includes(option)) return error(`unknown option ${option}`);
        if (value === undefined || value === "") return error(`${option} needs a value`);
        switch (option) {
            case "--designiq":
                designIqCheckout = value;
                break;
            case "--remote":
                remote = value;
                break;
            case "--state":
                stateTexts.push(value);
                break;
            case "--scenarios": {
                if (value === "all") {
                    scenarios = SCENARIO_NAMES;
                    break;
                }
                const names = value.split(",");
                const unknown = names.find((name) => !isScenarioName(name));
                if (unknown !== undefined)
                    return error(`--scenarios: unknown scenario "${unknown}"`);
                scenarios = names as ScenarioName[];
                break;
            }
            case "--tries": {
                const parsed = triesOf(value, tries);
                if (typeof parsed === "string") return error(parsed);
                tries = parsed;
                break;
            }
            case "--until-band-hits":
                untilBandHits = positive(value);
                if (untilBandHits === null) return error("--until-band-hits needs a count above 0");
                break;
            case "--max-tries":
                maxTries = positive(value);
                if (maxTries === null) return error("--max-tries needs a count above 0");
                break;
            case "--vscode":
                vscodeVersion = value;
                break;
            case "--designiq-node":
                designIqNode = value;
                break;
            case "--fixture":
                if (!isFixtureName(value)) return error(`--fixture: unknown fixture "${value}"`);
                fixture = value;
                break;
        }
    }
    if (designIqCheckout === null)
        return error("--designiq <path to a designIQ checkout> is required");
    if (untilBandHits !== null && maxTries === null) {
        return error("--until-band-hits needs --max-tries, the cap of the race band's tries");
    }
    if (untilBandHits === null && maxTries !== null) {
        return error("--max-tries only caps --until-band-hits");
    }
    if (maxTries !== null && maxTries < tries["race-band"]) {
        return error(
            `--max-tries ${maxTries} is below the race band's ${tries["race-band"]} tries`,
        );
    }
    const states: { text: string; spec: DesignIqStateSpec }[] = [];
    for (const text of stateTexts.length > 0 ? stateTexts : ["."]) {
        const spec = parseDesignIqStateSpec(text);
        if ("error" in spec) return error(`--state "${text}": ${spec.error}`);
        states.push({ text, spec });
    }
    return {
        kind: "plan",
        plan: {
            designIqCheckout,
            remote,
            states,
            scenarios,
            tries,
            untilBandHits:
                untilBandHits !== null && maxTries !== null
                    ? { hits: untilBandHits, maxTries }
                    : null,
            vscodeVersion,
            designIqNode,
            fixture,
            keep,
        },
    };
}
