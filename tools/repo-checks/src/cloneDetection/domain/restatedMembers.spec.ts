import type { MemberList } from "@miragon/architecture-testing/domain";
import { describe, expect, it } from "vitest";

import { type MemberListSource, restatedMemberClusters } from "./restatedMembers";

const THREE = ["id: string", "label?: string", "at: Place"];

function list(name: string | undefined, members: string[], fields: Partial<MemberList> = {}) {
    return {
        line: 1,
        ...(name === undefined ? {} : { name }),
        members,
        relatedNames: [],
        ...fields,
    };
}

function source(path: string, ...memberLists: MemberList[]): MemberListSource {
    return { path, memberLists };
}

function clustersOf(left: MemberList, right: MemberList) {
    return restatedMemberClusters([source("a/x.ts", left), source("b/y.ts", right)]);
}

describe("the restated member clusters", () => {
    it("hold two declarations of two files where one has every member of the other", () => {
        const clusters = restatedMemberClusters([
            source("b/y.ts", list("Wide", [...THREE, "extra: number"], { line: 12 })),
            source("a/x.ts", list("Narrow", THREE, { line: 4 })),
        ]);

        expect(clusters).toEqual([
            {
                occurrences: [
                    { path: "a/x.ts", line: 4, name: "Narrow" },
                    { path: "b/y.ts", line: 12, name: "Wide" },
                ],
                pairs: [
                    {
                        left: { path: "a/x.ts", line: 4, name: "Narrow" },
                        right: { path: "b/y.ts", line: 12, name: "Wide" },
                        members: THREE,
                    },
                ],
            },
        ]);
    });

    it("name a type literal no declaration names", () => {
        const [cluster] = clustersOf(list(undefined, THREE), list("Named", THREE));

        expect(cluster.occurrences.map(({ name }) => name)).toEqual(["type literal", "Named"]);
    });

    it.each([
        { case: "two shared members", left: THREE.slice(0, 2), right: THREE.slice(0, 2), found: 0 },
        { case: "three shared members", left: THREE, right: THREE, found: 1 },
        {
            case: "three shared members and one more on each side",
            left: [...THREE, "left: number"],
            right: [...THREE, "right: number"],
            found: 0,
        },
        {
            case: "a member optional on one side only",
            left: THREE,
            right: ["id: string", "label: string", "at: Place"],
            found: 0,
        },
        {
            case: "a member of another type",
            left: THREE,
            right: ["id: number", "label?: string", "at: Place", "extra: number"],
            found: 0,
        },
    ])("find $found cluster for $case", ({ left, right, found }) => {
        expect(clustersOf(list("Left", left), list("Right", right))).toHaveLength(found);
    });

    it.each([
        {
            case: "the first names the second in its extends clause or intersection",
            left: list("Left", THREE, { relatedNames: ["Pick", "Right"] }),
            right: list("Right", [...THREE, "extra: number"]),
        },
        {
            case: "the second names the first",
            left: list("Left", THREE),
            right: list("Right", THREE, { relatedNames: ["Left"] }),
        },
        {
            case: "an unnamed literal is intersected with the other",
            left: list(undefined, THREE, { relatedNames: ["Right"] }),
            right: list("Right", THREE),
        },
    ])("find none where $case", ({ left, right }) => {
        expect(clustersOf(left, right)).toEqual([]);
    });

    it("find a cluster for two unnamed literals that name the same other type", () => {
        const related = { relatedNames: ["Base"] };

        expect(
            clustersOf(list(undefined, THREE, related), list(undefined, THREE, related)),
        ).toHaveLength(1);
    });

    it("find none inside one file", () => {
        expect(
            restatedMemberClusters([source("a/x.ts", list("Left", THREE), list("Right", THREE))]),
        ).toEqual([]);
    });

    it("join the pairs that share a declaration into one cluster, each pair listed in path order", () => {
        const clusters = restatedMemberClusters([
            source("c/z.ts", list("Hub", ["x: X", "y: Y", "z: Z", ...THREE], { line: 30 })),
            source("b/y.ts", list("Other", ["x: X", "y: Y", "z: Z"], { line: 20 })),
            source(
                "a/x.ts",
                list("Narrow", THREE, { line: 10 }),
                list("Apart", ["p: P", "q: Q", "r: R"], { line: 11 }),
            ),
            source("d/w.ts", list("ApartToo", ["p: P", "q: Q", "r: R", "s: S"], { line: 40 })),
        ]);

        expect(
            clusters.map(({ occurrences, pairs }) => ({
                names: occurrences.map(({ name }) => name),
                pairs: pairs.map(
                    ({ left, right, members }) => `${left.name}/${right.name} ${members.join(" ")}`,
                ),
            })),
        ).toEqual([
            {
                names: ["Narrow", "Other", "Hub"],
                pairs: [
                    "Narrow/Hub id: string label?: string at: Place",
                    "Other/Hub x: X y: Y z: Z",
                ],
            },
            { names: ["Apart", "ApartToo"], pairs: ["Apart/ApartToo p: P q: Q r: R"] },
        ]);
    });
});
