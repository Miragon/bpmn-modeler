import { describe, expect, it } from "vitest";

import { changedTagParts, mergeTagLine, type TagLineMerge } from "./tagAttributeMerge";

const TASK = '    <bpmn:task id="Task_1" name="Check" camunda:jobPriority="1">';
const LABEL = '          <dc:Bounds x="146" y="145" width="48" height="14" />';

describe("mergeTagLine", () => {
    it.each<[string, string, string, string, TagLineMerge]>([
        [
            "keeps a rename and an attribute of one start tag",
            TASK,
            TASK.replace("Check", "Check [L]"),
            TASK.replace('"1"', '"[P]"'),
            { kind: "merged", line: TASK.replace("Check", "Check [L]").replace('"1"', '"[P]"') },
        ],
        [
            "keeps the x and width of a renamed label with the y of a moved one",
            LABEL,
            '          <dc:Bounds x="140" y="145" width="60" height="14" />',
            '          <dc:Bounds x="146" y="225" width="48" height="14" />',
            {
                kind: "merged",
                line: '          <dc:Bounds x="140" y="225" width="60" height="14" />',
            },
        ],
        [
            "takes a value both sides changed alike once",
            TASK,
            TASK.replace("Check", "Same"),
            TASK.replace("Check", "Same"),
            { kind: "merged", line: TASK.replace("Check", "Same") },
        ],
        [
            "refuses an attribute both sides changed differently",
            TASK,
            TASK.replace("Check", "Check [L]"),
            TASK.replace("Check", "Check [P]"),
            { kind: "conflict", attributes: ["name"] },
        ],
        [
            "adds an attribute only our side added, behind the peer's attributes",
            '    <bpmn:task id="Task_1" name="Check">',
            '    <bpmn:task id="Task_1" name="Check" camunda:asyncBefore="true">',
            '    <bpmn:task id="Task_1" name="Peer">',
            {
                kind: "merged",
                line: '    <bpmn:task id="Task_1" name="Peer" camunda:asyncBefore="true">',
            },
        ],
        [
            "removes an attribute only our side removed",
            TASK,
            '    <bpmn:task id="Task_1" name="Check">',
            TASK.replace("Check", "Peer"),
            { kind: "merged", line: '    <bpmn:task id="Task_1" name="Peer">' },
        ],
        [
            "refuses an attribute one side removed and the other changed",
            TASK,
            '    <bpmn:task id="Task_1" name="Check">',
            TASK.replace('"1"', '"2"'),
            { kind: "conflict", attributes: ["camunda:jobPriority"] },
        ],
        [
            "keeps the peer's quotes and attribute order",
            "    <bpmn:task name='Check' id='Task_1' camunda:jobPriority='1'>",
            "    <bpmn:task name='Check' id='Task_1' camunda:jobPriority='2'>",
            "    <bpmn:task name='Peer' id='Task_1' camunda:jobPriority='1'>",
            {
                kind: "merged",
                line: "    <bpmn:task name='Peer' id='Task_1' camunda:jobPriority='2'>",
            },
        ],
        [
            "merges each tag of a line that holds several",
            '<bpmndi:BPMNShape id="A_di" bpmnElement="A"><dc:Bounds x="1" y="2" width="3" height="4" /></bpmndi:BPMNShape>',
            '<bpmndi:BPMNShape id="A_di" bpmnElement="A" isExpanded="true"><dc:Bounds x="1" y="2" width="3" height="4" /></bpmndi:BPMNShape>',
            '<bpmndi:BPMNShape id="A_di" bpmnElement="A"><dc:Bounds x="1" y="9" width="3" height="4" /></bpmndi:BPMNShape>',
            {
                kind: "merged",
                line: '<bpmndi:BPMNShape id="A_di" bpmnElement="A" isExpanded="true"><dc:Bounds x="1" y="9" width="3" height="4" /></bpmndi:BPMNShape>',
            },
        ],
        [
            "merges the text between tags as a value",
            "      <bpmn:documentation>Base</bpmn:documentation>",
            "      <bpmn:documentation>Ours</bpmn:documentation>",
            "      <bpmn:documentation>Base</bpmn:documentation>",
            { kind: "merged", line: "      <bpmn:documentation>Ours</bpmn:documentation>" },
        ],
        [
            "refuses a text both sides changed differently",
            "      <bpmn:documentation>Base</bpmn:documentation>",
            "      <bpmn:documentation>Ours</bpmn:documentation>",
            "      <bpmn:documentation>Theirs</bpmn:documentation>",
            { kind: "conflict", attributes: ["#text"] },
        ],
        [
            "does not align lines of different tags",
            TASK,
            '    <bpmn:userTask id="Task_1" name="Check" camunda:jobPriority="1">',
            TASK.replace("Check", "Peer"),
            { kind: "notAligned" },
        ],
        [
            "does not align a start tag that one side closed",
            TASK,
            '    <bpmn:task id="Task_1" name="Check" camunda:jobPriority="1" />',
            TASK.replace("Check", "Peer"),
            { kind: "notAligned" },
        ],
        [
            "does not align a line where our side added a tag",
            '<a x="1" />',
            '<a x="1" /><b />',
            '<a x="2" />',
            { kind: "notAligned" },
        ],
        [
            "does not align a line where the peer added a tag",
            '<a x="1" />',
            '<a x="3" />',
            '<a x="1" /><b />',
            { kind: "notAligned" },
        ],
        [
            "adds our attributes to a self-closing tag, before its close",
            '      <bpmn:task id="Task_1" name="Check" />',
            '      <bpmn:task id="Task_1" name="Check" camunda:asyncBefore="true" camunda:jobPriority="2" />',
            '      <bpmn:task id="Task_1" name="Peer" />',
            {
                kind: "merged",
                line: '      <bpmn:task id="Task_1" name="Peer" camunda:asyncBefore="true" camunda:jobPriority="2" />',
            },
        ],
        [
            "keeps the peer's single quotes on a value our side changed",
            "<a x='1' y='2' />",
            "<a x='3' y='2' />",
            "<a x='1' y='4' />",
            { kind: "merged", line: "<a x='3' y='4' />" },
        ],
        [
            "quotes our value that holds the peer's quote with the other quote",
            '<a x="1" y="2" />',
            `<a x='say "hi"' y="2" />`,
            '<a x="1" y="4" />',
            { kind: "merged", line: `<a x='say "hi"' y="4" />` },
        ],
        [
            "keeps the peer's spacing around the attributes it did not change",
            '<a x="1"  y="2" />',
            '<a x="1"  y="3" />',
            '<a  x="5"  y="2" />',
            { kind: "merged", line: '<a  x="5"  y="3" />' },
        ],
        [
            "leaves out an attribute the peer removed where our side changed another",
            TASK,
            TASK.replace("Check", "Check [L]"),
            '    <bpmn:task id="Task_1" name="Check">',
            { kind: "merged", line: '    <bpmn:task id="Task_1" name="Check [L]">' },
        ],
        [
            "writes a value with a dollar pattern as our side wrote it",
            TASK,
            `    <bpmn:task id="Task_1" name="Fee $$ 5, $& and $' too" camunda:jobPriority="1">`,
            TASK.replace('"1"', '"[P]"'),
            {
                kind: "merged",
                line: `    <bpmn:task id="Task_1" name="Fee $$ 5, $& and $' too" camunda:jobPriority="[P]">`,
            },
        ],
        [
            "changes the attribute itself where an earlier value holds the same text",
            `<a title=' b="1"' b="1" />`,
            `<a title=' b="1"' b="2" />`,
            `<a title=' b="1"' b="1" c="3" />`,
            { kind: "merged", line: `<a title=' b="1"' b="2" c="3" />` },
        ],
        [
            "refuses two implementations of one service task, one set on each side",
            '<bpmn:serviceTask id="Task_1" name="Check" />',
            '<bpmn:serviceTask id="Task_1" name="Check order" camunda:class="org.Check" />',
            '<bpmn:serviceTask id="Task_1" name="Check" camunda:expression="${check}" />',
            { kind: "conflict", attributes: ["camunda:expression", "camunda:class"] },
        ],
        [
            "refuses an external topic against the peer's switch to a delegate",
            '<bpmn:serviceTask id="Task_1" camunda:type="external" camunda:topic="mail" />',
            '<bpmn:serviceTask id="Task_1" camunda:type="external" camunda:topic="post" />',
            '<bpmn:serviceTask id="Task_1" camunda:delegateExpression="${mail}" />',
            {
                kind: "conflict",
                attributes: ["camunda:delegateExpression", "camunda:type", "camunda:topic"],
            },
        ],
        [
            "names only the attributes of a clashing property that a side changed",
            '<bpmn:serviceTask id="Task_1" camunda:type="external" camunda:topic="mail" />',
            '<bpmn:serviceTask id="Task_1" camunda:type="external" camunda:topic="post" />',
            '<bpmn:serviceTask id="Task_1" camunda:type="external" camunda:topic="mail" camunda:class="org.Mail" />',
            { kind: "conflict", attributes: ["camunda:topic", "camunda:class"] },
        ],
        [
            "refuses a form key against the peer's linked form",
            '<bpmn:userTask id="Task_1" name="Check" />',
            '<bpmn:userTask id="Task_1" name="Check" camunda:formKey="embedded:app:check.html" />',
            '<bpmn:userTask id="Task_1" name="Check" camunda:formRef="check" />',
            { kind: "conflict", attributes: ["camunda:formRef", "camunda:formKey"] },
        ],
        [
            "refuses a version pinned to one callee against the peer's other callee",
            '<bpmn:callActivity id="Call_1" calledElement="ProcA" />',
            '<bpmn:callActivity id="Call_1" calledElement="ProcA" camunda:calledElementBinding="version" camunda:calledElementVersion="3" />',
            '<bpmn:callActivity id="Call_1" calledElement="ProcB" />',
            {
                kind: "conflict",
                attributes: [
                    "calledElement",
                    "camunda:calledElementBinding",
                    "camunda:calledElementVersion",
                ],
            },
        ],
        [
            "refuses a tenant of one case against the peer's switch to a process",
            '<bpmn:callActivity id="Call_1" camunda:caseRef="CaseA" />',
            '<bpmn:callActivity id="Call_1" camunda:caseRef="CaseA" camunda:caseTenantId="t1" />',
            '<bpmn:callActivity id="Call_1" calledElement="ProcB" />',
            {
                kind: "conflict",
                attributes: ["calledElement", "camunda:caseRef", "camunda:caseTenantId"],
            },
        ],
        [
            "refuses a pinned decision and its result against the peer's switch to a class",
            '<bpmn:businessRuleTask id="Task_1" camunda:decisionRef="dec" />',
            '<bpmn:businessRuleTask id="Task_1" camunda:decisionRef="dec" camunda:decisionRefBinding="version" camunda:decisionRefVersion="2" camunda:mapDecisionResult="singleEntry" camunda:resultVariable="r" />',
            '<bpmn:businessRuleTask id="Task_1" camunda:class="org.Rule" />',
            {
                kind: "conflict",
                attributes: [
                    "camunda:class",
                    "camunda:decisionRef",
                    "camunda:decisionRefBinding",
                    "camunda:decisionRefVersion",
                    "camunda:mapDecisionResult",
                    "camunda:resultVariable",
                ],
            },
        ],
        [
            "refuses a pinned form version against the peer's switch to a form key",
            '<bpmn:userTask id="Task_1" camunda:formRef="formA" />',
            '<bpmn:userTask id="Task_1" camunda:formRef="formA" camunda:formRefBinding="version" camunda:formRefVersion="4" />',
            '<bpmn:userTask id="Task_1" camunda:formKey="embedded:app:a.html" />',
            {
                kind: "conflict",
                attributes: [
                    "camunda:formKey",
                    "camunda:formRef",
                    "camunda:formRefBinding",
                    "camunda:formRefVersion",
                ],
            },
        ],
        [
            "refuses a version tag of a callee against the peer's tenant of it",
            '<bpmn:callActivity id="Call_1" calledElement="ProcA" />',
            '<bpmn:callActivity id="Call_1" calledElement="ProcA" camunda:calledElementVersionTag="v1" />',
            '<bpmn:callActivity id="Call_1" calledElement="ProcA" camunda:calledElementTenantId="t1" />',
            {
                kind: "conflict",
                attributes: ["camunda:calledElementTenantId", "camunda:calledElementVersionTag"],
            },
        ],
        [
            "keeps an implementation one side set beside the other side's rename",
            '<bpmn:serviceTask id="Task_1" name="Check" />',
            '<bpmn:serviceTask id="Task_1" name="Check order" />',
            '<bpmn:serviceTask id="Task_1" name="Check" camunda:class="org.Check" />',
            {
                kind: "merged",
                line: '<bpmn:serviceTask id="Task_1" name="Check order" camunda:class="org.Check" />',
            },
        ],
    ])("%s", (_name, base, ours, theirs, expected) => {
        expect(mergeTagLine(base, ours, theirs)).toEqual(expected);
    });

    it("asks the resolver for a tag whose attributes clash", () => {
        const merged = mergeTagLine(
            LABEL,
            '          <dc:Bounds x="140" y="145" width="60" height="14" />',
            '          <dc:Bounds x="186" y="225" width="48" height="14" />',
            (tag, sides) =>
                tag === "Bounds"
                    ? { ...sides.ours, x: String(Number(sides.ours.x) + 40), y: sides.theirs.y }
                    : undefined,
        );
        expect(merged).toEqual({
            kind: "merged",
            line: '          <dc:Bounds x="180" y="225" width="60" height="14" />',
        });
    });

    it("asks the resolver for a tag both sides changed where no attribute clashes", () => {
        const merged = mergeTagLine(
            LABEL,
            '          <dc:Bounds x="140" y="145" width="60" height="14" />',
            '          <dc:Bounds x="146" y="225" width="48" height="27" />',
            (_tag, sides) => ({ ...sides.ours, y: sides.theirs.y }),
        );
        expect(merged).toEqual({
            kind: "merged",
            line: '          <dc:Bounds x="140" y="225" width="60" height="14" />',
        });
    });

    it("refuses a tag the resolver answers as a clash", () => {
        expect(
            mergeTagLine(
                LABEL,
                '          <dc:Bounds x="156" y="145" width="48" height="14" />',
                '          <dc:Bounds x="146" y="150" width="48" height="14" />',
                () => "clash",
            ),
        ).toEqual({ kind: "conflict", attributes: ["x", "y"] });
    });

    it("leaves a tag only one side changed to that side, without the resolver", () => {
        const line =
            '<bpmndi:BPMNShape id="A_di" bpmnElement="A"><dc:Bounds x="1" y="2" width="3" height="4" /></bpmndi:BPMNShape>';
        expect(
            mergeTagLine(
                line,
                line.replace('bpmnElement="A">', 'bpmnElement="A" isExpanded="true">'),
                line.replace('y="2"', 'y="9"'),
                () => "clash",
            ),
        ).toEqual({
            kind: "merged",
            line: line
                .replace('bpmnElement="A">', 'bpmnElement="A" isExpanded="true">')
                .replace('y="2"', 'y="9"'),
        });
    });

    it("refuses a clash the resolver leaves", () => {
        expect(
            mergeTagLine(
                LABEL,
                '          <dc:Bounds x="140" y="145" width="60" height="14" />',
                '          <dc:Bounds x="186" y="225" width="48" height="14" />',
                () => undefined,
            ),
        ).toEqual({ kind: "conflict", attributes: ["x"] });
    });
});

