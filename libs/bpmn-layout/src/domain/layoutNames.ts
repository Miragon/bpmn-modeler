export const LAYOUT_APPLY_COMMAND = "layout.apply";

/**
 * Fired once per format run, successful or not; a call that joins a run in
 * flight adds no second event.
 *
 * Exists so the keyboard shortcut and a host-triggered command report through
 * one path: the host adapter subscribes once instead of threading the outcome
 * back from two call sites.
 */
export const LAYOUT_FORMATTED_EVENT = "layout.formatted";

export const CLEANUP_COMMAND = "layout.cleanup";
export const CLEANUP_MODDLE_COMMAND = "layout.cleanupModdle";
