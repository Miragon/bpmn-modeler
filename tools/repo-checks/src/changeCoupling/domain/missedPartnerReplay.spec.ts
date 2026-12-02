import { describe, expect, it } from "vitest";

import {
    type CommitRecord,
    type FileChange,
    HISTORY_WINDOW,
} from "../../history/domain/commitHistory";
import {
    REPLAY_CANDIDATES,
    REPLAY_LOOK_AHEAD,
    REPLAY_READ_DEPTH,
    REPLAYED_COMMITS,
    replayedCommits,
    replayedIndices,
    replayMissedPartners,
    replayMissedPartnersInTree,
} from "./missedPartnerReplay";
import { MISSED_PARTNER_THRESHOLDS } from "./missedPartners";
import type { SourceLayout } from "./sourceLayout";

const A = "libs/core/src/a.ts";
const B = "libs/core/src/b.ts";
const FILLER = "libs/core/src/filler.ts";
const DOCS = "docs/page.md";
const MEASURED = new Set([A, B, FILLER]);

// Index 0 is the newest commit; replayed commits start after the look-ahead.
const REPLAYED = REPLAY_LOOK_AHEAD + 1;
const PAIR_HISTORY_START = 300;

interface Overrides {
    readonly [index: number]: { readonly subject?: string; readonly paths: readonly string[] };
}

function changesets(overrides: Overrides, fillerPaths: readonly string[] = [FILLER]) {
    return Array.from({ length: REPLAY_READ_DEPTH }, (_, index) => ({
        commit: `c${index}`,
        subject: overrides[index]?.subject ?? "feat: change",
        paths: overrides[index]?.paths ?? fillerPaths,
    }));
}

// B changed in 6 of 7 changes to A, all of them older than every replayed commit.
const A_WITH_B: Overrides = Object.fromEntries([
    ...Array.from({ length: 6 }, (_, offset) => [PAIR_HISTORY_START + offset, { paths: [A, B] }]),
    [PAIR_HISTORY_START + 6, { paths: [A] }],
]);

function outcomeOf(
    replay: ReturnType<typeof replayMissedPartners>,
    minConfidencePercent: number,
    minLift: number,
) {
    return replay.outcomes.find(
        ({ candidate }) =>
            candidate.minConfidencePercent === minConfidencePercent &&
            candidate.minLift === minLift,
    );
}

describe("the missed partner replay", () => {
    it.each([
        {
            case: "a hit when the partner changes 10 commits later",
            partnerAt: REPLAYED - 10,
            hits: 1,
        },
        { case: "no hit when it changes 11 commits later", partnerAt: REPLAYED - 11, hits: 0 },
    ])("counts $case", ({ partnerAt, hits }) => {
        const replay = replayMissedPartners(
            changesets({ ...A_WITH_B, [REPLAYED]: { paths: [A] }, [partnerAt]: { paths: [B] } }),
            MEASURED,
        );

        expect(outcomeOf(replay, 30, 4)).toMatchObject({ warnings: 1, hits, precision: hits });
    });

    it("averages over the warnings the share of 10-commit windows in the history in which the partner changed", () => {
        const replay = replayMissedPartners(
            changesets({ ...A_WITH_B, [REPLAYED]: { paths: [A] } }),
            MEASURED,
        );
        // B sits at 6 adjacent history positions, so 6 + 9 of the 915 windows hold it.
        const windows = HISTORY_WINDOW - REPLAY_LOOK_AHEAD + 1;

        expect(outcomeOf(replay, 30, 4)).toMatchObject({
            warnings: 1,
            hits: 0,
            precision: 0,
            chanceRate: 15 / windows,
            margin: -15 / windows,
        });
    });

    it("replays 200 commits and skips a mechanical one", () => {
        const replay = replayMissedPartners(
            changesets({
                ...A_WITH_B,
                [REPLAYED]: { subject: "chore(deps): bump", paths: [A] },
            }),
            MEASURED,
        );

        expect(replay).toMatchObject({ head: "c0", replayedCommits: 199, lookAhead: 10 });
        expect(outcomeOf(replay, 30, 1)).toMatchObject({
            warnings: 0,
            precision: undefined,
            chanceRate: undefined,
            margin: undefined,
        });
    });

    it("applies each candidate's lift floor", () => {
        // 14 filler commits leave 21 counted: lift 6 × 21 ÷ (7 × 6) = 3.
        const fillers = Object.fromEntries(
            Array.from({ length: 14 }, (_, offset) => [400 + offset, { paths: [FILLER] }]),
        );
        const replay = replayMissedPartners(
            changesets({ ...A_WITH_B, ...fillers, [REPLAYED]: { paths: [A] } }, [DOCS]),
            MEASURED,
        );

        expect(outcomeOf(replay, 30, 2)?.warnings).toBe(1);
        expect(outcomeOf(replay, 30, 4)?.warnings).toBe(0);
    });

    it("offers every confidence threshold with every lift floor and marks the chosen one", () => {
        const replay = replayMissedPartners(changesets({}), MEASURED);

        expect(replay.outcomes).toHaveLength(16);
        expect(REPLAY_CANDIDATES).toContainEqual({
            minConfidencePercent: MISSED_PARTNER_THRESHOLDS.minConfidencePercent,
            minLift: MISSED_PARTNER_THRESHOLDS.minLift,
        });
        expect(replay.outcomes.filter(({ chosen }) => chosen)).toHaveLength(1);
    });

    it("warns about no partner of a file whose replayed change only moved code", () => {
        const replay = replayMissedPartners(
            changesets({ ...A_WITH_B, [REPLAYED]: { paths: [A] } }).map((changeset, index) =>
                index === REPLAYED ? { ...changeset, moveOnlyPaths: [A] } : changeset,
            ),
            MEASURED,
        );

        expect(outcomeOf(replay, 30, 1)?.warnings).toBe(0);
    });

    it("fails when the history is shorter than the replay needs", () => {
        expect(() => replayMissedPartners(changesets({}).slice(1), MEASURED)).toThrow(
            `${REPLAY_READ_DEPTH - 1} first-parent commits reach back from here; the replay needs ${REPLAY_READ_DEPTH}`,
        );
    });
});

