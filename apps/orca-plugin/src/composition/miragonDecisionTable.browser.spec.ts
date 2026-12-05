// The Miragon decision table in Orca's own load order: the theme before the package's sheets.
import "../../../../libs/editor-chrome/src/theme/adapter/in/brand/miragonModelerTheme.css";
import "@miragon/dmn-modeler";

import { contrastRatio } from "../../../../libs/modeler-browser/src/theme/__fixtures__/contrast";

import { describeMiragonDecisionTable } from "./__fixtures__/miragonDecisionTableCases";

describeMiragonDecisionTable("with the theme loaded first", contrastRatio);
