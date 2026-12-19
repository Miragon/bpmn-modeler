// The Miragon canvas with the theme after the package's sheets: the other order a host may load them in.
import "../../../../packages/bpmn-modeler/src/styles/themesWithoutElementTemplates.css";
import "../../../../packages/dmn-modeler/src/styles/themes.css";
import "../../../../libs/editor-chrome/src/theme/adapter/in/brand/miragonModelerTheme.css";

import { contrastRatio } from "../../../../libs/modeler-browser/src/theme/__fixtures__/contrast";

import { describeMiragonCanvas } from "./__fixtures__/miragonCanvasCases";

describeMiragonCanvas("with the theme loaded last", contrastRatio);
