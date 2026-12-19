import { getHostApi } from "./adapter/out/host";
import { bootstrap } from "./composition/bootstrap";
import { createHarvestRecorder } from "@miragon/bpmn-modeler-editor-chrome";

// The dev server injects CSS per loaded module and the Design surface's entry imports none; a build bundles it.
if (import.meta.env.DEV) void import("../../../packages/bpmn-modeler/src/styles/themes.css");

const extraModules = import.meta.env.DEV ? [createHarvestRecorder()] : undefined;
bootstrap(getHostApi(), { extraModules });
