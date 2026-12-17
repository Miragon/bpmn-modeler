/**
 * Attributes of one start tag that the properties panel sets as one property
 * and the engine reads as one: a task runs one implementation, a user task
 * shows one form, a call activity calls a process or a case. Two sides that
 * changed a group differently changed the same property, though no single
 * attribute clashes.
 */
export const ONE_PROPERTY_ATTRIBUTES: readonly (readonly string[])[] = [
    [
        "camunda:class",
        "camunda:expression",
        "camunda:delegateExpression",
        "camunda:type",
        "camunda:topic",
        "camunda:decisionRef",
    ],
    ["camunda:formKey", "camunda:formRef"],
    ["calledElement", "camunda:caseRef"],
];

// BPMN allows one of each, or our modeler writes one.
const HELD_ONCE = new Set([
    "extensionElements",
    "documentation",
    "conditionExpression",
    "script",
    "completionCondition",
    "loopCardinality",
]);

/**
 * The kind of a child an element holds once, by its local name: one event
 * definition, one loop, one timer, one script, one extension block; for any
 * other child `undefined`.
 */
export function heldOnceKind(localName: string): string | undefined {
    if (localName.endsWith("EventDefinition")) return "eventDefinition";
    if (localName.endsWith("LoopCharacteristics")) return "loopCharacteristics";
    if (/^time(?:Date|Cycle|Duration)$/.test(localName)) return "timer";
    return HELD_ONCE.has(localName) ? localName : undefined;
}
