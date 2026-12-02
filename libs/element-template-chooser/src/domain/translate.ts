import type { Translate } from "@miragon/bpmn-modeler-types/domain";

// Used when no TranslateModule is registered (third-party bpmn-js setups):
// echoes the template while still resolving {placeholders}. A brace is excluded from the
// key so the match stays linear on a run of `{`.
export const fallbackTranslate: Translate = (template, replacements = {}) =>
    template.replace(/{([^{}]+)}/g, (_, key: string) => replacements[key] ?? `{${key}}`);
