import { type GestureLoss, gestureWarning } from "./dragAcrossImport";
import { type LabelEditLoss, labelEditWarning } from "./labelEditAcrossImport";
import { type LocalEditLoss, localEditWarning } from "./localEditStep";
import { type PanelInputLoss, panelInputWarning } from "./panelInputAcrossImport";

/** Input of the user's that an import of an outside change dropped. */
export type LocalInputLoss = PanelInputLoss | GestureLoss | LabelEditLoss | LocalEditLoss;

/** The line a host logs for `loss`. */
export function localInputLossWarning(loss: LocalInputLoss): string {
    switch (loss.kind) {
        case "gesture":
            return gestureWarning(loss);
        case "labelEdit":
            return labelEditWarning(loss);
        case "panelInput":
            return panelInputWarning(loss);
        case "localEdit":
            return localEditWarning(loss);
    }
}
