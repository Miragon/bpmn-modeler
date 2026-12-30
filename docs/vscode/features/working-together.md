# Working together on a model

A `.bpmn` file can change while it is open in the BPMN editor: a co-writer in a live designIQ session, a text editor
beside the diagram, a coding agent or a `git pull`. This page says what the editor does with such a change, what it
keeps of your work, and where the limits are.

The page describes VS Code. The desktop app behaves the same. IntelliJ and Orca differ where the page says so.

## When someone else changes the file

The diagram redraws with their change as soon as it arrives, and [marks what changed](#what-changed). What you were
doing stays:

- The selection, the zoom and scroll position, and the sub-process you drilled into.
- A label you are typing, with its text and cursor.
- A value you are typing in the properties panel, with its cursor, and the list items you opened there, such as an
  input mapping or a header.
- A shape you are dragging. The drag goes on, and the drop lands in the new diagram.
- An open search, with its results updated.

Their change wins where it hits what you are doing: they renamed the element whose label you are typing, changed the
panel field you are typing in, or deleted the shape you are dragging. Your input then ends, and a warning names the
element and, for typing, what you typed (Orca shows no warning yet). After a dropped panel value, keys you type go
nowhere until you click.

What you may notice:

- A change from outside clears your undo history, or part of it. See [Undo and redo](#undo-and-redo).
- In VS Code and the desktop app, an edit you made in the same moment stays in the diagram while it is combined with
  theirs, and their change can show up to a second later, longer on a large model. If combining takes longer than
  that, or you keep editing without a pause, your newest edit disappears and comes back once it is combined. The other
  hosts drop it; see the next section.
- A drag is started again in the new diagram from the same start point. A drag of a connection's bend point, end or
  segment ends instead when they added or removed a bend point on that connection.
- A list item you opened can show closed for a split second.
- A text or FEEL pop-up you were typing in comes back at its default size and place.
- While you type a label, a character you are still composing with an input method (IME) is lost, and the label's own
  undo starts over.
- Backspace, Delete and arrow keys pressed while a panel field comes back are lost. Typed characters are kept.
- A focused checkbox in the panel loses the focus.
- Outside Orca, while someone types, their changes arrive in steps, at most about three times a second and less often
  on a large model.
- A tab in the background catches up when you show it again.

While their text is not a valid diagram, for example half-typed XML, conflict markers or an empty file, the diagram
stays as it was, read-only, and a banner says why. Editing comes back with the next valid text.

## What changed

Each element that someone else created or changed gets a violet mark: a dashed outline around a shape and its label, a
glow along a connection. The mark stays until you select or edit the element. Press <kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>A</kbd>
to clear every mark in the diagram you see at once.

Where a shape was deleted, a dotted outline shows its old place. It stays for at least four seconds and then until you
next click in the diagram, select something or edit. In a sub-process you have not opened, it waits until you do. A
deleted connection shows nothing.

- The editor does not know who made a change, so every mark looks the same. Your own change to the file from outside
  the diagram, such as in the text editor or by a `git pull`, is marked too.
- An automatic layout by someone else moves nearly everything, so it marks nearly everything.
- A change inside a collapsed sub-process is marked on the element inside it. The closed sub-process shows no mark.
- The marks are only on your screen: never in the file, the diff or the undo history. They are gone once you close the
  editor. In Orca, a file that switches between Design and Implement mode loses them too.

## Where an agent is working

An agent that edits the open file through designIQ local, such as Claude Code, shows on the canvas while it works: a
dash-dotted outline in the agent's colour around each element it creates or changes, with its name. The outline is
there as soon as the agent tries an edit, so you often see it before the file changes. It goes when the agent has moved
on or its session ended.

An agent without an outline in the view you see is named in a small list at the top right. It has only read the file,
has only deleted something, or works in another sub-process.

- This works in VS Code and the desktop app, for BPMN files. IntelliJ and Orca do not show agents yet.
- The agent has to run on the same side as the editor: on the same computer, or in the same VM, container, WSL or SSH
  host. The file has to lie below the models folder of a `designiq.yml`.
- An agent that writes the file without designIQ local gets no name. You still see [what it changed](#what-changed).
- The outlines are only on your screen: never in the file, an exported image or the undo history.
- No agent shows although one is working? The *bpmn.modeler* output channel names the folder the agents are read
  from, and says when it does not exist.

## Where others are in a designIQ document

Open a model from designIQ in VS Code, and the canvas shows who else is in it: a solid outline in each person's
colour around what they select, with their name, and a dash-dotted one for an agent. Someone who has selected nothing
in the view you see is named in the list at the top right.

You also see where the others point: an arrow in their colour, with their name beside it.

The others see what you select in the same way, as long as the diagram is on your screen, also while you type in the
terminal or a chat, and your mouse pointer while it is over the diagram. They no longer see either once the diagram's
tab is hidden or closed.

- This needs a version of the designIQ extension that shares who is there. With an older one nobody shows.
- To keep your selection and your pointer to yourself, turn off `designiq.presence.shareSelection` in the settings. You still see the
  others.
- Pointers show in the main diagram only. While you have a sub-process open, nobody sees your pointer and you see none.
- This works in VS Code only. The desktop app cannot run the designIQ extension yet, and IntelliJ, Orca, the DMN and
  the form editor do not show anyone either.

## When your edit and theirs cross

Sometimes you edit the diagram in the very moment their change arrives. In VS Code and the desktop app the editor
then combines both:

- Edits of different elements are both kept, except in the cases under [Limits](#limits). So are many edits of
  different parts of one element, for example your rename of a task and their move of it. Limits names the ones that
  count as the same part.
- Where you both changed the same part, their change wins, for example when you both renamed one task. Two additions
  at one spot that start the same way count as the same part too, for example when you both give one task its first
  input mapping or header.
- Several edits you made in quick succession can cross their change together. Then only the edit that clashes is
  dropped, along with what belongs to it, such as the flow of an element you appended. Your other edits are kept.
- A warning names the element whose edit was dropped, for example: _Your last edit of "Check order" in order.bpmn was
  discarded: the file changed at the same time, and the editor now shows the file's content._ When the diagram's tab
  is hidden, the warning ends after "at the same time": the diagram shows the file's content once you switch back to
  it. **Show Log** lists each dropped edit.
- Edits lost within one second share one warning. While a warning is open, edits lost in the next 30 seconds raise no
  new one; the log lists them.

The other hosts do not combine edits yet:

- **IntelliJ** drops your edit and shows a warning that names the file but not the element
  ([#3068](https://github.com/Miragon/bpmn-modeler/issues/3068)).
- **Orca** drops your edit without a warning ([#3035](https://github.com/Miragon/bpmn-modeler/issues/3035)). The
  diagram shows the other change.

## Undo and redo

<kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>Z</kbd> undoes only what you did in this editor, never a co-writer's change.
<kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>Shift</kbd>+<kbd>Z</kbd> or <kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>Y</kbd> redoes it.
**Edit > Undo** and **Edit > Redo** in the menu bar and the Command Palette's own **Undo** and **Redo** do the same.
[Canvas and shortcuts](/vscode/features/canvas#undo) has the details.

- A change from outside that adds, removes, replaces, renames, moves or resizes elements, bends flows or changes what
  the canvas does not draw, such as documentation, an input mapping, a condition, a script or an attribute like
  **Asynchronous before**, keeps those of your steps that change nothing it changed (the same name, field, position or
  size, or a flow at a moved element) and put nothing into or out of a changed sub-process, pool or task. A step that
  created, deleted, replaced, moved or resized an element goes when the change adds something to that element or takes
  something from it, such as a flow or a task inside it. So does a step on an element whose sub-process, or on a
  boundary event whose task, the change replaced. A change of what the canvas draws, such as a loop marker or a
  default flow, clears the history. A step that goes takes every older undo step, or every later redo step, with it.
  This holds too in a file with an attribute its element's type does not know, such as an assignee on a service task.
  Any other change from outside clears the history. The first undo or redo that then finds nothing says _Undo history
  was reset by a change made outside this editor._ In Orca the history clears without that message.
- In VS Code the keys act on the diagram wherever the focus is while a BPMN tab is active, for example in the Problems
  view. Text inputs, the fields of the **Deploy** and **Add-ons** views and the terminal keep their own undo. In the
  desktop app the keys do nothing while the focus is outside the editor.

These still undo the file's last change, whoever made it, so they can take back a co-writer's change:

- The keys in the VS Code Explorer. There they undo a file operation and, with none left, the file's last change. With
  `explorer.enableUndo` turned off, they act on the diagram there too.
- The keys in the DMN and form editors ([#3073](https://github.com/Miragon/bpmn-modeler/issues/3073)).

## Saving while someone writes

- A save also writes the value you are still typing in the properties panel.
- If their change arrives in the same moment, the save keeps the file with their change. Your edit then goes the usual
  way: combined with theirs, or dropped with the warning.
- With designIQ 5.21 and earlier, a save can fail with "The content of the file is newer" and leave the tab unsaved,
  and a rare timing lets a save write over a co-writer's change. Update designIQ to 5.22 or later, which fixes both.

## Limits

- Two people cannot change the same part of one element at once; the other change wins. With designIQ, when you both
  rename one element and your name gets there first, the result can mix letters of both names, without a warning
  ([design-iq#571](https://github.com/Miragon/design-iq/issues/571)).
- Two changes that the file keeps on the element's own tag, such as its name and its job priority, or two such
  settings, count as the same part, so your edit is dropped with the warning.
- An event or a gateway has its label outside the shape. A rename of it and a move, a setting or the documentation of
  it count as the same part, and so do a move of it and a move of its label. Your edit is dropped with the warning.
- Combining checks that the result is still a valid diagram, that no connection ends away from its shapes, that
  it does not keep two people's documentation of one element or their route of one connection side by side, and that
  each change stays in the element it was made in. So when you move an element while a co-writer connects a new
  element to it, or the other way round, or when you both edit one element's documentation or bend one connection,
  your edit is dropped. The same happens when you change one of several elements that read alike, such as service
  tasks of one job type, while a co-writer changes the type of another one or deletes and restores it. Two edits that each make sense can still be joined into one that does not: a message and a timer definition
  added to one start event in the same moment give a start event with both.
- When you and a co-writer move the elements at a connection's two ends, or one of you moves an end while the other
  bends it, the connection can take a route neither of you drew, without a warning. Where that route would lose a bend
  one of you drew, your edit is dropped with the warning.
- The diagram marks what changed, but not who changed it. It shows where an agent of designIQ local is working now and,
  in a document opened from designIQ, where everyone is. A person who works on the same file on disk does not show.
- A co-writer that writes the XML in another layout, such as other indentation or attribute order, changes nearly
  every line, so your crossing edit is dropped even when it touched another element
  ([#3067](https://github.com/Miragon/bpmn-modeler/issues/3067)). designIQ writes the same layout as the editor.
- A very large change on either side, such as a big paste or an automatic layout of a large model, is not combined: when
  their change or yours adds and removes more than about a thousand lines in all, your crossing edit is dropped even
  when it touched another element.
- An edit that refers to an element they deleted in the same moment, such as a flow you drew to it, is dropped.
- A change on disk while the tab has unsaved edits does not show: VS Code keeps your version, and the next save asks
  whether to overwrite the file ([#3066](https://github.com/Miragon/bpmn-modeler/issues/3066)). Auto save keeps that
  window short.
- The DMN and form editors do not combine edits: a crossing edit is dropped with the warning
  ([#3100](https://github.com/Miragon/bpmn-modeler/issues/3100)).
- A few losses get no warning that names them, such as the keys and IME input above
  ([#3077](https://github.com/Miragon/bpmn-modeler/issues/3077)).
- The editor is made for two to four people at a time on models of up to about 500 elements. Larger models work, but
  changes from others take longer to show there.
