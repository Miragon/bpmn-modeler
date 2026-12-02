import type { HostApi } from "@miragon/bpmn-modeler-editor-chrome";
import type { AddOnsViewCommand } from "@miragon/bpmn-modeler-shared";

import type { PersistedChoices } from "../domain/viewState";

export type AddOnsHost = HostApi<PersistedChoices, AddOnsViewCommand>;
