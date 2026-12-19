/**
 * Thrown by an adapter when the underlying engine fails.
 *
 * The original is carried as `reason` rather than the standard `cause`: the
 * consuming programs disagree on whether `Error.cause` exists in their lib, so
 * a distinct name keeps this compiling in both without a cast.
 */
export class LayoutEngineError extends Error {
    constructor(
        message: string,
        readonly reason?: unknown,
    ) {
        super(message);
        this.name = "LayoutEngineError";
    }
}
