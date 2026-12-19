// The Miragon decision simulation in Orca's own load order: the theme before the package's sheets.
import "../../../../libs/editor-chrome/src/theme/adapter/in/brand/miragonModelerTheme.css";
import "@miragon/dmn-modeler";

import { describeMiragonSimulation } from "./__fixtures__/miragonSimulationCases";

describeMiragonSimulation("with the theme loaded first");
