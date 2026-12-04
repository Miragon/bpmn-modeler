// The Miragon decision table with the theme after the package's sheets: the other order a host may use.
import "@miragon/dmn-modeler";
import "../../../../libs/editor-chrome/src/theme/adapter/in/brand/miragonModelerTheme.css";

import { contrastRatio } from "../../../../libs/modeler-browser/src/theme/__fixtures__/contrast";

import { describeMiragonDecisionTable } from "./__fixtures__/miragonDecisionTableCases";

describeMiragonDecisionTable("with the theme loaded last", contrastRatio);
