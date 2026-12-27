# Presence of others

- Status: accepted
- Last reviewed: 2026-12-27

## Context

Several people and agents can work on one BPMN file at once, and the canvas does not say who or where.
designIQ already knows: it keeps a record of each peer per document
([Miragon/design-iq#608](https://github.com/Miragon/design-iq/issues/608)). What a co-writer changed is
marked separately and without a name ([Marks of an outside change](outside-change-marks.md)).

## Decision

The BPMN canvas outlines what each peer selects or edits in that peer's colour, with the name beside it
([#3169](https://github.com/Miragon/bpmn-modeler/issues/3169)). The feature `peerPresence` lives once in
the package, on the viewer, the designer and the modeler, so every host has the drawing. A host has to
send the peers: VS Code and the desktop app send the agents that work through designIQ local.

- **designIQ owns the shape.** `Peer`, `PeerUser` and `CanvasPresence` in `libs/modeler-types` restate
  its `design-iq-api.d.ts`, which this repository cannot import. Within v1 no field changes or goes,
  `Peer` and `CanvasPresence` may gain fields and `PeerUser` never does. A reader ignores what it does not
  know, and the page passes a snapshot on unchanged.
- **One message, always the full snapshot.** `PeerPresenceQuery` replaces the one before, an empty one
  included, so a lost or late message heals with the next. The host decides who is gone; the page runs
  no clock.
- **The page keeps the newest snapshot** and hands it to every surface before its first import, and the
  surface draws it again after an import, a patch, an edit or another plane. An id the diagram does not know is not
  drawn and stays in the snapshot: the element may arrive with the next text.
- **Page state only.** The outlines lie in a canvas layer of their own and the list beside the SVG, so
  neither reaches the export, the sync, the undo stack or the selection.
- **Nobody is silently missing.** A peer without an outline in the shown plane (only read, removed what it
  names, works in another sub-process) is named in a list at the top right. It exists only while it has an entry.
  A peer whose outline is merely scrolled out of view is not listed, or the list would flicker while
  the user pans.
- **Not colour alone.** Every peer carries its name; an agent's line is dash-dotted, a person's solid. The outlines start 10px
  outside a shape, clear of the selection's and an outside change's at 5px, and those of several peers on
  one element nest.
- **The delivered colour is for the light canvas only.** Dark and high contrast take a colour of ours per
  palette slot, since designIQ tunes its hex for a light ground. A colour without a slot we know becomes
  neutral there, and the name still tells the peers apart.

Rejected: an overlay per element, which diagram-js moves on every zoom step and drops with its element; a canvas
marker, which cannot show two peers on one element; a colour computed from the hex for dark, which lets
two peers look alike; and the peers' pointers, which are not drawn although the record carries them.

### Local agents

designIQ local writes one record per agent process into a folder of the user's home; the core's `presence/`
context reads it ([design-iq#611](https://github.com/Miragon/design-iq/issues/611)).

- **We read the records ourselves**, so a person who works locally needs no designIQ extension and no
  sign-in. We never create, write or delete anything in the folder: designIQ local cleans up, and each entry
  carries its expiry.
- **designIQ's rules are copied, not rewritten.** `design-iq-agents.ts` is its contract file, unchanged but
  for the formatting and one lint directive, and runs designIQ's own cases beside it. A fix goes to designIQ
  first and comes back as a new copy.
- **Polled, not watched.** One loop per host process reads for all editors, 500 ms after the last read
  ended and only while an editor is shown. A watcher needs the folder to exist and misses events on network
  and mounted drives.
- **Expiry has its own tick**, so a disk that hangs keeps no agent on the canvas.
- **Files are compared by their native real path**, through a port of its own: the existing `realPath` port
  uses `realpathSync`, which keeps the caller's letter case, so on Windows no agent would match.
- **Only a document whose uri is `file:`**, never by the scheme its handle reports, or an old revision would
  show the agents of today's file.
- **The snapshot follows the document**: the page gets it after every answer to its request for the file,
  an empty one included, and then on each change.

Rejected: designIQ's VS Code extension as the reader, which reaches one host only, needs a third install and
asks a person who works locally to sign in; a presence file beside the model, which shows in `git status`
and every file watcher; and presence in the document, where every tick would import and clear the undo
history.

### Costs

A copy of designIQ's types and rules that no check holds equal to designIQ's, seven colours twice that follow
its palette by slot number, and two small folder reads a second while a diagram is shown. An agent on the
other side of a VM, container, WSL or SSH border does not show, since its records lie there.

## Consequences and enforcement

`presencePlan.spec.ts` and `contour.spec.ts` hold who is outlined, who is listed and where a line runs;
`peerPresence.browser.spec.ts` holds the drawing across imports, patches, edits, planes and zoom, an export
equal to one without peers, and the contrast of every slot in each theme.

`design-iq-agents.spec.ts` runs designIQ's cases and pins the copied types to ours, `LocalAgentPresence.spec.ts`
holds the loop, the expiry and what a page is sent, `describeAgentRecordSourceContract` holds every adapter of
the port equal, and the smoke suite `peer-presence` shows an agent in a real VS Code. Smoke and end-to-end
runs set `DESIGNIQ_STATE_DIR`, so they never show an agent of the developer's own.
