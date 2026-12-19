import { type Finding, sortFindings } from "../../fitness/domain/finding";
import type { FindingGroup } from "../../fitness/domain/fitnessFunction";
import type { CloneInventory } from "./cloneInventory";
import type { CloneOccurrence } from "./cloneOccurrence";
import { type BodyGroup, equalBodyGroups } from "./equalFunctionBodies";
import { equalRunGroups, type RunGroup } from "./equalStatementRuns";
import { type AliasGroup, equalAliasGroups } from "./equalTypeAliases";
import { pinnedTogether } from "./pinnedFiles";
import { type MemberCluster, restatedMemberClusters } from "./restatedMembers";
import { spansFiles, spansWorkspaces } from "./sourcePlaces";

export const CLONE_GROUPS: readonly [FindingGroup, ...FindingGroup[]] = [
    { id: "function-bodies", title: "Equal function bodies across workspaces" },
    { id: "restated-members", title: "Restated type members across workspaces" },
    { id: "type-aliases", title: "Equal type aliases across files" },
    { id: "statement-runs", title: "Equal statement runs across files of one workspace" },
    {
        id: "explained",
        title: "Held by a type equality pin or a shared spec helper",
        collapsed: true,
    },
];

const SHOWN_MEMBERS = 5;

interface Clone {
    readonly group: string;
    /** What the key says is copied. */
    readonly kind: string;
    readonly occurrences: readonly CloneOccurrence[];
    readonly message: string;
}

function code(text: string): string {
    return `\`${text}\``;
}

function located({ path, line, name }: CloneOccurrence): string {
    return `${code(name)} at ${code(`${path}:${line}`)}`;
}

function othersOf([, ...others]: readonly CloneOccurrence[]): string {
    return others.map(located).join(", ");
}

function bodyClone({ occurrences, nodes }: BodyGroup): Clone {
    return {
        group: "function-bodies",
        kind: "function body",
        occurrences,
        message: `${code(occurrences[0].name)} has the body of ${othersOf(occurrences)} (${nodes} nodes)`,
    };
}

function aliasClone({ occurrences }: AliasGroup): Clone {
    return {
        group: "type-aliases",
        kind: "type alias",
        occurrences,
        message: `${code(occurrences[0].name)} has the type of ${othersOf(occurrences)}`,
    };
}

function runClone({ occurrences, statements }: RunGroup): Clone {
    return {
        group: "statement-runs",
        kind: "statements",
        occurrences,
        message: `${statements} statements in a row of ${code(occurrences[0].name)}, also in ${othersOf(occurrences)}`,
    };
}

function memberList(members: readonly string[]): string {
    const shown = members.slice(0, SHOWN_MEMBERS).map(code).join(" · ");
    return members.length > SHOWN_MEMBERS
        ? `${shown} and ${members.length - SHOWN_MEMBERS} more`
        : shown;
}

function clusterMessage({ occurrences, pairs }: MemberCluster): string {
    const [first, ...others] = occurrences;
    if (pairs.length === 1) {
        const [{ members }] = pairs;
        return `${code(first.name)} shares ${members.length} members with ${othersOf(occurrences)}: ${memberList(members)}`;
    }
    const counts = pairs.map(({ members }) => members.length);
    const least = Math.min(...counts);
    const most = Math.max(...counts);
    const inEveryPair = pairs[0].members.filter((member) =>
        pairs.every(({ members }) => members.includes(member)),
    );
    return [
        `${code(first.name)} and ${others.length} more share members pair by pair, `,
        least === most ? `${least} each` : `${least} to ${most} each`,
        `: ${othersOf(occurrences)}`,
        inEveryPair.length === 0 ? "" : `; in every pair ${memberList(inEveryPair)}`,
    ].join("");
}

function memberClone(cluster: MemberCluster): Clone {
    return {
        group: "restated-members",
        kind: "members",
        occurrences: cluster.occurrences,
        message: clusterMessage(cluster),
    };
}

/** One finding per group of copies, at its first occurrence; a group whose files pins hold together is set aside. */
export function cloneFindings(inventory: CloneInventory): Finding[] {
    const { sources, workspaceDirs } = inventory;
    const pinned = pinnedTogether(inventory);
    const pathsOf = ({ occurrences }: Pick<Clone, "occurrences">): string[] =>
        occurrences.map(({ path }) => path);
    const acrossWorkspaces = (group: Pick<Clone, "occurrences">): boolean =>
        spansWorkspaces(pathsOf(group), workspaceDirs);
    const acrossFilesOfOneWorkspace = (group: Pick<Clone, "occurrences">): boolean =>
        spansFiles(pathsOf(group)) && !acrossWorkspaces(group);
    const clones = [
        ...equalBodyGroups(sources).filter(acrossWorkspaces).map(bodyClone),
        ...restatedMemberClusters(sources).filter(acrossWorkspaces).map(memberClone),
        ...equalAliasGroups(sources).map(aliasClone),
        ...equalRunGroups(sources).filter(acrossFilesOfOneWorkspace).map(runClone),
    ];
    return sortFindings(
        clones.map(({ group, kind, occurrences, message }): Finding => {
            const paths = pathsOf({ occurrences });
            return {
                key: `${kind}: ${occurrences.map(({ path, name }) => `${path} ${name}`).join(" ≈ ")}`,
                path: paths[0],
                paths,
                pathOrder: "code-unit",
                line: occurrences[0].line,
                group: pinned(paths) ? "explained" : group,
                message,
            };
        }),
    );
}
