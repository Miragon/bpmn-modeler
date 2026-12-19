/** Optional detail attached to a {@link DmnWarning}. */
export interface DmnWarningError {
    readonly message?: string;
    readonly stack?: string;
}

/**
 * A non-fatal warning produced while importing or opening a DMN view, or by an
 * input a decision view applies before dmn-js leaves it.
 */
export interface DmnWarning {
    readonly message: string;
    readonly error?: DmnWarningError;
}

export function enhanceOperationError(context: string, error: unknown): Error {
    const originalMessage = error instanceof Error ? error.message : String(error);
    const warnings = getWarnings(error);
    const warningDetails = warnings.map(formatWarning).filter(Boolean);
    const details = warningDetails.length > 0 ? `\n${warningDetails.join("\n")}` : "";
    return new Error(`${context}: ${originalMessage}${details}`, { cause: error });
}

export function inputFlushWarning(error: unknown): DmnWarning {
    return {
        message: "Unable to apply input waiting in the DMN view",
        error: error instanceof Error ? error : { message: String(error) },
    };
}

export function searchPadWarning(error: unknown): DmnWarning {
    return {
        message: "Unable to refresh the DRD search across the import",
        error: error instanceof Error ? error : { message: String(error) },
    };
}

function getWarnings(error: unknown): DmnWarning[] {
    if (typeof error !== "object" || error === null || !("warnings" in error)) {
        return [];
    }
    const warnings = (error as { warnings?: unknown }).warnings;
    return Array.isArray(warnings) ? (warnings as DmnWarning[]) : [];
}

export function formatWarning(warning: DmnWarning): string {
    return [warning.message, warning.error?.message, warning.error?.stack]
        .filter((part): part is string => Boolean(part))
        .join("\n");
}
