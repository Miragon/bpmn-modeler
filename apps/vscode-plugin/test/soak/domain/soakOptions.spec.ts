import { describe, expect, it } from "vitest";

import { SCENARIO_NAMES } from "./scenarioCatalog";
import { DEFAULT_TRIES, parseSoakOptions } from "./soakOptions";

const plan = (argv: string[], env = {}) => {
    const parsed = parseSoakOptions(argv, env);
    if (parsed.kind !== "plan") throw new Error(JSON.stringify(parsed));
    return parsed.plan;
};

describe("parseSoakOptions", () => {
    it("leaves the scenarios to the fixture's size and runs on the checkout as it is by default", () => {
        expect(plan(["--designiq", "/src/design-iq"])).toEqual({
            designIqCheckout: "/src/design-iq",
            remote: "origin",
            states: [{ text: ".", spec: { kind: "checkout" } }],
            scenarios: null,
            tries: Object.fromEntries(SCENARIO_NAMES.map((name) => [name, DEFAULT_TRIES[name]])),
            untilBandHits: null,
            vscodeVersion: null,
            designIqNode: null,
            fixture: "order",
            keep: false,
        });
    });

    it("runs every scenario when asked for all", () => {
        expect(plan(["--designiq", "/d", "--scenarios", "all"]).scenarios).toEqual(SCENARIO_NAMES);
    });

    it.each([[["--fixture", "large-500"]], [["--fixture=large-500"]]])(
        "picks the fixture with %j",
        (option) => {
            expect(plan(["--designiq", "/d", ...option]).fixture).toBe("large-500");
        },
    );

    it("keeps repeated states and the order of the scenarios given", () => {
        const parsed = plan([
            "--designiq",
            "/d",
            "--state",
            "main",
            "--state",
            "main+531+532",
            "--scenarios",
            "save,race-band",
        ]);
        expect(parsed.states.map(({ text }) => text)).toEqual(["main", "main+531+532"]);
        expect(parsed.scenarios).toEqual(["save", "race-band"]);
    });

    it.each([
        [["--tries", "5"], { "race-band": 5, "save": 5 }],
        [["--tries", "race-band=100,default=20"], { "race-band": 100, "save": 20 }],
        [["--tries", "save=3"], { "race-band": DEFAULT_TRIES["race-band"], "save": 3 }],
    ])("reads the tries of %j", (argv, expected) => {
        expect(plan(["--designiq", "/d", ...argv]).tries).toMatchObject(expected);
    });

    it("reads the race band's stop rule and the other options", () => {
        expect(
            plan(
                [
                    "--designiq=/d",
                    "--until-band-hits",
                    "10",
                    "--max-tries",
                    "400",
                    "--vscode",
                    "1.149.0",
                    "--designiq-node",
                    "/n/bin/node",
                    "--remote",
                    "upstream",
                    "--keep",
                ],
                {},
            ),
        ).toMatchObject({
            untilBandHits: { hits: 10, maxTries: 400 },
            vscodeVersion: "1.149.0",
            designIqNode: "/n/bin/node",
            remote: "upstream",
            keep: true,
        });
    });

    it("takes designIQ's Node from the environment", () => {
        expect(plan(["--designiq", "/d"], { SOAK_DESIGNIQ_NODE: "/env/node" }).designIqNode).toBe(
            "/env/node",
        );
    });

    it.each([
        [[], /--designiq/],
        [["--designiq", "/d", "--scenarios", "race-band,typo"], /unknown scenario "typo"/],
        [["--designiq", "/d", "--tries", "zero"], /--tries/],
        [["--designiq", "/d", "--tries", "typo=3"], /unknown scenario "typo"/],
        [["--designiq", "/d", "--state", "main+"], /--state "main\+"/],
        [["--designiq", "/d", "--until-band-hits", "0"], /--until-band-hits/],
        [["--designiq", "/d", "--until-band-hits", "50"], /--until-band-hits needs --max-tries/],
        [["--designiq", "/d", "--max-tries", "500"], /--max-tries only caps --until-band-hits/],
        [
            ["--designiq", "/d", "--until-band-hits", "5", "--max-tries", "50"],
            /--max-tries 50 is below the race band's 100 tries/,
        ],
        [["--designiq", "/d", "--frobnicate"], /unknown option --frobnicate/],
        [["--designiq"], /--designiq needs a value/],
        [["--designiq", "/d", "--fixture", "huge"], /--fixture: unknown fixture "huge"/],
        [["--designiq", "/d", "--fixture"], /--fixture needs a value/],
    ])("refuses %j", (argv, message) => {
        const parsed = parseSoakOptions(argv, {});
        expect(parsed.kind).toBe("usageError");
        expect(parsed.kind === "usageError" && parsed.message).toMatch(message);
    });

    it("answers --help", () => {
        expect(parseSoakOptions(["--help"], {}).kind).toBe("help");
    });
});
