import * as Y from "yjs";
import { lineDiffHunks, applyHunks, updateText } from "./text-diff.ts";

const base = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="D">',
  '  <bpmn:process id="P" isExecutable="true">',
  '    <bpmn:task id="T" name="Task 1" />',
  '  </bpmn:process>',
  '</bpmn:definitions>',
  ''].join("\n");

function pair(label: string, a: (t: Y.Text) => void, b: (t: Y.Text) => void, clientA = 1, clientB = 2) {
  const seed = new Y.Doc(); seed.getText("content").insert(0, base);
  const upd = Y.encodeStateAsUpdate(seed);
  const dA = new Y.Doc(); dA.clientID = clientA; Y.applyUpdate(dA, upd);
  const dB = new Y.Doc(); dB.clientID = clientB; Y.applyUpdate(dB, upd);
  a(dA.getText("content")); b(dB.getText("content"));
  Y.applyUpdate(dA, Y.encodeStateAsUpdate(dB)); Y.applyUpdate(dB, Y.encodeStateAsUpdate(dA));
  const line = dA.getText("content").toString().split("\n").slice(2, 5).join(" | ");
  console.log(label.padEnd(58), "=>", line, dA.getText("content").toString() === dB.getText("content").toString() ? "" : "DIVERGED");
}
const rename = (n: string) => base.replace('name="Task 1"', `name="${n}"`);
const shrink = (n: string) => (t: Y.Text) => updateText(t, rename(n));
const whole = (n: string) => (t: Y.Text) => t.doc!.transact(() => applyHunks(t, lineDiffHunks(t.toString(), rename(n), { shrink: false })));
const attr = (t: Y.Text) => updateText(t, base.replace('<bpmn:task id="T" name="Task 1" />', '<bpmn:task id="T" name="Task 1" camunda:asyncBefore="true" />'));

pair("rename vs rename, both updateText (shrink), A<B", shrink("Ours 0"), shrink("Peer 0"));
pair("rename vs rename, both updateText (shrink), A>B", shrink("Ours 0"), shrink("Peer 0"), 2, 1);
pair("rename 'Task 2' vs 'Task 3' (shared prefix)", shrink("Task 2"), shrink("Task 3"));
pair("VS Code shrink vs web canvas whole line", shrink("Ours 0"), whole("Peer 0"));
pair("whole line vs whole line (two canvases)", whole("Ours 0"), whole("Peer 0"));
pair("rename (shrink) vs new attribute (shrink), same line", shrink("Ours 0"), attr);

// element map: attribute-level LWW
for (const [ca, cb] of [[1, 2], [2, 1]]) {
  const seed = new Y.Doc(); const els = seed.getMap("elements"); const t = new Y.Map(); els.set("T", t); t.set("name", "Task 1");
  const upd = Y.encodeStateAsUpdate(seed);
  const dA = new Y.Doc(); dA.clientID = ca; Y.applyUpdate(dA, upd);
  const dB = new Y.Doc(); dB.clientID = cb; Y.applyUpdate(dB, upd);
  (dA.getMap("elements").get("T") as Y.Map<unknown>).set("name", "Ours 0");
  (dB.getMap("elements").get("T") as Y.Map<unknown>).set("name", "Peer 0");
  (dB.getMap("elements").get("T") as Y.Map<unknown>).set("asyncBefore", true);
  Y.applyUpdate(dA, Y.encodeStateAsUpdate(dB)); Y.applyUpdate(dB, Y.encodeStateAsUpdate(dA));
  console.log(`Y.Map: A(client ${ca}) name=Ours 0, B(client ${cb}) name=Peer 0 + asyncBefore`.padEnd(58), "=>", JSON.stringify(dA.getMap("elements").toJSON()), JSON.stringify(dA.getMap("elements").toJSON()) === JSON.stringify(dB.getMap("elements").toJSON()) ? "" : "DIVERGED");
}
