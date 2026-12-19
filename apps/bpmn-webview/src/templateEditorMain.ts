import { installGlobalErrorForwarding } from "@miragon/bpmn-modeler-editor-chrome";

import { bootstrapTemplateEditor } from "./templateEditor/composition/bootstrap";
import { getTemplateEditorHostApi } from "./templateEditor/adapter/out/host";
import "../../../libs/editor-chrome/src/panel/adapter/in/panelChrome.css";
import "../../../libs/editor-chrome/src/theme/adapter/in/brand/miragonModelerTheme.css";
import "./templateEditor/adapter/in/templateEditor.css";

const host = getTemplateEditorHostApi();
installGlobalErrorForwarding((command) => host.postMessage(command));
// DEV-only: records the page's texts for the i18n overlay's harvest (libs/bpmn-i18n-extras/tools).
const harvested = import.meta.env.DEV
    ? ((window as { __harvested?: Set<string> }).__harvested ??= new Set<string>())
    : undefined;
void bootstrapTemplateEditor(host, { onTranslate: harvested && ((text) => harvested.add(text)) });
