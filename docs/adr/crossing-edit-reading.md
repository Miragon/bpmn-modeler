# Reading a text for a crossing merge

- Status: accepted
- Last reviewed: 2026-12-20

## Context

The readers of a crossing merge derive a text's structure from its lines: the line merge's
anchors and put-back clash read which lines carry an id, its one-value rule which lines form one
text, the element merge which lines a node owns, the route merge which lines draw a route
([Crossing edits](crossing-edits.md), [Merging crossing edits per element](element-level-merge.md)).
A line inside a comment, a CDATA section or a processing instruction that runs over lines cannot
be read on its own: a script's line `out = '<x>'` reads as a tag, a comment's last line
`</bpmn:process> -->` as a close. Readers that scanned single lines each repeated the question,
and each fix covered one reader
([#3222](https://github.com/Miragon/bpmn-modeler/issues/3222),
[#3231](https://github.com/Miragon/bpmn-modeler/issues/3231)). A probe of every reader against
texts whose sections hold markup ([#3233](https://github.com/Miragon/bpmn-modeler/issues/3233))
found the line merge's one-value rule writing a mix of two edits of such a script, its put-back
clash writing a comment both moved twice where the comment held no `id="…"` to misread, the element
tree refusing any text with a processing instruction that holds a tag and hiding real markup after
one that holds `<!--`, and the anchors, the put-back ids and the route lines reading markup in
sections without changing an outcome.

## Decision

- **One reading per text** (`textReading`, `libs/shared` `textMerge/domain/`). One forward scan
  (`markupSections`) finds the comments, CDATA sections and processing instructions: an opener
  inside one opens nothing, and one never closed runs to the text's end, as an XML reader reads
  it. The reading holds each line as read (each character of a section masked), the sections each
  line holds a part of, and the ids each line carries as markup, read from the line as read on
  first asking, as a merge asks for few lines.
- **No reader scans a line as written.** The anchored alignment pairs lines that carry an id as
  markup in both texts; the put-back clash compares what names a deleted and an inserted line
  alone, read where each side holds them: its ids as markup, and the text of the sections on it,
  as a comment has no id but is written by hand; the one-value rule (`textRanges`), the base
  under own edits, the element tree and the route lines read lines as read; `xmlTags` of a whole
  text hides the same sections. A reader that scans one line, such as the element merge's tag
  merge or its bounds and label patterns on a node's lines, gets a line as read, which holds
  exactly the markup of the whole text on it but a tag that runs past its line.
- **Read once.** `textReading` keeps the last eight readings, as a crossing merge reads base,
  ours and theirs and, where it derives routes, their route sides: the route merge, the line
  merge and the element merge share them instead of each reading the text again.

## Enforcement

- `lexicalReaders.spec.ts`: each reader, and each pair of edits through the line merge, the
  element merge and the gate's element rule, reads and merges a text whose comments, CDATA
  sections or processing instructions hold markup (tags, closes, ids, split over lines) as the same
  text with no markup character in its sections; its own scan finds the sections. Red on the
  readers as they were.
- `textReading.spec.ts`; `crossingBpmnEdit.cases.json`, which the core's gate and the emulator's
  answer: each side changing another line of a script in CDATA, or of one holding a comment, with
  a line like a tag, is refused; a comment both moved beside the document's change of the line
  before its new place is merged by element once, with a tag in it or without one.

## Alternatives rejected

- **Masking per reader**, as the element tree did for comments and CDATA and #3231 proposed for
  the one-value rule: every new reader repeats it, and the readers drift.
- **`commentAndCdataRanges` from `modeler-types`**: it serves code-link scans of source files,
  where a bare `<!--` is code and hides nothing, and it knows no processing instruction.
- **A parser (moddle, saxen)**: the merge works on lines and keeps the text as written; moddle
  drops comments, and a parse per text costs more than the scan.

## Costs

- An unclosed section hides the rest of its text: the element tree refuses it, and the line merge
  anchors nothing after it. Such a text does not parse, so the gate refuses its merge anyway.
- An anchor now needs an id as markup on both sides, and an id inside a section anchors nothing; a
  line both texts hold once whose id one side commented out is diffed by Myers.
- A tag that runs over lines is read line by line, as before: its id counts on the line it stands
  on, and the element tree reads its lines as text of its owner and refuses where its close does
  not balance.
- An `id="…"` inside another attribute's value or an element's text still reads as an id, as
  before; reading ids from whole tags cost a scan of every tag, about 12 ms per text at 2000 nodes.
- Eight readings stay in memory; a reading costs about 1 ms at 2000 nodes, the line merge of a
  crossing about 2 ms more than before (12 ms against 10 ms, median), within the noise of the
  whole sync with its gate.
