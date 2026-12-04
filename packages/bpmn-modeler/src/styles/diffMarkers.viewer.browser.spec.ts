// The readonly viewer's standalone sheet, in its own order.
import "./viewer.css";

import { contrastRatio } from "../../../../libs/modeler-browser/src/theme/__fixtures__/contrast";

import { describeDiffMarkers } from "./__fixtures__/diffMarkerCases";

describeDiffMarkers("viewer bundle", contrastRatio);
