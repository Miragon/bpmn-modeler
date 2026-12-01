import type { Engine } from "@miragon/bpmn-modeler-types/domain";

/** The DI name an engine feature provides, so a feature built for one engine can require it. */
export const ENGINE_FEATURE_NAMES: Readonly<Record<Engine, string>> = {
    c7: "camunda7Engine",
    c8: "camunda8Engine",
};
