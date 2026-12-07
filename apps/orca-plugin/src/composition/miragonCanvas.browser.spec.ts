// The Miragon canvas in Orca's own load order: the theme before the package's sheets.
import "../../../../libs/editor-chrome/src/theme/adapter/in/brand/miragonModelerTheme.css";
import "../../../../packages/bpmn-modeler/src/styles/themesWithoutElementTemplates.css";
import "../../../../packages/dmn-modeler/src/styles/themes.css";

import { contrastRatio } from "../../../../libs/modeler-browser/src/theme/__fixtures__/contrast";

import { describeMiragonCanvas } from "./__fixtures__/miragonCanvasCases";

describeMiragonCanvas("with the theme loaded first", contrastRatio);
