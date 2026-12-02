import { validate, validateZeebe } from "@bpmn-io/element-templates-validator";
import type { Engine } from "@miragon/bpmn-modeler-types/domain";

import type { ValidateTemplate } from "../domain/diagnostics";

const VALIDATORS: Readonly<Record<Engine, typeof validate>> = { c7: validate, c8: validateZeebe };

export const validateTemplate: ValidateTemplate = (engine, template) =>
    VALIDATORS[engine](template as object);