describe("changedTagParts", () => {
    it.each<[string, string, string, string[] | undefined]>([
        ["names nothing for the same line", TASK, TASK, []],
        [
            "names a changed attribute by its tag",
            TASK,
            TASK.replace("Check", "Checked"),
            ["1:name"],
        ],
        [
            "names an added attribute",
            TASK,
            `${TASK.slice(0, -1)} camunda:asyncBefore="true">`,
            ["1:camunda:asyncBefore"],
        ],
        [
            "names a removed attribute",
            TASK,
            TASK.replace(' camunda:jobPriority="1"', ""),
            ["1:camunda:jobPriority"],
        ],
        [
            "names the text between two tags",
            "<script>x</script>",
            "<script>x1</script>",
            ["2:#text"],
        ],
        [
            "names an attribute and the text of one line",
            '<expression language="groovy">x</expression>',
            '<expression language="js">y</expression>',
            ["1:language", "2:#text"],
        ],
        [
            "names a text that runs over lines",
            "<script>x</script>",
            "<script>x\ny</script>",
            ["2:#text"],
        ],
        ["names the text before the first tag", "first\n<b/>", "first!\n<b/>", ["0:#text"]],
        ["is not known for another tag", "<a/>", "<b/>", undefined],
        ["is not known for another number of tags", "<a/>", "<a/><b/>", undefined],
        [
            "is not known for a tag that closed itself and now does not",
            "<a/>",
            "<a></a>",
            undefined,
        ],
    ])("%s", (_case, base, changed, parts) => {
        const named = changedTagParts(base, changed);

        expect(
            named && [...named.attributes, ...[...named.texts.keys()].map((at) => `${at}:#text`)],
        ).toEqual(parts);
    });
});
