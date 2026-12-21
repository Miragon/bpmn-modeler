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

- **One lexical reading per text, shared by every reader** (`textReading`, `libs/shared`
  `textMerge/domain/`). It holds each line as read, a section's characters masked, the sections on
  each line and the tags of the text. No reader scans a line as written: a line inside a section
  cannot be read on its own, and readers that each answered that themselves drifted apart.
- **Read sections and tags where the parser does.** The scan follows saxen's top-level scan, as
  bpmn-moddle parses with it: what the gate later parses is what the readers merged. A
  differential spec against saxen holds it there.
- **Refuse where the parser may read otherwise.** A section or tag never closed, a tag the tag
  pattern does not read (a `<` inside it, also in a quoted value, which saxen takes and no XML
  allows; a quote never closed; a name saxen does not take) and a raw U+0001, the mask character,
  make a text unreadable, and both merges refuse it. A guess there is a mix or a loss the gate may
  not see; a refusal is a notice.
- **One tag reader.** `xmlTags` yields the scan's tags; no reader runs a second tag pattern.
- **Read once per merge.** Readings are kept within one merge or one gate rule
  (`withTextReadings`) and released after it, so a large model's texts do not stay in memory.

## Enforcement

- `lexicalReaders.spec.ts`: each reader, and each pair of edits through the line merge, the
  element merge and the gate's element rule, reads and merges a text whose comments, CDATA
  sections or processing instructions hold markup (tags, closes, ids, split over lines) as the same
  text with no markup character in its sections; its own scan finds the sections. Red on the
  readers as they were.
- `markupScan.parser.spec.ts`: on the reviewed texts and 6000 generated ones (random fragments,
  trees with sections, quoted values and tags over lines, and hostile markup: internal subsets,
  closers in values, odd blanks and names, a byte order mark), every text saxen reads without an
  error is unreadable or yields saxen's sections and tags in order, and every text saxen finds a
  section or tag never closed in is unreadable. Red on the scan that searched closers from the
  opener's end.
- `textReading.spec.ts`; `crossingBpmnEdit.cases.json`, which the core's gate and the emulator's
  answer: each side changing another line of a script in CDATA, or of one holding a comment, with
  a line like a tag, is refused; a comment both moved beside the document's change of the line
  before its new place is merged by element once, with a tag in it or without one; two edits of a
  script after `<!--->`, or after a task whose name holds `<!--`, are refused; two renames of
  tasks whose tags run over lines beside sections holding tags are merged.

## Alternatives rejected

- **Masking per reader**, as the element tree did for comments and CDATA and #3231 proposed for
  the one-value rule: every new reader repeats it, and the readers drift.
- **`commentAndCdataRanges` from `modeler-types`**: it serves code-link scans of source files,
  where a bare `<!--` is code and hides nothing, and it knows no processing instruction.
- **A parser (moddle, saxen)**: the merge works on lines and keeps the text as written; moddle
  drops comments, and a parse per text costs more than the scan.

## Costs

- New refusals against `main`, each where `main` merged by chance: a crossing beside a quoted value
  holding `<`; a move whose anchor was an id inside a comment or a processing instruction (an id
  inside a section anchors nothing, so such a line is diffed by Myers). The PRs list the measured
  cases.
- A tag that runs over lines counts its id on the line it starts on, as before, and an
  `id="…"` inside another attribute's value or an element's text still reads as an id: reading
  ids from whole tags cost about 12 ms per text at 2000 nodes.
- The scan visits every tag, where the old one looked only for `<!` and `<?`: the line merge alone
  costs 30 to 40 % more, a whole merge with its gate 3 to 10 %, linear in the text. The gate reads
  its texts again after the merge's readings are released.
