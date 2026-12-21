/**
 * The class `<html>` carries while a host page is dark. The host builds key the dark default
 * paint on it (`gateDarkPaint` in `vite.shared.ts`), so in light Chromium's ancestor filter
 * rejects those rules before their `[style*=…]` tests run on every canvas node.
 */
export const DARK_PAINT_GATE_CLASS = "modeler-dark-paint";
