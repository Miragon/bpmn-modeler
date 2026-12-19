import type {
    CleanupOutcome,
    LayoutDiagnostic,
    LayoutErrorCode,
    LayoutStatus,
} from "@miragon/bpmn-modeler-types/domain";

export interface LayoutOutcome {
    status: LayoutStatus;
    code?: LayoutErrorCode;
    message?: string;
    diagnostics: LayoutDiagnostic[];
}

const WITHOUT_LAYOUT = "this surface was created without the layout module";

/** What formatting answers on a surface built without the layout module. */
export function formatWithoutLayout(): LayoutOutcome {
    return { status: "failed", message: WITHOUT_LAYOUT, diagnostics: [] };
}

/** What cleanup answers on a surface built without the layout module. */
export function cleanupWithoutLayout(): CleanupOutcome {
    return { status: "failed", items: [], message: WITHOUT_LAYOUT };
}
