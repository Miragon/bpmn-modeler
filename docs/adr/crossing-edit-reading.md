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
sections without changing an outcome; the gate's element rule read ownership by its own string
rule, popping its nesting on a close inside a comment or a CDATA section, apart from the element
tree.

## Decision

- **One reading per text** (`textReading`, `libs/shared` `textMerge/domain/`). One forward scan
  (`markupScan`) finds the comments, CDATA sections, processing instructions and declarations as
  saxen, which bpmn-moddle parses with, does: at each `<` outside markup, a section runs to the
  first closer from that `<` (so `<!-->` and `<?>` close at once), and a tag to the first `>`
  outside quoted values, so an opener inside a value opens nothing. The reading holds each line
  as read (each character of a section masked), the sections each line holds a part of, and the
  ids each line carries as markup, read from the line as read on first asking, as a merge asks for
  few lines.
- **No reader scans a line as written.** The anchored alignment pairs lines that carry an id as
  markup in both texts; the put-back clash compares what names a deleted and an inserted line
  alone, read where each side holds them: its ids as markup, and the text of the sections on it,
  as a comment has no id but is written by hand; the one-value rule (`textRanges`), the base
  under own edits, the element tree and the route lines read lines as read; `xmlTags` of a whole
  text hides the same sections. A reader that scans one line, such as the element merge's tag
  merge or its bounds and label patterns on a node's lines, gets a line as read, which holds
  exactly the markup of the whole text on it but a tag that runs past its line.
- **One owner rule** ([#3186](https://github.com/Miragon/bpmn-modeler/issues/3186)). The scan
  gives each tag's offsets, and the reading each line's shape (`lineShapes`) from them in one pass:
  the tags that start on it, a tag over lines counted once on the line it starts on, and the start
  tag at its first column. On it the element tree and the gate's element rule (`lineOwnership`)
  read the same owner: a line that opens with a start tag with an `id` (or, for a DI node, a
  `bpmnElement`) opens that node; any other line, one that starts with a close included, belongs
  to the node open at its start. The gate reads finer in two places, where the tree keeps
  reading as it did: a tag over lines opens its node there and its lines belong to it, where the
  tree, whose per-line rules (tag merge, bounds, labels) read a tag on one line, keeps them as lines
  of its owner; and a DI node without an id belongs to the element it draws, where the tree keeps
  it a child of its owner. A coarser tree is safe behind a finer gate, which judges the element the
  tree did not key. The tree refuses a text it cannot nest (an unbalanced close, a start tag over
  lines that holds children), where the gate keeps reading, its top kept open.
  `lineOwners.spec.ts` holds both on one table.
- **Where the parser may read otherwise, refuse.** A text with a section or a tag never closed, or
  a tag the tag pattern does not read (a `<` inside it, also in a quoted value, which saxen takes
  and no XML allows, a quote never closed, a name saxen does not take) is unreadable
  (`TextReading.unreadable`): the line merge and the element merge refuse it as `sameLines`, as
  their line readers would read it otherwise than the parser. Most tags match that pattern, so the
  scan reads them by one native match each.
- **Read once per merge.** Inside `withTextReadings` (a crossing merge, the gate's element rule,
  the names of edited elements) `textReading` keeps up to eight readings, as a crossing merge
  reads base, ours and theirs and, where it derives routes, their route sides; when the outermost
  scope ends only the last stays, so a large model's texts are released.

## Enforcement

- `lineOwners.spec.ts`: the gate's and the tree's owner of each line on one table (sections,
  sections saxen closes at once, unbalanced closes, two tags on a line, tags over lines, DI nodes
  with and without an id); the tree answers every row it reads as the gate does, or names where it
  reads coarser. `lineShapes.spec.ts` pins the shapes, and that a tag never closed before many
  lines is read in linear time.
- `lexicalReaders.spec.ts`: each reader, and each pair of edits through the line merge, the
  element merge and the gate's element rule, reads and merges a text whose comments, CDATA
  sections or processing instructions hold markup (tags, closes, ids, split over lines) as the same
  text with no markup character in its sections; its own scan finds the sections. Red on the
  readers as they were.
- `markupScan.parser.spec.ts`: on the reviewed texts and 3000 generated ones (random fragments
  and trees with sections, quoted values and tags over lines), every text saxen reads without an
  error is unreadable or yields saxen's sections and tags in order, and every text saxen finds a
  section or tag never closed in is unreadable. Red on the scan that searched closers from the
  opener's end.
- `textReading.spec.ts`; `crossingBpmnEdit.cases.json`, which the core's gate and the emulator's
  answer: each side changing another line of a script in CDATA, or of one holding a comment, with
  a line like a tag, is refused; a comment both moved beside the document's change of the line
  before its new place is merged by element once, with a tag in it or without one; two edits of a
  script after `<!--->`, or after a task whose name holds `<!--`, are refused.

## Alternatives rejected

- **Masking per reader**, as the element tree did for comments and CDATA and #3231 proposed for
  the one-value rule: every new reader repeats it, and the readers drift.
- **`commentAndCdataRanges` from `modeler-types`**: it serves code-link scans of source files,
  where a bare `<!--` is code and hides nothing, and it knows no processing instruction.
- **A parser (moddle, saxen)**: the merge works on lines and keeps the text as written; moddle
  drops comments, and a parse per text costs more than the scan.

## Costs

- An unreadable text is refused where main merged it: a crossing beside a quoted value holding `<`
  (not well-formed XML, which saxen takes) or a hand-written text saxen refuses anyway.
- An anchor now needs an id as markup on both sides, and an id inside a section anchors nothing; a
  line both texts hold once whose id one side commented out is diffed by Myers.
- A tag that runs over lines counts its ids on the line each stands on, as before; an edit of its
  lines merges by element only as a line of its owner, as before. Our modeler writes none.
- An `id="…"` inside another attribute's value or an element's text still reads as an id, as
  before; reading ids from whole tags cost a scan of every tag, about 12 ms per text at 2000 nodes.
- The scan visits every tag, as saxen does; the gate reads its texts again, as a merge's readings
  are released when it ends. See the PR for the measured cost at 2000, 5000 and 10000 nodes.
