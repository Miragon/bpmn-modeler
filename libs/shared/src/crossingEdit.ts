/**
 * The crossing-edit merge that derives the routes both sides re-drew through
 * a flow route layout. It re-exports a service, so unlike the root entry it is
 * not a pure module: a `domain/` file imports the root entry.
 */
export type { FlowRouteLayoutPort } from "./textMerge/port/FlowRouteLayoutPort";
export { mergeCrossingEditDerivingRoutes } from "./textMerge/service/derivedRouteMerge";
