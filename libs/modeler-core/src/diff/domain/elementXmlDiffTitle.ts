import type { DiffOrigin } from "@miragon/bpmn-modeler-types/domain";

import { DiffSideVersion } from "./DiffRevision";
import { ELEMENT_XML_TITLE_INFIX } from "./diffTabLabel";
import { diffVersionsLabel } from "./scmDiffTabLabel";

/**
 * The title of the text diff that shows one element's XML from both sides of
 * a diagram diff: both files of a compare, the file and both versions of an
 * SCM diff, as VS Code labels its own diff tabs.
 */
export function elementXmlDiffTitle(
    elementId: string,
    origin: DiffOrigin,
    before: DiffSideVersion,
    after: DiffSideVersion,
): string {
    return `${elementId}${ELEMENT_XML_TITLE_INFIX}${diffVersionsLabel(origin, before, after)}`;
}
