import { describe, expect, it } from "vitest";

import { ScriptWriteDecision } from "../domain/scriptAgreement";
import { ScriptContentUpdate, ScriptXmlService } from "./ScriptXmlService";

/**
 * Fixture with the three script surfaces the service addresses: a script task,
 * and a user task carrying interleaved execution + task listeners so the
 * filtered-index addressing is exercised (index 0 of task listeners must skip
 * over the execution listener sitting between them).
 */
const FIXTURE = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:camunda="http://camunda.org/schema/1.0/bpmn" id="Definitions_1" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:process id="Process_1" isExecutable="true">
    <bpmn:scriptTask id="Task_1" name="ST" scriptFormat="groovy">
      <bpmn:script>x = 1</bpmn:script>
    </bpmn:scriptTask>
    <bpmn:userTask id="User_1">
      <bpmn:extensionElements>
        <camunda:taskListener event="create">
          <camunda:script scriptFormat="javascript">tl0</camunda:script>
        </camunda:taskListener>
        <camunda:executionListener event="start">
          <camunda:script scriptFormat="javascript">el0</camunda:script>
        </camunda:executionListener>
        <camunda:taskListener event="complete">
          <camunda:script scriptFormat="javascript">tl1</camunda:script>
        </camunda:taskListener>
      </bpmn:extensionElements>
    </bpmn:userTask>
    <bpmn:userTask id="User_2">
      <bpmn:extensionElements>
        <camunda:taskListener event="assignment" class="com.acme.Listener" />
      </bpmn:extensionElements>
    </bpmn:userTask>
    <bpmn:scriptTask id="Task_Empty" scriptFormat="groovy" />
  </bpmn:process>
</bpmn:definitions>`;

const WRITE: ScriptWriteDecision = { kind: "write" };

function update(
    elementId: string,
    kind: ScriptContentUpdate["kind"],
    listenerIndex: number | undefined,
    content: string,
): ScriptContentUpdate {
    return { elementId, kind, listenerIndex, content };
}

/** Rewrites `xml` with `decision`, recording the script the decision was asked about. */
async function rewrite(xml: string, edit: ScriptContentUpdate, decision = WRITE) {
    const asked: Array<string | undefined> = [];
    const rewritten = await new ScriptXmlService().rewriteScript(xml, edit, (inDocument) => {
        asked.push(inDocument);
        return decision;
    });
    return { ...rewritten, asked };
}

const READS: Array<[string, ScriptContentUpdate, string | undefined]> = [
    ["a script task's body", update("Task_1", "script-task", undefined, "y"), "x = 1"],
    ["an unset script as empty", update("Task_Empty", "script-task", undefined, "y"), ""],
    [
        "the filtered index of interleaved task listeners",
        update("User_1", "task-listener", 1, "y"),
        "tl1",
    ],
    [
        "an execution listener by its own filtered index",
        update("User_1", "execution-listener", 0, "y"),
        "el0",
    ],
    [
        "no script of an element that is gone",
        update("Missing", "script-task", undefined, "y"),
        undefined,
    ],
    [
        "no script of an element that is no script task any more",
        update("User_1", "script-task", undefined, "y"),
        undefined,
    ],
    ["no script past the last listener", update("User_1", "task-listener", 5, "y"), undefined],
    [
        "no script of a listener without an inline script",
        update("User_2", "task-listener", 0, "y"),
        undefined,
    ],
];

describe("ScriptXmlService.readScript", () => {
    it.each(READS)("reads %s", async (_case, script, inDocument) => {
        await expect(new ScriptXmlService().readScript(FIXTURE, script)).resolves.toBe(inDocument);
    });
});

describe("ScriptXmlService.rewriteScript", () => {
    it.each(READS)("asks the decision about %s", async (_case, edit, inDocument) => {
        const { asked } = await rewrite(FIXTURE, edit);

        expect(asked).toEqual([inDocument]);
    });

    it("writes a script task's body on a write and leaves the rest as it was", async () => {
        const { text, result } = await rewrite(
            FIXTURE,
            update("Task_1", "script-task", undefined, "y = 2"),
        );

        expect(result).toEqual({ decision: WRITE, elementName: "ST" });
        expect(text).toContain("<bpmn:script>y = 2</bpmn:script>");
        expect(text).not.toContain("x = 1");
        expect(text).toContain(">tl0<");
        expect(text).toContain(">el0<");
        expect(text).toContain(">tl1<");
    });

    it("sets a script that was unset", async () => {
        const { text } = await rewrite(
            FIXTURE,
            update("Task_Empty", "script-task", undefined, "now = set"),
        );

        expect(text).toContain("now = set");
    });

    it("writes only the addressed listener", async () => {
        const { text } = await rewrite(FIXTURE, update("User_1", "task-listener", 1, "tl1-new"));

        expect(text).toContain("tl1-new");
        expect(text).not.toContain(">tl1<");
        expect(text).toContain(">el0<");
        expect(text).toContain(">tl0<");
    });

    it.each<ScriptWriteDecision>([
        { kind: "held" },
        { kind: "refused", documentScript: "x = 1" },
        { kind: "gone" },
    ])("leaves the text alone on $kind and answers the decision", async (decision) => {
        const { text, result } = await rewrite(
            FIXTURE,
            update("Task_1", "script-task", undefined, "y = 2"),
            decision,
        );

        expect(text).toBeUndefined();
        expect(result.decision).toEqual(decision);
    });

    it("names no element that has no name, or is gone", async () => {
        const named = await rewrite(FIXTURE, update("User_1", "task-listener", 0, "y"));
        const gone = await rewrite(FIXTURE, update("Missing", "script-task", undefined, "y"));

        expect(named.result.elementName).toBeUndefined();
        expect(gone.result).toEqual({ decision: WRITE });
    });

    it("is byte-stable: rewriting its own output changes only the script", async () => {
        const seeded = await rewrite(FIXTURE, update("Task_1", "script-task", undefined, "seed"));
        const again = await rewrite(
            seeded.text!,
            update("Task_1", "script-task", undefined, "seed2"),
        );

        expect(again.asked).toEqual(["seed"]);
        expect(again.text!.replace("seed2", "seed")).toBe(seeded.text);
    });

    it("escapes special characters and reads them back unchanged", async () => {
        const tricky = 'if (a < b && c > d) {\n  x = "<tag>";\n}';

        const { text } = await rewrite(FIXTURE, update("Task_1", "script-task", undefined, tricky));
        const reread = await rewrite(text!, update("Task_1", "script-task", undefined, "y"));

        expect(text).toContain("&lt;");
        expect(text).toContain("&amp;");
        expect(text).toContain("&gt;");
        expect(reread.asked).toEqual([tricky]);
    });
});
