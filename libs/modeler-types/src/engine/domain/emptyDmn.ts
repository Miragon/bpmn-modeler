import { getLatestVersion } from "./engineVersions";
import { NEW_MODEL_HISTORY_TIME_TO_LIVE } from "./historyTimeToLive";

/**
 * Minimal DMN XML used when scaffolding a new blank `.dmn` file.
 *
 * A full decision table + DMNDI so DMN-js can open and render the model
 * without errors. Shared by the "New DMN Model" command, the empty-file
 * editor flow and the Orca editor, so all seed byte-identical content.
 */
export const EMPTY_DMN_DIAGRAM = `<?xml version="1.0" encoding="UTF-8"?>
<definitions xmlns="https://www.omg.org/spec/DMN/20191111/MODEL/" xmlns:dmndi="https://www.omg.org/spec/DMN/20191111/DMNDI/" xmlns:dc="http://www.omg.org/spec/DMN/20180521/DC/" xmlns:camunda="http://camunda.org/schema/1.0/dmn" id="Definitions_1y42u6n" name="DRD" namespace="http://camunda.org/schema/1.0/dmn" xmlns:modeler="http://camunda.org/schema/modeler/1.0" exporter="Camunda Modeler" exporterVersion="5.8.0" modeler:executionPlatform="Camunda Platform" modeler:executionPlatformVersion="${getLatestVersion("c7")}">
  <decision id="Decision_16wqg49" name="Decision 1" camunda:historyTimeToLive="${NEW_MODEL_HISTORY_TIME_TO_LIVE}">
    <decisionTable id="DecisionTable_1wi1sbd">
      <input id="Input_1">
        <inputExpression id="InputExpression_1" typeRef="string">
          <text></text>
        </inputExpression>
      </input>
      <output id="Output_1" typeRef="string" />
    </decisionTable>
  </decision>
  <dmndi:DMNDI>
    <dmndi:DMNDiagram>
      <dmndi:DMNShape dmnElementRef="Decision_16wqg49">
        <dc:Bounds height="80" width="180" x="160" y="100" />
      </dmndi:DMNShape>
    </dmndi:DMNDiagram>
  </dmndi:DMNDI>
</definitions>
`;
