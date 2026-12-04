// The Miragon properties panel with the theme after the package's sheets: the other order a host may use.
import "../../../../packages/bpmn-modeler/src/styles/themesWithoutElementTemplates.css";
import "../../../../libs/modeler-browser/src/canvasOverlays.css";
import "../../../../libs/element-ids/src/elementIds.css";
import "../../../../libs/editor-chrome/src/panel/adapter/in/panelChrome.css";
import "../../../../libs/editor-chrome/src/theme/adapter/in/brand/miragonModelerTheme.css";

import { contrastRatio } from "../../../../libs/modeler-browser/src/theme/__fixtures__/contrast";

import { describeMiragonPanel } from "./__fixtures__/miragonPanelCases";

describeMiragonPanel("with the theme loaded last", contrastRatio);
