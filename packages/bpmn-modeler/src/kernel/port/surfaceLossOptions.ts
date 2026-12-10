import type { LostEditReport } from "../domain/lostEdit";

/**
 * In-repo only, held back from the published options while the conflict rules
 * change: a sink for an edit of the user's that never reached the diagram, with
 * its element and text. It gets a lost edit instead of `onWarning`;
 * `report.warning` is the line `onWarning` would get.
 */
export interface SurfaceLossOptions {
    onEditLost?(report: LostEditReport): void;
}
