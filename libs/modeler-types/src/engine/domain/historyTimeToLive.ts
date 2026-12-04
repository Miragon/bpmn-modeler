/**
 * The `camunda:historyTimeToLive`, in days, the hosts' new Camunda 7 BPMN and DMN scaffolds start
 * with: an engine on default settings refuses to deploy a process or decision without one. The
 * package's engine-bound `initialDiagram` sets none, as host scaffold policy.
 */
export const NEW_MODEL_HISTORY_TIME_TO_LIVE = "180";
