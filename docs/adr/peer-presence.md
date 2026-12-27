# Presence of others

- Status: accepted
- Last reviewed: 2026-12-27

## Context

Several people and agents can work on one BPMN file at once, and the canvas does not say who or where.
designIQ already knows: it keeps a record of each peer per document
([Miragon/design-iq#608](https://github.com/Miragon/design-iq/issues/608)). What a co-writer changed is
marked separately and without a name ([Marks of an outside change](outside-change-marks.md)).

## Decision

The BPMN canvas outlines what each peer selects or edits in that peer's colour, with the name beside it, and
draws an arrow where a person points
([#3169](https://github.com/Miragon/bpmn-modeler/issues/3169)). The feature `peerPresence` lives once in
the package, on the viewer, the designer and the modeler, so every host has the drawing. A host has to
send the peers. VS Code and the desktop app do, from one source per document, which its uri decides: a
`file:` document shows the agents that work through designIQ local, a `designiq:` document the people and
agents in its live room. Rooms show in VS Code only: the desktop app does not carry designIQ's extension.
No other document has peers, so an old revision or a merge side shows none.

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
- **Page state only.** The outlines and the pointers lie in canvas layers of their own and the list beside the
  SVG, so none reaches the export, the sync, the undo stack or the selection.
- **Nobody is silently missing.** A peer without an outline in the shown plane (only read, removed what it
  names, works in another sub-process) is named in a list at the top right. It exists only while it has an entry.
  A peer whose outline is merely scrolled out of view is not listed, or the list would flicker while
  the user pans.
- **One name per peer.** It stands at the pointer while the view shows it, else at an outline. The list ignores
  pointers, or it would flicker with every move.
- **A moved pointer redraws nothing else.** Pointers arrive up to 30 times a second. A snapshot that differs in
  them alone moves the arrows and leaves every outline as it is.
- **Pointers live in the root view.** Their coordinates are those of the diagram's root plane. A sub-process plane has
  its own, so there the canvas draws no pointer and shares none.
- **Not colour alone.** Every peer carries its name; an agent's line is dash-dotted, a person's solid. The outlines start 10px
  outside a shape, clear of the selection's and an outside change's at 5px, and those of several peers on
  one element nest.
- **The delivered colour is for the light canvas only.** Dark and high contrast take a colour of ours per
  palette slot, since designIQ tunes its hex for a light ground. A colour without a slot we know becomes
  neutral there, and the name still tells the peers apart.

Rejected: an overlay per element, which diagram-js moves on every zoom step and drops with its element; a canvas
marker, which cannot show two peers on one element; and a colour computed from the hex for dark, which lets
two peers look alike.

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

### designIQ rooms

The designIQ extension exports the presence of a room as `v1`
([design-iq#612](https://github.com/Miragon/design-iq/pull/612)), and the editor of a `designiq:` document
takes part in it through the port `RoomPresenceSource`.

- **Only a `designiq:` document asks.** designIQ is neither looked up nor started for any other. One
  adapter calls `getExtension`; a missing extension, an older one, one that fails to start and a room it
  does not know all mean the same: nobody shows and nothing is shared. The editor looks again when it is shown again.
- **Shown while in view, not while focused.** The others see the selection as long as the diagram is on
  screen, also while its user types in a terminal. A hidden or closed editor withdraws. An empty selection
  says "here, nothing selected", which is not the same as withdrawn.
- **The page reports ids the others know**: the model's own, a label as its element, never a plane's. It
  reports a selection that has settled, and the one from before a drag while it runs: a re-import and a drag
  both clear the selection for a while, and the others would lose the element that is being worked on.
- **designIQ decides whether to share.** Its setting `designiq.presence.shareSelection` is the only switch.
  It covers the pointer too.
- **A pointer is sent only while a person is there to see it.** `PeerPresenceQuery` tells the page whether one is,
  so a local file, an empty room and a room of agents cost no message. The page sends at most one per 33 ms, the
  rate at which designIQ passes them on.
- **A hidden editor forgets its pointer**, unlike its selection: when a hidden page hears that the pointer
  left it is up to the browser, and no old place may come back with the tab.
- **No clock of ours.** designIQ removes its peers itself.
- **designIQ's file is copied.** `design-iq-api.ts` is its `.d.ts`, unchanged but for the indentation, and a spec pins
  its peer to ours.

Rejected: `extensionDependencies`, since designIQ is optional and not in the Marketplace; and the presence
in the core as a designIQ type, which would tie IntelliJ and Orca to a VS Code extension.

### Costs

A copy of designIQ's types and rules that no check holds equal to designIQ's, seven colours twice that follow
its palette by slot number, and two small folder reads a second while a diagram is shown. An agent on the
other side of a VM, container, WSL or SSH border does not show, since its records lie there.

## Consequences and enforcement

`presencePlan.spec.ts`, `contour.spec.ts` and `pointer.spec.ts` hold who is outlined, who is listed, where a line
runs, where a name stands and when only pointers moved; `peerPresence.browser.spec.ts` holds the drawing across
imports, patches, edits, planes and zoom, an export equal to one without peers, and the contrast of every slot in
each theme.

`selectionIds.spec.ts` holds the ids a selection is shared under, `ownSelection.browser.spec.ts` and
`ownPointer.browser.spec.ts` when a selection and a pointer are reported. `LiveRoomPresence.spec.ts` holds who is
asked for a room, when a selection and a pointer are withdrawn and what a page is sent, and
`describeRoomPresenceSourceContract` holds every adapter of that port equal.

`design-iq-agents.spec.ts` runs designIQ's cases and pins the copied types to ours, `LocalAgentPresence.spec.ts`
holds the loop, the expiry and what a page is sent, `describeAgentRecordSourceContract` holds every adapter of
the port equal, and the smoke suite `peer-presence` shows an agent, and a room over a stub of designIQ's
extension, in a real VS Code. Smoke and end-to-end
runs set `DESIGNIQ_STATE_DIR`, so they never show an agent of the developer's own.
