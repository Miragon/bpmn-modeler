/**
 * How often a page imports a stream of host texts: as a shown page, or as one
 * the host keeps hidden behind another tab. The core decides it, its post to
 * the page carries it, and the page's throttle applies it.
 */
export type ImportCadence = "shown" | "hidden";
