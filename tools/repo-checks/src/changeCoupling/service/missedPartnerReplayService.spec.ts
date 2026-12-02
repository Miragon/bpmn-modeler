import { describe, expect, it } from "vitest";

import { InMemoryScriptSources } from "../__fixtures__/inMemoryScriptSources";
import { InMemoryCommitHistory } from "../../history/__fixtures__/inMemoryCommitHistory";
import type { CommitRecord } from "../../history/domain/commitHistory";
import {
    REPLAY_LOOK_AHEAD,
    REPLAY_READ_DEPTH,
    REPLAYED_COMMITS,
} from "../domain/missedPartnerReplay";
import type { SourceLayout } from "../domain/sourceLayout";
import type { SourceStructure } from "../port/SourceStructure";
import { replayMissedPartnersAtHead } from "./missedPartnerReplayService";

const FILE = "libs/core/src/a.ts";
const PARTNER = "libs/core/src/b.ts";
const FILLER = "libs/core/src/filler.ts";

class InMemorySourceStructure implements SourceStructure {
    readonly reads: string[] = [];

    read(repoRoot: string): SourceLayout {
        this.reads.push(repoRoot);
        return {
            files: [FILE, PARTNER, FILLER],
            barrels: [],
            generatedFiles: [],
            links: [],
            workspaces: [
                {
                    dir: "libs/core",
                    compositionFiles: [],
                    namedPaths: [],
                    contributesToHost: false,
                },
            ],
        };
    }
}

function history(length: number): CommitRecord[] {
    return Array.from({ length }, (_, index) => ({
        commit: `c${index}`,
        subject: "feat: change",
        changes: [{ kind: "modified", path: FILE }],
    }));
}

describe("the missed partner replay at HEAD", () => {
    it("replays the commits read from HEAD over the tree's layout", () => {
        const commits = new InMemoryCommitHistory(history(REPLAY_READ_DEPTH + 5));
        const sources = new InMemorySourceStructure();

        const replay = replayMissedPartnersAtHead(
            { history: commits, sources, scripts: new InMemoryScriptSources() },
            "/repo",
        );

        expect(commits.requests).toEqual([
            { repoRoot: "/repo", commit: "HEAD", depth: REPLAY_READ_DEPTH },
        ]);
        expect(sources.reads).toEqual(["/repo"]);
        expect(replay).toMatchObject({ head: "c0", replayedCommits: REPLAYED_COMMITS });
        expect(commits.textRequests).toHaveLength(1);
        expect(commits.textRequests[0]).toHaveLength(2 * REPLAYED_COMMITS);
        expect(commits.textRequests[0].slice(0, 2)).toEqual([
            { commit: "c10", path: FILE },
            { commit: "c11", path: FILE },
        ]);
    });

    it("warns about no partner of a file a replayed commit only moved code out of", () => {
        const replayed = REPLAY_LOOK_AHEAD + 1;
        // PARTNER changed in 6 of 7 older changes to FILE.
        const pathsAt = (index: number): string[] => {
            if (index === replayed || index === 306) {
                return [FILE];
            }
            return index >= 300 && index < 306 ? [FILE, PARTNER] : [FILLER];
        };
        const records: CommitRecord[] = Array.from({ length: REPLAY_READ_DEPTH }, (_, index) => ({
            commit: `c${index}`,
            subject: "feat: change",
            changes: pathsAt(index).map((path) => ({ kind: "modified", path })),
        }));
        const warningsWith = (texts: Record<string, string>) =>
            replayMissedPartnersAtHead(
                {
                    history: new InMemoryCommitHistory(records, [], texts),
                    sources: new InMemorySourceStructure(),
                    scripts: new InMemoryScriptSources(),
                },
                "/repo",
            ).outcomes.find(
                ({ candidate }) => candidate.minConfidencePercent === 30 && candidate.minLift === 1,
            )?.warnings;
        const sameCode = "export const a = 1;\n";

        expect(warningsWith({})).toBe(1);
        expect(
            warningsWith({
                [`c${replayed}:${FILE}`]: `// moved\n${sameCode}`,
                [`c${replayed + 1}:${FILE}`]: sameCode,
            }),
        ).toBe(0);
    });

    it("fails before it reads the tree when the history is too short", () => {
        const sources = new InMemorySourceStructure();

        expect(() =>
            replayMissedPartnersAtHead(
                {
                    history: new InMemoryCommitHistory(history(REPLAY_READ_DEPTH - 1)),
                    sources,
                    scripts: new InMemoryScriptSources(),
                },
                "/repo",
            ),
        ).toThrow(`the replay needs ${REPLAY_READ_DEPTH}`);
        expect(sources.reads).toEqual([]);
    });
});
