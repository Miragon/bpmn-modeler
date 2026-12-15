import { uriDisplayName } from "../../kernel/domain/workspacePath";
import { diffTabLabelNamesFile } from "./diffTabLabel";

const PANES_OF_A_DIFF = 2;

/**
 * What a host knows of its tabs when a panel resolves. An editor's tab names
 * the URI it shows. A diff whose sides open in a custom editor is a tab
 * without input, so it is known by its label alone, and a diff by the URIs its
 * panes show so far; nothing ties the one to the other.
 */
export interface OpenTabs {
    /** The URI of the custom editor in the tab that shows the panel; a diff's tab names none. */
    readonly editorTabUri: string | undefined;
    readonly labels: readonly string[];
    readonly paneUrisByDiff: readonly (readonly string[])[];
}

/**
 * Whether a diff tab waits for the panel that resolves `uri`. Not when the
 * panel's own tab is an editor of it, which the host tells. Otherwise the
 * tabs are counted: more name its file than diffs want no pane of it. Without
 * such a tab, the file opens as an editor beside its diffs.
 */
export function diffTabAwaitsPaneOf(
    uri: string,
    { editorTabUri, labels, paneUrisByDiff }: OpenTabs,
): boolean {
    if (editorTabUri === uri) {
        return false;
    }
    const fileName = uriDisplayName(uri);
    const tabsNamingFile = labels.filter((label) => diffTabLabelNamesFile(label, fileName)).length;
    return tabsNamingFile > diffTabsWantingNoPaneOf(uri, paneUrisByDiff);
}

/**
 * How many diffs want no further pane of `uri`: one that shows it already,
 * and one whose two panes show other versions of the file it names, as a diff
 * of two commits does. A merge view's panes name its sides, never the working
 * file, as its tab's label does.
 */
export function diffTabsWantingNoPaneOf(
    uri: string,
    paneUrisByDiff: readonly (readonly string[])[],
): number {
    const fileName = uriDisplayName(uri);
    return paneUrisByDiff.filter(
        (paneUris) =>
            paneUris.includes(uri) ||
            (paneUris.length === PANES_OF_A_DIFF &&
                paneUris.some((paneUri) => uriDisplayName(paneUri) === fileName)),
    ).length;
}
