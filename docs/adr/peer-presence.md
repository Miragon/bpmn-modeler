# Presence of others

- Status: accepted
- Last reviewed: 2026-12-25

## Context

Several people and agents can work on one BPMN file at once, and the canvas does not say who or where.
designIQ already knows: it keeps a record of each peer per document
([Miragon/design-iq#608](https://github.com/Miragon/design-iq/issues/608)). What a co-writer changed is
marked separately and without a name ([Marks of an outside change](outside-change-marks.md)).

## Decision

The BPMN canvas outlines what each peer selects or edits in that peer's colour, with the name beside it
([#3169](https://github.com/Miragon/bpmn-modeler/issues/3169)). The feature `peerPresence` lives once in
the package, on the viewer, the designer and the modeler, so every host has the drawing. A host has to
send the peers; none does yet, as reading designIQ's records is a separate step.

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

Costs: a copy of designIQ's types that no check holds equal, and seven colours twice that follow its
palette by slot number.

## Consequences and enforcement

`presencePlan.spec.ts` and `contour.spec.ts` hold who is outlined, who is listed and where a line runs;
`peerPresence.browser.spec.ts` holds the drawing across imports, patches, edits, planes and zoom, an export
equal to one without peers, and the contrast of every slot in each theme.