const OLD_A = "libs/core/src/old-a.ts";

// A was OLD_A before the commit at `renameAt`, which renames it.
function records(overrides: Overrides, renameAt?: number): CommitRecord[] {
    const pathThen = (path: string, index: number): string =>
        renameAt !== undefined && index > renameAt && path === A ? OLD_A : path;
    return changesets(overrides).map(({ commit, subject, paths }, index) => ({
        commit,
        subject,
        changes:
            index === renameAt
                ? [{ kind: "renamed", previousPath: OLD_A, path: A }]
                : paths.map((path): FileChange => ({
                      kind: "modified",
                      path: pathThen(path, index),
                  })),
    }));
}

const LAYOUT: SourceLayout = {
    files: [A, B, FILLER],
    barrels: [],
    generatedFiles: [],
    links: [],
    workspaces: [
        { dir: "libs/core", compositionFiles: [], namedPaths: [], contributesToHost: false },
    ],
};

describe("the missed partner replay over commit records", () => {
    it("maps a file that only moved code to today's path, through a later rename", () => {
        const commits = records({ ...A_WITH_B, [REPLAYED]: { paths: [A] } }, 5);
        const moveOnly = new Map([[`c${REPLAYED}`, new Set([OLD_A])]]);

        expect(outcomeOf(replayMissedPartnersInTree(LAYOUT, commits), 30, 1)?.warnings).toBe(1);
        expect(
            outcomeOf(replayMissedPartnersInTree(LAYOUT, commits, moveOnly), 30, 1)?.warnings,
        ).toBe(0);
    });

    it("compares each replayed commit that is not mechanical with its first parent", () => {
        const replayed = replayedCommits(
            records({ [REPLAYED]: { subject: "chore(deps): bump", paths: [A] } }),
        );

        expect(replayed).toHaveLength(REPLAYED_COMMITS - 1);
        expect(replayed[0]).toEqual({
            commit: `c${REPLAY_LOOK_AHEAD}`,
            parent: `c${REPLAY_LOOK_AHEAD + 1}`,
            changes: [{ kind: "modified", path: FILLER }],
        });
        expect(replayed[1].commit).toBe(`c${REPLAYED + 1}`);
        expect(replayed.at(-1)?.parent).toBe(`c${REPLAY_LOOK_AHEAD + REPLAYED_COMMITS}`);
    });

    it("compares the same commits the replay warns for", () => {
        const mechanical: Overrides = { [REPLAYED]: { subject: "chore(deps): bump", paths: [A] } };
        const indices = replayedIndices(changesets(mechanical));

        expect(indices).not.toContain(REPLAYED);
        expect(replayedCommits(records(mechanical)).map(({ commit }) => commit)).toEqual(
            indices.map((index) => `c${index}`),
        );
        expect(replayMissedPartners(changesets(mechanical), MEASURED).replayedCommits).toBe(
            indices.length,
        );
    });
});
