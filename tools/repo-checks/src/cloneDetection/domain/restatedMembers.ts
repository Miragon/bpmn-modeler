import type { MemberList } from "@miragon/architecture-testing/domain";

import {
    type CloneOccurrence,
    compareOccurrences,
    groupedBy,
    inReportOrder,
} from "./cloneOccurrence";

export interface MemberListSource {
    readonly path: string;
    readonly memberLists: readonly MemberList[];
}

export interface RestatedPair {
    readonly left: CloneOccurrence;
    readonly right: CloneOccurrence;
    /** The members both hold, as written. */
    readonly members: readonly string[];
}

export interface MemberCluster {
    readonly occurrences: readonly CloneOccurrence[];
    readonly pairs: readonly RestatedPair[];
}

interface Declaration {
    readonly occurrence: CloneOccurrence;
    readonly list: MemberList;
}

interface DeclarationPair {
    readonly left: Declaration;
    readonly right: Declaration;
    readonly members: readonly string[];
}

export const MIN_SHARED_MEMBERS = 3;
const UNNAMED = "type literal";

function declarationsOf(sources: readonly MemberListSource[]): Declaration[] {
    return sources.flatMap(({ path, memberLists }) =>
        memberLists
            // One side holds every member of the other, so neither has fewer than the two share.
            .filter(({ members }) => members.length >= MIN_SHARED_MEMBERS)
            .map((list) => ({
                occurrence: { path, line: list.line, name: list.name ?? UNNAMED },
                list,
            })),
    );
}

// A type that extends the other, or is intersected with it, takes its members from it by design.
function namesOther(declaration: Declaration, other: Declaration): boolean {
    return other.list.name !== undefined && declaration.list.relatedNames.includes(other.list.name);
}

function pairsSharingMembers(declarations: readonly Declaration[]): DeclarationPair[] {
    const holdersOf = groupedBy(
        declarations.flatMap((declaration) =>
            declaration.list.members.map((member) => ({ member, declaration })),
        ),
        ({ member }) => member,
    );
    const shared = new Map<Declaration, Map<Declaration, string[]>>();
    for (const holders of holdersOf.values()) {
        holders.forEach(({ member, declaration: left }, index) => {
            const withLeft = shared.get(left) ?? new Map<Declaration, string[]>();
            for (const { declaration: right } of holders.slice(index + 1)) {
                withLeft.set(right, [...(withLeft.get(right) ?? []), member]);
            }
            shared.set(left, withLeft);
        });
    }
    return [...shared].flatMap(([left, withLeft]) =>
        [...withLeft].map(([right, members]) => ({ left, right, members })),
    );
}

// Two types that only overlap share a few common members, as most payloads do; one that holds all of another's restates it.
function restates({ left, right, members }: DeclarationPair): boolean {
    return (
        left.occurrence.path !== right.occurrence.path &&
        members.length === Math.min(left.list.members.length, right.list.members.length) &&
        !namesOther(left, right) &&
        !namesOther(right, left)
    );
}

function inPathOrder({ left, right, members }: DeclarationPair): RestatedPair {
    return compareOccurrences(left.occurrence, right.occurrence) <= 0
        ? { left: left.occurrence, right: right.occurrence, members }
        : { left: right.occurrence, right: left.occurrence, members };
}

function comparePairs(first: RestatedPair, second: RestatedPair): number {
    return (
        compareOccurrences(first.left, second.left) || compareOccurrences(first.right, second.right)
    );
}

/**
 * Clusters of interfaces and type literals of different files, joined wherever one holds every
 * member of another, three or more, with the same name, optional marker and type as written.
 */
export function restatedMemberClusters(sources: readonly MemberListSource[]): MemberCluster[] {
    const pairs = pairsSharingMembers(declarationsOf(sources)).filter(restates);
    const joinedTo = new Map<Declaration, Declaration>();
    const clusterOf = (declaration: Declaration): Declaration => {
        const joined = joinedTo.get(declaration);
        return joined === undefined ? declaration : clusterOf(joined);
    };
    for (const { left, right } of pairs) {
        if (clusterOf(left) !== clusterOf(right)) {
            joinedTo.set(clusterOf(left), clusterOf(right));
        }
    }
    const clusters = new Map<Declaration, DeclarationPair[]>();
    for (const pair of pairs) {
        const cluster = clusterOf(pair.left);
        clusters.set(cluster, [...(clusters.get(cluster) ?? []), pair]);
    }
    return inReportOrder(
        [...clusters.values()].map((clusterPairs) => ({
            occurrences: [
                ...new Set(
                    clusterPairs.flatMap(({ left, right }) => [left.occurrence, right.occurrence]),
                ),
            ],
            pairs: clusterPairs.map(inPathOrder).sort(comparePairs),
        })),
    );
}
