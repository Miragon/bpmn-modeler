import { type DiffOrigin, diffOriginSupports } from "@miragon/bpmn-modeler-types/domain";

import { uriDisplayName } from "../../kernel/domain/workspacePath";
import { DiffRevision, DiffSideVersion, readsHead, revisionName } from "./DiffRevision";
import { compareTabLabel } from "./diffTabLabel";

/** The title of an SCM diff tab the extension opens itself, as VS Code's Git extension titles its own. */
export function scmDiffTabLabel(before: DiffSideVersion, after: DiffSideVersion): string {
    return diffVersionsLabel("scm", before, after);
}

/**
 * What a diff title says about its sides: both files of a compare, the file
 * and both versions of an SCM diff, as VS Code labels its own diff tabs.
 */
export function diffVersionsLabel(
    origin: DiffOrigin,
    before: DiffSideVersion,
    after: DiffSideVersion,
): string {
    const beforeName = uriDisplayName(before.uri);
    const afterName = uriDisplayName(after.uri);
    if (diffOriginSupports(origin, "namesFiles") || beforeName !== afterName) {
        return compareTabLabel(beforeName, afterName);
    }
    const beforeVersion = revisionName(before.revision);
    const afterVersion = revisionName(after.revision);
    if (!diffOriginSupports(origin, "namesVersions") || !beforeVersion || !afterVersion) {
        return beforeName;
    }
    if (namesNewerSideOnly(before.revision, after.revision)) {
        return `${beforeName} (${afterVersion})`;
    }
    return compareTabLabel(`${beforeName} (${beforeVersion})`, `${afterName} (${afterVersion})`);
}

// Mirrors the VS Code Git extension's own diff titles (resolveTimelineOpenDiffCommand): the working tree
// against HEAD or the index, and the index against HEAD, are titled by the newer side alone.
function namesNewerSideOnly(before: DiffRevision, after: DiffRevision): boolean {
    const beforeIsHead = readsHead(before);
    if (after.kind === "working-tree") {
        return beforeIsHead || before.kind === "index-or-head";
    }
    return (after.kind === "index" || after.kind === "index-or-head") && beforeIsHead;
}
