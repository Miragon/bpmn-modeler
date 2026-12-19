import { type DiffOrigin, diffOriginSupports } from "@miragon/bpmn-modeler-types/domain";

import { uriDisplayName } from "../../kernel/domain/workspacePath";
import { DiffRevision, DiffSideVersion, readsHead, revisionName } from "./DiffRevision";
import { compareTabLabel, diffTabLabelNamesFile } from "./diffTabLabel";

/**
 * The title of an SCM diff tab the extension opens itself, as VS Code's Git
 * extension titles its own. Without a version to name it is titled as VS Code
 * titles a diff given no title: a bare file name is no diff tab's label, so
 * the restored tab's panes would open as editors.
 */
export function scmDiffTabLabel(before: DiffSideVersion, after: DiffSideVersion): string {
    const label = diffVersionsLabel("scm", before, after);
    const fileName = uriDisplayName(after.uri);
    return diffTabLabelNamesFile(label, fileName) ? label : compareTabLabel(fileName, fileName);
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
