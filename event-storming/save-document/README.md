# Dokument sichern: Ist-Boards im Event-Storming-Format

Acht Boards zeigen, was der Code heute tut, um das Dokument auf den Stand der Seite zu bringen, bevor es gespeichert wird oder die Seite verschwindet. Sie sind die Vorarbeit für [#1831 refactor(modeler-core): model per-session document sync as a DocumentSyncState aggregate with a flush lease](https://github.com/Miragon/bpmn-modeler/issues/1831) und bilden den Stand von Commit [`d58a64f6`](https://github.com/Miragon/bpmn-modeler/commit/d58a64f621d1c2b19d9b776e6505378a573c63b9) ab; alle Zeilenangaben unten zeigen auf diesen Commit.

Die `.storm`-Dateien sind Text im Format von `@miragon/event-storming-dsl` (Level `process`) und öffnen sich im Event Storming Modeler. Die Boards zeichnen den Ist-Zustand, kein Zielbild: Wo der Code etwas Fragwürdiges tut, steht ein roter Zettel daneben, die Zettel selbst beschönigen nichts.

## Die Boards

| Nr. | Datei | Thema | Zettel | davon Hot Spots |
| --- | --- | --- | --- | --- |
| 1 | [`1-seite-antwortet.storm`](1-seite-antwortet.storm) | Was die Seite antwortet, wenn ein Host oder der Core nach offenen Edits fragt, und wann sie sich sperrt | 32 | 4 |
| 2 | [`2-core-holt-edits.storm`](2-core-holt-edits.storm) | PendingEditsFlush: Skript-Tabs leeren, Seite fragen, je Antwort warten oder schreiben, Ergebnis safe, unavailable oder closed | 33 | 7 |
| 3 | [`3-speichern-und-deployen.storm`](3-speichern-und-deployen.storm) | VS Code holt vor jedem Save die Edits der Seite, beide Deploys tun es auf beiden Hosts im Core, und beide machen weiter, was der Flush auch ergibt | 31 | 6 |
| 4 | [`4-neu-laden-und-parken.storm`](4-neu-laden-und-parken.storm) | Zwei Abläufe, nach denen die Seite verschwindet: Reload Modeler und das Parken einer schweren verdeckten Seite; beide holen die Edits destruktiv | 30 | 4 |
| 5 | [`5-zweiter-editor-und-tab-zu.storm`](5-zweiter-editor-und-tab-zu.storm) | Ein zweiter Editor desselben Dokuments holt die Edits des ersten destruktiv, bevor er ihn ersetzt; ein geschlossener Tab holt nichts | 28 | 7 |
| 6 | [`6-intellij-speichern.storm`](6-intellij-speichern.storm) | Der Kotlin-Host fragt vor Save All jede Seite selbst und schreibt ihren Export am Core vorbei ins Document; der Core erfährt davon erst durch den Sync der Seite | 27 | 5 |
| 7 | [`7-intellij-schliessen.storm`](7-intellij-schliessen.storm) | Vor dem Schließen eines Tabs und vor jedem wiederholten Render sperrt der Kotlin-Host die Seite, lässt sie alles abgeben und schreibt den Export am Core vorbei ins Document | 32 | 4 |
| 8 | [`8-standalone.storm`](8-standalone.storm) | Das Theia-Frontend holt die Seite vor dem Beenden und vor einem Fensterwechsel selbst in sein Textmodell, am Core vorbei, und verweigert den Vorgang still, wenn eine Seite schweigt | 27 | 5 |

## Lesehilfe

- **Zeit** läuft von links nach rechts. Jedes Board hat die Bänder Nutzer und Plattform, Seite, Core und Host; wo Hosts abweichen, hat jeder Host eine eigene Zeile oder ein eigenes Board. Ein Zettel liegt im Band dessen, der entscheidet (Policy, Read Model) oder ausführt (Command, Event).
- **Zettel**: gelb Akteur, blau Command, orange Event, lila Policy (»Wenn …«), grün Read Model, rosa externes System, rot Hot Spot. Als Zettel zählen diese sieben Arten; graue Notizen und Linien zählen nicht.
- **Read Models** stehen über jeder Entscheidung von Core, Seite oder Host und sagen, was der Entscheider in dem Moment über die andere Seite weiß.
- **Namen**: Events heißen nach dem, was am Dokument oder für den Nutzer passiert ist. Im Protokoll heißt eine Nachricht der Seite …Command und eine des Hosts …Query; auf den Boards ist `FlushDocumentQuery` der Command »Offene Edits abgeben« und `DocumentFlushedCommand` sind die Antwort-Events der Seite, mit dem Status in Klammern.
- **Board-Grenzen**: Die Boards 3 bis 5 rufen »Edits ins Dokument holen« auf, dessen Inneres Board 2 zeigt; Board 2 und die Boards 6 bis 8 fragen die Seite, deren Antwort Board 1 zeigt. Eine Policy ohne auslösendes Event ist ein Einstieg von einem anderen Board, ein Event ohne Folge ein Ausgang; Notizen nennen das jeweilige Board.
- **Merge-Regeln** bleiben ein schwarzer Kasten (Board 2) mit den Ausgängen geschrieben, gemergt, teilweise gemergt, verworfen.
- **Dokument, Document, Textmodell**: »Dokument« ist der Text, den der Host als Wahrheit führt. Auf den IntelliJ-Boards heißt er wie in der Plattform »Document« (im Speicher, getrennt von der Datei), auf dem Standalone-Board »Textmodell« (Monaco in Theia).
- **Sprache**: Zettel und diese Datei sind deutsch, Status- und Protokollnamen stehen wie im Code.

## Hot Spots nach Gewicht

Das Gewicht misst die Folge, nicht die Häufigkeit; wie leicht ein Hot Spot eintritt, steht bei Gewicht 3 als Fenster dabei. Quelle ist entweder eine ADR (Kosten oder Restrisiko, dort als akzeptiert geführt), ein Issue, eine Frage aus #1831 oder ein eigener Befund aus dem Code, der in keiner ADR steht.

### Gewicht 3 · Ein Edit oder eine fremde Änderung geht ohne Hinweis verloren oder wird überschrieben

- **#3313 Panel-Eingabe bleibt liegen** · Issue · Board 1, 3 · Fenster breit: solange in der Seite ein Import wartet, auf einer verdeckten Seite bis zum nächsten Fenster  
  Wartet ein Host-Text, antwortet die Seite host-updated, bevor sie nach wartender Panel-Eingabe sieht. Der Aufrufer speichert oder deployt ohne sie (Symptom auf Board 3).  
  Auf Board 3 (»#3313 safe trotz Panel-Eingabe« an »Als sicher gemeldet (safe)«): Wartet in der Seite eine Änderung von außen, antwortet sie host-updated, bevor sie die Eingabe im Eigenschaften-Panel übernimmt. Der Flush endet safe, der Deploy speichert und deployt ohne die Eingabe, ohne Hinweis.  
  Belege: [#3313 [Bug]: A deploy misses properties panel input while an outside change waits in the page](https://github.com/Miragon/bpmn-modeler/issues/3313), [flushResponder.ts:100-103](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/libs/editor-chrome/src/document/service/flushResponder.ts#L100-L103)
- **#2118 Export ohne Prüfung der Revision** · Issue · Board 8 · Fenster schmal: eine Änderung des Hosts ist noch unterwegs zur Seite  
  Ein Export, der eine Änderung des Hosts auf dem Weg zur Seite kreuzt, wird ohne Revisionsprüfung über das ganze Textmodell geschrieben und überschreibt die fremde Änderung ohne Hinweis.  
  Belege: [#2118 [Bug] Check the revision before writing a flushed export that races a host update](https://github.com/Miragon/bpmn-modeler/issues/2118), [adr/webview-protocol-and-sync.md:209-211](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/webview-protocol-and-sync.md?plain=1#L209-L211), [modeler-custom-editor-contribution.ts:316-324](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/libs/standalone-extension/src/adapter/in/modeler-custom-editor-contribution.ts#L316-L324)
- **Q7: Edit vor Absturz kann fehlen** · ADR-Restrisiko · Board 7 · Fenster nur bei einem Absturz der Bridge  
  Edits, die das Document vor einem Absturz nie erreicht haben, können verloren gehen: Die Rettung fragt nur Seiten, die noch leben und antworten. #1831 führt das als Q7.  
  Belege: [adr/intellij-bridge.md:123-124](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/intellij-bridge.md?plain=1#L123-L124), [#1831 refactor(modeler-core): model per-session document sync as a DocumentSyncState aggregate with a flush lease](https://github.com/Miragon/bpmn-modeler/issues/1831)
- **Edit nach Entsperren überschreibbar** · ADR-Restrisiko · Board 7 · Fenster schmal: solange nach dem Entsperren ein gedrosselter Import wartet  
  Ein Edit, den der Nutzer nach dem Entsperren macht, während ein gedrosselter Import noch wartet, kann überschrieben werden. Außerdem leert jedes wiederholte Render den Undo-Stack der Seite.  
  Belege: [adr/intellij-bridge.md:113-114](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/intellij-bridge.md?plain=1#L113-L114)
- **#2118 wartet nicht auf den Merge** · ADR-Restrisiko · Board 8 · Fenster schmal: ein Sync der Seite wird im Core noch gemergt  
  Antwortet die Seite host-updated, macht das Frontend sofort weiter und wartet nicht auf einen Sync, den der Core noch mergt. Beim Beenden kann dieser Edit fehlen. Nur ein Flush über PendingEditsFlush würde das schließen.  
  Belege: [#2118 [Bug] Check the revision before writing a flushed export that races a host update](https://github.com/Miragon/bpmn-modeler/issues/2118), [adr/webview-protocol-and-sync.md:211-213](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/webview-protocol-and-sync.md?plain=1#L211-L213)
- **Skript-Edit in der Pause weg** · ADR-Kosten · Board 5 · Fenster schmal: 300 ms Pause eines Skript-Tabs  
  Ein Skript-Edit, der beim Schließen des Diagramms noch in seiner 300-ms-Pause wartet, geht verloren, ebenso ein behaltener ungeschriebener.  
  Belege: [adr/bpmn-editor-undo.md:237-238](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/bpmn-editor-undo.md?plain=1#L237-L238), [adr/architecture-and-hosts.md:224-225](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/architecture-and-hosts.md?plain=1#L224-L225)
- **Core-Write wird überschrieben** · ADR-Kosten · Board 6 · Fenster schmal: zwischen Core-Write und seinem Render in der Seite  
  Ein Schreiben des Cores (Engine-Version ändern, Migrate All) erhöht die Revision des Hosts nicht. Ein Sync der Seite von davor trägt dieselbe Revision, wird angenommen und überschreibt den Core-Write. Nach meiner Lesart gilt das auch für den Export eines Flushs, denn er besteht dieselbe Revisionsprüfung.  
  Belege: [adr/intellij-bridge.md:183-185](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/intellij-bridge.md?plain=1#L183-L185), [#1831 refactor(modeler-core): model per-session document sync as a DocumentSyncState aggregate with a flush lease](https://github.com/Miragon/bpmn-modeler/issues/1831), [EditorSessionRouter.kt:771-774](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/apps/intellij-plugin/src/main/kotlin/io/miragon/intellij/bpmn/bridge/EditorSessionRouter.kt#L771-L774)
- **Q6: Eingabe geht mit der Seite** · Frage aus #1831 · Board 1, 4, 5, 7 · Fenster schmal: offene Eingabe und wartender Host-Text zugleich  
  Beim destruktiven Flush gewinnt host-updated ebenfalls. Was die gesperrte Seite noch hielt (Eingabe im Panel, ein zurückgehaltener Sync), schickt sie nicht mehr ab; Reload und zweiter Editor fahren trotzdem fort (Boards 4 und 5), nur das Parken gibt auf.  
  Auf Board 4 (»Q6: Eingabe geht mit der Seite« an »Als sicher gemeldet, Seite gesperrt«): Wartet in der Seite ein Host-Text, antwortet sie auch destruktiv host-updated, ohne ihre offene Eingabe abzugeben. Der Flush endet safe, die Seite lädt neu, die Eingabe ist ohne Hinweis weg. Das Fenster ist schmal: Eingabe im Panel-Debounce oder ein zurückgehaltener Sync, während ein Import wartet.  
  Auf Board 5 (»Q6: Eingabe geht mit der Seite« an »Als sicher gemeldet, Seite gesperrt«): Wartet in der ersten Seite ein Host-Text, antwortet sie host-updated, ohne ihre offene Eingabe abzugeben; der Flush endet safe und der Tab schließt. Die Eingabe ist ohne Hinweis weg.  
  Auf Board 7 (»Q6: Eingabe geht mit der Seite« an »Wartet eine Änderung von außen?«): Wartet eine Änderung von außen, fragt der Kotlin-Host die Seite gar nicht; antwortet die Seite selbst host-updated, gibt sie nichts ab. Der Tab schließt trotzdem, die offene Eingabe ist ohne Hinweis weg.  
  Belege: [#1831 refactor(modeler-core): model per-session document sync as a DocumentSyncState aggregate with a flush lease](https://github.com/Miragon/bpmn-modeler/issues/1831), [flushResponder.ts:114-117](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/libs/editor-chrome/src/document/service/flushResponder.ts#L114-L117), [adr/webview-protocol-and-sync.md:125-127](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/webview-protocol-and-sync.md?plain=1#L125-L127), [CommandController.ts:155-161](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/apps/vscode-plugin/src/modeler/bpmn/adapter/in/CommandController.ts#L155-L161), [EditorSessionRouter.kt:697-698](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/apps/intellij-plugin/src/main/kotlin/io/miragon/intellij/bpmn/bridge/EditorSessionRouter.kt#L697-L698)
- **Weiter trotz unavailable** · Eigener Befund · Board 5, 7, 8 · Fenster schmal: nur wenn die Seite gerade einen Edit hält  
  Antwortet die erste Seite nicht in 500 ms (etwa mitten in einem langen Import), schließt ihr Tab trotzdem. Was sie noch hielt, ist weg; der Hinweis nennt nur den geschlossenen Editor, keinen verlorenen Edit.  
  Auf Board 7 (»Weiter trotz unavailable« an »Kein Export erhalten«): Antwortet die Seite nicht in 250 ms, schließt der Tab trotzdem; der Host schickt nur noch die Freigabe. Was die Seite hielt, ist ohne Hinweis weg.  
  Auf Board 8 (»Weiter trotz unavailable« an »Wenn jede Seite geantwortet hat und nichts scheiterte: weitermachen«): Meldet die Seite unavailable, beendet die App trotzdem oder der Tab zieht um. Die ADR nennt den Grund (ein Nein würde das Beenden blockieren), aber was die Seite noch hielt, ist ohne Hinweis weg.  
  Belege: [ReplacedEditorFlush.ts:21-23](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/libs/modeler-core/src/editorSession/service/ReplacedEditorFlush.ts#L21-L23), [DocumentFlushService.ts:65-66](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/libs/modeler-core/src/editorSession/service/DocumentFlushService.ts#L65-L66), [EditorSessionRouter.kt:689-691](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/apps/intellij-plugin/src/main/kotlin/io/miragon/intellij/bpmn/bridge/EditorSessionRouter.kt#L689-L691), [adr/webview-protocol-and-sync.md:208-209](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/webview-protocol-and-sync.md?plain=1#L208-L209), [modeler-custom-editor-contribution.ts:176-180](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/libs/standalone-extension/src/adapter/in/modeler-custom-editor-contribution.ts#L176-L180)
- **Schließen holt keine Edits** · Eigener Befund · Board 5 · Fenster schmal: Panel-Debounce 600 ms, Label in Arbeit  
  Kein Dispose-Pfad ruft den Flush, und die Seite flusht beim Entladen nicht. Eingabe im Panel-Debounce, ein Label, das gerade getippt wird, und ein zurückgehaltener Sync gehen beim Schließen ohne Hinweis verloren. #1831 nennt dazu #1975.  
  Belege: [#1831 refactor(modeler-core): model per-session document sync as a DocumentSyncState aggregate with a flush lease](https://github.com/Miragon/bpmn-modeler/issues/1831), [EditorSessionLifecycle.ts:40-44](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/libs/modeler-core/src/editorSession/service/EditorSessionLifecycle.ts#L40-L44), [adr/editing-across-reimport.md:169-170](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/editing-across-reimport.md?plain=1#L169-L170)

### Gewicht 2 · Ein Edit kommt zu spät oder mit Hinweis nicht an, ein Status stimmt nicht, oder ein Ablauf endet ohne Meldung

- **#3039 zählt abgelehnten Sync mit** · Issue · Board 2, 3  
  Der Core merkt sich einen Sync der Seite als ihren letzten Stand, auch wenn der Host ihn abgelehnt hat. Ein Flush, der danach auf clean wartet, vergleicht mit einem Text, den das Dokument nie bekam, und meldet unavailable bis zum nächsten gültigen Sync. Heute ohne sichtbare Folge, weil Save und Deploy den Status nicht lesen; das Parken liest ihn.  
  Auf Board 3 (»#3039 Status bleibt ungelesen« an »Nicht geholt (unavailable, closed)«): Auf IntelliJ merkt sich der Core einen im Debounce abgelehnten Sync als letzten Stand; der Flush meldet dann unavailable bis zum nächsten gültigen Sync. Sichtbar wird das nicht, weil Save und Deploy den Status nicht lesen.  
  Belege: [#3039 [Bug] The core records a page sync the host refused as the page's latest content](https://github.com/Miragon/bpmn-modeler/issues/3039), [orderedDocumentDispatch.ts:23-27](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/libs/modeler-core/src/editorSession/service/orderedDocumentDispatch.ts#L23-L27), [adr/intellij-bridge.md:213-216](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/intellij-bridge.md?plain=1#L213-L216)
- **saveDocument flusht nicht** · ADR-Restrisiko · Board 6  
  Nur Save All kündigt sich an. Wird ein einzelnes Document gespeichert (saveDocument), fragt niemand die Seite; ein offener Edit landet nach dem Save und lässt das Document ungesichert.  
  Belege: [adr/webview-protocol-and-sync.md:204-205](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/webview-protocol-and-sync.md?plain=1#L204-L205)
- **Sync unterwegs: Save ohne den Edit** · ADR-Restrisiko · Board 6  
  Ein Sync, den die Seite vor der Frage abschickte und dessen Schreiben den EDT noch nicht erreicht hat, landet nach dem Save: Die Seite meldet clean, die Datei ist ohne den Edit gespeichert, das Document danach wieder ungesichert.  
  Belege: [adr/webview-protocol-and-sync.md:204-205](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/webview-protocol-and-sync.md?plain=1#L204-L205), [adr/intellij-bridge.md:119-122](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/intellij-bridge.md?plain=1#L119-L122)
- **Peer tippt: Save ohne Seiten-Edits** · ADR-Kosten · Board 1, 3, 6  
  Ein Save während eines Stroms fremder Änderungen, der nie pausiert, behält das Dokument des Hosts; auf einer verdeckten Seite so lange, wie ein Text auf das verdeckte Fenster wartet, plus einen Import.  
  Auf Board 3 (»Peer tippt: Save ohne Seiten-Edits« an »Als sicher gemeldet (safe)«): Während ein Peer tippt, kreuzen die meisten eigenen Edits einen wartenden Text. Ein Save in einem Strom ohne Pause behält das Dokument des Hosts (host-updated); auf einer verdeckten Seite so lange, wie ein Text auf das Fenster der verdeckten Seite wartet, plus einen Import.  
  Auf Board 6 (»Peer tippt: Save ohne Seiten-Edits« an »Wartet eine Änderung von außen?«): Auf IntelliJ überspringt der Host eine Seite, solange eine Änderung von außen wartet: Der Save behält das Document des Hosts, die Edits der Seite sind nicht dabei.  
  Belege: [adr/webview-protocol-and-sync.md:143-145](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/webview-protocol-and-sync.md?plain=1#L143-L145), [EditorSessionRouter.kt:697-698](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/apps/intellij-plugin/src/main/kotlin/io/miragon/intellij/bpmn/bridge/EditorSessionRouter.kt#L697-L698)
- **Edit flackert, Folge-Edit verliert** · ADR-Kosten · Board 2  
  Die Seite importiert zweimal: erst den fremden Text, der den Edit von der Fläche wischt, dann den gemergten. Ein Edit am selben Element in diesem Fenster verliert gegen den früheren eigenen Edit, und der Hinweis liest sich wie ein Konflikt mit der Datei.  
  Belege: [adr/crossing-edits.md:152-156](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/crossing-edits.md?plain=1#L152-L156)
- **IntelliJ, DMN, Form mergen nicht** · ADR-Kosten · Board 2  
  Auf IntelliJ und in den DMN-, Form- und Template-Editoren gibt es keine Merge-Regeln: Ein Export, den eine Änderung gekreuzt hat, wird als stale verworfen, der Import ersetzt den Edit auf der Fläche, der Nutzer bekommt den Hinweis.  
  Belege: [adr/webview-protocol-and-sync.md:141-142](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/webview-protocol-and-sync.md?plain=1#L141-L142), [adr/crossing-edits.md:137-139](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/crossing-edits.md?plain=1#L137-L139)
- **Später Merge: Dokument ungesichert** · ADR-Kosten · Board 3  
  Ein Merge, der länger als 1,3 s braucht, landet nach dem Save im Dokument: Die Datei ist ohne ihn gespeichert, das Dokument danach wieder ungesichert.  
  Belege: [adr/webview-protocol-and-sync.md:165-167](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/webview-protocol-and-sync.md?plain=1#L165-L167)
- **Gewählte Sprache geht verloren** · ADR-Kosten · Board 4  
  Eine Skriptsprache, die der Nutzer wählt, während ein Park die Seite leert, wird nicht geschrieben, nur geloggt; das nächste Öffnen fragt erneut.  
  Belege: [adr/bpmn-editor-undo.md:208-210](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/bpmn-editor-undo.md?plain=1#L208-L210), [adr/bpmn-editor-undo.md:203-204](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/bpmn-editor-undo.md?plain=1#L203-L204)
- **Q3: Wer flusht vor welchem Save?** · Frage aus #1831 · Board 3  
  Heute flushen drei Schichten: der Save-Hook im VS-Code-Host, SaveBeforeDeploy im Core und der Kotlin-Host vor Save All. Ohne Flush speichern saveDocument auf IntelliJ und die Initialisierung einer leeren Datei im Core. #1831 fragt, welche Schicht das für beide Hosts besitzen soll.  
  Belege: [#1831 refactor(modeler-core): model per-session document sync as a DocumentSyncState aggregate with a flush lease](https://github.com/Miragon/bpmn-modeler/issues/1831), [EditorDocumentSync.ts:155-163](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/libs/modeler-core/src/editorSession/service/EditorDocumentSync.ts#L155-L163)
- **Neuladen bleibt still aus** · Eigener Befund · Board 4  
  Antwortet die Seite nicht in 500 ms oder wird ihr Export verworfen, tut Reload Modeler nichts und sagt nichts. Gerade eine hängende Seite, für die der Befehl gedacht ist, lässt sich so nicht neu laden.  
  Belege: [CommandController.ts:155](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/apps/vscode-plugin/src/modeler/bpmn/adapter/in/CommandController.ts#L155)
- **Still verweigert, keine Meldung** · Eigener Befund · Board 8  
  Antwortet eine Seite nicht in 500 ms (etwa mitten in einem langen Import), schließt die App nicht und der Tab zieht nicht um, ohne jede Meldung. Der Nutzer muss es erneut versuchen.  
  Belege: [modeler-custom-editor-contribution.ts:160-163](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/libs/standalone-extension/src/adapter/in/modeler-custom-editor-contribution.ts#L160-L163), [modeler-secondary-window-handler.ts:82-85](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/libs/standalone-extension/src/adapter/in/modeler-secondary-window-handler.ts#L82-L85)

### Gewicht 1 · Kosten an Zeit, Daten, Undo-Historie oder Bedienung, kein Edit geht verloren

- **Jeder Flush trägt den Basistext mit** · ADR-Kosten · Board 1  
  Jeder Save-Flush vor dem ersten Sync nach einem Import trägt den ganzen importierten Text mit, auf IntelliJ durch JCEF und die Bridge umsonst; außerdem wartet ein Save-Flush auf einen Sync-Export, der gerade läuft.  
  Belege: [adr/crossing-edits.md:242-248](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/crossing-edits.md?plain=1#L242-L248), [adr/crossing-edits.md:246-247](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/crossing-edits.md?plain=1#L246-L247)
- **Je wartendem Tab ein moddle-Lauf** · ADR-Kosten · Board 2  
  Ein Save läuft durch einen bpmn-moddle-Durchlauf je wartendem Skript-Tab, bevor die Seite gefragt wird.  
  Belege: [adr/bpmn-editor-undo.md:237-239](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/bpmn-editor-undo.md?plain=1#L237-L239)
- **Merge: 29 bis 103 ms, Rest wartet** · ADR-Kosten · Board 2  
  Ein Merge braucht 29 ms bei 500 und 103 ms bei 2000 Knoten, mit Warnungen 35 bis 50 % mehr; spätere Syncs und jeder Flush warten so lange in der Schlange.  
  Belege: [adr/crossing-edits.md:156-160](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/crossing-edits.md?plain=1#L156-L160)
- **Ein Edit, zwei Hinweise möglich** · ADR-Kosten · Board 2  
  Ein Edit kann zweimal verworfen werden, als Sync und als Save-Flush. Ein Edit, dessen Schreiben der Host ablehnt, wird mit jedem späteren Sync derselben Revision erneut gemergt, und jede Ablehnung bringt ihren eigenen Hinweis.  
  Belege: [adr/lost-edit-notices.md:46-47](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/lost-edit-notices.md?plain=1#L46-L47), [adr/crossing-edits.md:247-248](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/crossing-edits.md?plain=1#L247-L248)
- **Undo endet, Import beim Zeigen** · ADR-Kosten · Board 4  
  Die Undo-Historie endet am Park (die gebootete Seite meldet, sie sei geschlossen oder neu geladen worden), und eine geparkte Seite zahlt beim Zeigen einen Import.  
  Belege: [adr/bpmn-editor-undo.md:208-210](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/bpmn-editor-undo.md?plain=1#L208-L210)
- **Wartet 500 ms und auf Merges** · ADR-Kosten · Board 5  
  Der zweite Editor wartet bis zu 500 ms auf die Antwort der ersten Seite und danach auf deren Merges in der Warteschlange, bevor seine Seite lädt.  
  Belege: [adr/webview-protocol-and-sync.md:222-225](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/webview-protocol-and-sync.md?plain=1#L222-L225)
- **Undo endet, Split behält einen Tab** · ADR-Kosten · Board 5  
  Die Undo-Historie des ersten Editors endet, und ein Split in VS Code behält nur einen Tab statt zwei Ansichten.  
  Belege: [adr/webview-protocol-and-sync.md:222-223](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/webview-protocol-and-sync.md?plain=1#L222-L223)
- **Hinweis auch bei Wiederöffnen** · ADR-Kosten · Board 5  
  Überlappen ein Schließen und ein Wiederöffnen desselben Dokuments, sieht der Nutzer den Hinweis ebenfalls, obwohl er keinen zweiten Editor wollte.  
  Belege: [adr/webview-protocol-and-sync.md:224-225](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/webview-protocol-and-sync.md?plain=1#L224-L225)
- **Hinweis, obwohl nichts fehlt** · ADR-Kosten · Board 6  
  Erreicht das document/didChange einer Änderung den Core vor dem Schreiben, lehnt er den Sync ab, ohne den Host zu fragen, und zeigt den Hinweis, obwohl das Document den Edit hält.  
  Belege: [adr/intellij-bridge.md:193-195](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/intellij-bridge.md?plain=1#L193-L195)
- **Zurück nur per Befehl** · ADR-Kosten · Board 8  
  Weil ein natives Drag-and-drop keinen Punkt zum Flushen lässt, sind Modeler-Tabs davon ausgenommen: Ein herausgelöster Modeler kommt nur per Befehl oder durch Schließen seines Fensters zurück.  
  Belege: [adr/standalone-app.md:169-172](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/standalone-app.md?plain=1#L169-L172)
- **Sperre: viele Freigaben von Hand** · Frage aus #1831 · Board 2  
  Allein PendingEditsFlush gibt die Sperre an sieben Stellen frei, dazu kommen die Aufrufer (Reload, Parken, Engine-Auswahl). #1831 will daraus mit PR5 einen FlushLease machen.  
  Belege: [#1831 refactor(modeler-core): model per-session document sync as a DocumentSyncState aggregate with a flush lease](https://github.com/Miragon/bpmn-modeler/issues/1831), [PendingEditsFlush.ts:86](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/libs/modeler-core/src/editorSession/service/PendingEditsFlush.ts#L86), [PendingEditsFlush.ts:102](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/libs/modeler-core/src/editorSession/service/PendingEditsFlush.ts#L102), [PendingEditsFlush.ts:132](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/libs/modeler-core/src/editorSession/service/PendingEditsFlush.ts#L132)
- **VS Code flusht beim Deploy doppelt** · Eigener Befund · Board 3  
  Auf VS Code fragt ein Deploy die Seite zweimal: einmal in SaveBeforeDeploy, einmal im Save-Hook, den document.save() auslöst. Der zweite Lauf kostet einen weiteren Durchlauf durch Skript-Tabs, Seite und Warteschlange.  
  Belege: [SaveBeforeDeploy.ts:16-20](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/libs/modeler-core/src/deployment/service/SaveBeforeDeploy.ts#L16-L20), [DocumentSaveFlushController.ts:41-48](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/apps/vscode-plugin/src/modeler/editor-session/adapter/in/DocumentSaveFlushController.ts#L41-L48)

## Kosten und Restrisiken der ADRs

Jede Stelle, an der eine ADR zu diesem Ablauf Kosten oder ein Restrisiko nennt, und der Hot Spot, der sie auf den Boards trägt. Kosten, die den Ablauf nicht berühren, fehlen hier, etwa was ein Edit ins XML schreibt (crossing-edits.md, What an edit writes) oder Bundle und CSP.

| ADR-Stelle | Was sie sagt | Auf den Boards |
| --- | --- | --- |
| [adr/webview-protocol-and-sync.md:109-111](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/webview-protocol-and-sync.md?plain=1#L109-L111) | Eine Folge von Tastendrücken exportiert einmal je Tastendruck (#1677) | nicht gezeichnet: normaler Sync außerhalb eines Flushs |
| [adr/webview-protocol-and-sync.md:137-142](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/webview-protocol-and-sync.md?plain=1#L137-L142) | Ein Edit, der einen wartenden Import kreuzt, wird gemergt (BPMN auf VS Code und Standalone) oder als stale verworfen (IntelliJ, DMN, Form), mit Hinweis | »IntelliJ, DMN, Form mergen nicht« (Board 2) |
| [adr/webview-protocol-and-sync.md:143-145](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/webview-protocol-and-sync.md?plain=1#L143-L145) | Ein Save in einem Strom fremder Änderungen behält das Dokument des Hosts; auf einer verdeckten Seite bis zum Fenster plus einen Import | »Peer tippt: Save ohne Seiten-Edits« (Board 1, 3, 6) |
| [adr/webview-protocol-and-sync.md:165-167](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/webview-protocol-and-sync.md?plain=1#L165-L167) | Ein Merge, der länger als 1,3 s braucht, landet nach dem Save und lässt das Dokument ungesichert | »Später Merge: Dokument ungesichert« (Board 3) |
| [adr/webview-protocol-and-sync.md:204-205](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/webview-protocol-and-sync.md?plain=1#L204-L205) | IntelliJ: Ein Sync, der vor der Frage abging und den EDT noch nicht erreicht hat, landet nach dem Save | »Sync unterwegs: Save ohne den Edit« (Board 6) |
| [adr/webview-protocol-and-sync.md:204-205](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/webview-protocol-and-sync.md?plain=1#L204-L205) | IntelliJ: Das Speichern eines einzelnen Documents (saveDocument) flusht nicht | »saveDocument flusht nicht« (Board 6) |
| [adr/webview-protocol-and-sync.md:209-211](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/webview-protocol-and-sync.md?plain=1#L209-L211) | Standalone: Ein Export, der eine Host-Änderung kreuzt, wird ohne Revisionsprüfung geschrieben | »#2118 Export ohne Prüfung der Revision« (Board 8) |
| [adr/webview-protocol-and-sync.md:211-213](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/webview-protocol-and-sync.md?plain=1#L211-L213) | Standalone: Bei host-updated wartet das Frontend nicht auf einen Sync, den der Core noch mergt | »#2118 wartet nicht auf den Merge« (Board 8) |
| [adr/webview-protocol-and-sync.md:222-223](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/webview-protocol-and-sync.md?plain=1#L222-L223) | Zweiter Editor: Die Undo-Historie des ersten endet, ein Split behält einen Tab | »Undo endet, Split behält einen Tab« (Board 5) |
| [adr/webview-protocol-and-sync.md:223-224](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/webview-protocol-and-sync.md?plain=1#L223-L224) | Zweiter Editor: wartet bis 500 ms auf die erste Seite (250 ms auf IntelliJs EDT) und außerhalb von IntelliJ auf deren Merges | »Wartet 500 ms und auf Merges« (Board 5) |
| [adr/webview-protocol-and-sync.md:224-225](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/webview-protocol-and-sync.md?plain=1#L224-L225) | Zweiter Editor: Ein überlappendes Schließen und Wiederöffnen zeigt den Hinweis auch | »Hinweis auch bei Wiederöffnen« (Board 5) |
| [adr/crossing-edits.md:134-136](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/crossing-edits.md?plain=1#L134-L136) | Merge-Regeln: Bestimmte Edits am selben Element werden weiter abgelehnt | nicht gezeichnet: liegt im schwarzen Kasten der Merge-Regeln (Ausgang verworfen) |
| [adr/crossing-edits.md:152-156](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/crossing-edits.md?plain=1#L152-L156) | Merge: Der Edit flackert für einen Importzyklus weg; ein Edit am selben Element in dem Fenster verliert, der Hinweis liest sich wie ein Konflikt mit der Datei | »Edit flackert, Folge-Edit verliert« (Board 2) |
| [adr/crossing-edits.md:156-160](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/crossing-edits.md?plain=1#L156-L160) | Merge: 29 ms bei 500 Knoten, 103 ms bei 2000, spätere Syncs warten so lange | »Merge: 29 bis 103 ms, Rest wartet« (Board 2) |
| [adr/crossing-edits.md:162-166](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/crossing-edits.md?plain=1#L162-L166) | Merge-Regeln: Laufzeit je Regel; etwa ein Fünftel der Kreuzungen auf einem 4-Knoten-Modell trifft dasselbe Element und bleibt verloren | nicht gezeichnet: liegt im schwarzen Kasten der Merge-Regeln (Ausgang verworfen) |
| [adr/crossing-edits.md:242-245](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/crossing-edits.md?plain=1#L242-L245) | Der erste Sync nach jedem Import und jeder Save-Flush davor tragen den ganzen importierten Text, auf IntelliJ umsonst | »Jeder Flush trägt den Basistext mit« (Board 1) |
| [adr/crossing-edits.md:245-246](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/crossing-edits.md?plain=1#L245-L246) | Der Core hält je Sitzung zwei Texte mehr (letzter Edit und sein Import) | nicht gezeichnet: Speicherkosten des Merges, kein Schritt dieses Ablaufs |
| [adr/crossing-edits.md:246-247](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/crossing-edits.md?plain=1#L246-L247) | Ein Save-Flush wartet auf einen Sync-Export, der gerade läuft | »Jeder Flush trägt den Basistext mit« (Board 1) |
| [adr/crossing-edits.md:247-248](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/crossing-edits.md?plain=1#L247-L248) | Ein Edit, dessen Schreiben der Host ablehnt, wird mit jedem späteren Sync erneut gemergt und bringt je Ablehnung einen Hinweis | »Ein Edit, zwei Hinweise möglich« (Board 2) |
| [adr/intellij-bridge.md:113-114](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/intellij-bridge.md?plain=1#L113-L114) | IntelliJ: Ein Edit nach dem Entsperren kann überschrieben werden, und jedes Replay leert den Undo-Stack | »Edit nach Entsperren überschreibbar« (Board 7) |
| [adr/intellij-bridge.md:119-123](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/intellij-bridge.md?plain=1#L119-L123) | IntelliJ: Ein Save, während ein Sync noch JCEF und die Bridge kreuzt, schreibt ohne den Edit | »Sync unterwegs: Save ohne den Edit« (Board 6) |
| [adr/intellij-bridge.md:123-124](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/intellij-bridge.md?plain=1#L123-L124) | IntelliJ: Edits, die das Document vor einem Absturz nie erreichten, können verloren gehen | »Q7: Edit vor Absturz kann fehlen« (Board 7) |
| [adr/intellij-bridge.md:183-185](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/intellij-bridge.md?plain=1#L183-L185) | IntelliJ: Ein Sync der Seite von vor einem Core-Write trägt dieselbe Revision und überschreibt ihn | »Core-Write wird überschrieben« (Board 6) |
| [adr/intellij-bridge.md:193-195](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/intellij-bridge.md?plain=1#L193-L195) | IntelliJ: Der Core lehnt einen Sync ab, ohne den Host zu fragen, und zeigt den Hinweis, obwohl das Document den Edit hält | »Hinweis, obwohl nichts fehlt« (Board 6) |
| [adr/intellij-bridge.md:210-211](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/intellij-bridge.md?plain=1#L210-L211) | IntelliJ: je überholtem Sync ein Volltext-Frame und ein EDT-Hop | nicht gezeichnet: normaler Sync außerhalb eines Flushs |
| [adr/intellij-bridge.md:211-213](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/intellij-bridge.md?plain=1#L211-L213) | IntelliJ: Ein Strom von außen schneller als 150 ms schickt kein document/didChange, jeder Edit wird so lange abgelehnt | nicht gezeichnet: normaler Sync außerhalb eines Flushs |
| [adr/intellij-bridge.md:213-216](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/intellij-bridge.md?plain=1#L213-L216) | IntelliJ: Der Core merkt sich einen abgelehnten Sync als letzten; PendingEditsFlush meldet dann unavailable | »#3039 zählt abgelehnten Sync mit« (Board 2, 3) |
| [adr/intellij-bridge.md:216-219](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/intellij-bridge.md?plain=1#L216-L219) | IntelliJ: Syncs sind Best-Effort-Frames; bei toter Bridge oder voller Queue fallen sie ohne Hinweis weg | nicht gezeichnet: normaler Sync; die Rettung auf Board 7 (exportWhenEdited) ist die Antwort darauf |
| [adr/intellij-bridge.md:233-234](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/intellij-bridge.md?plain=1#L233-L234) | IntelliJ: Change Engine Version schreibt einen gescheiterten Edit einer Änderung während der Auswahl zu | nicht gezeichnet: Schreiben des Cores außerhalb eines Flushs |
| [adr/bpmn-editor-undo.md:174-175](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/bpmn-editor-undo.md?plain=1#L174-L175) | Eine verdeckte Seite hinkt dem Dokument um ihr Fenster plus einen Import hinterher | »Peer tippt: Save ohne Seiten-Edits« (Board 1, 3, 6) |
| [adr/bpmn-editor-undo.md:208-209](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/bpmn-editor-undo.md?plain=1#L208-L209) | Parken: Die Undo-Historie endet, die geparkte Seite zahlt beim Zeigen einen Import | »Undo endet, Import beim Zeigen« (Board 4) |
| [adr/bpmn-editor-undo.md:209-210](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/bpmn-editor-undo.md?plain=1#L209-L210) | Parken: Eine Skriptsprache, die während des Leerens gewählt wird, geht verloren | »Gewählte Sprache geht verloren« (Board 4) |
| [adr/bpmn-editor-undo.md:237-238](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/bpmn-editor-undo.md?plain=1#L237-L238) | Skript-Tabs: Ein Edit in seiner 300-ms-Pause geht beim Schließen des Diagramms verloren, ebenso ein behaltener ungeschriebener | »Skript-Edit in der Pause weg« (Board 5) |
| [adr/bpmn-editor-undo.md:238](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/bpmn-editor-undo.md?plain=1#L238) | Skript-Tabs: Ein Hinweis kann einen Edit nennen, den ein späterer Versuch doch schreibt | nicht gezeichnet: Hinweis der Skript-Tabs, kein Schritt des Flushs |
| [adr/bpmn-editor-undo.md:238-239](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/bpmn-editor-undo.md?plain=1#L238-L239) | Skript-Tabs: Ein Save läuft durch einen moddle-Durchlauf je wartendem Tab | »Je wartendem Tab ein moddle-Lauf« (Board 2) |
| [adr/bpmn-editor-undo.md:239-240](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/bpmn-editor-undo.md?plain=1#L239-L240) | Skript-Tabs: Ein Edit, den eine Seite nahm und vor dem Sync verlor, lässt den nächsten wie eine Änderung von außen aussehen | nicht gezeichnet: Schreibweg der Skript-Tabs außerhalb eines Flushs |
| [adr/bpmn-editor-undo.md:240-242](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/bpmn-editor-undo.md?plain=1#L240-L242) | Eine Seite, die für einen Engine-Wechsel neu startet, gilt nicht als neu ladend; ein Edit in dem Fenster geht verloren | nicht gezeichnet: Engine-Wechsel, außerhalb des genannten Umfangs |
| [adr/bpmn-editor-undo.md:242-244](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/bpmn-editor-undo.md?plain=1#L242-L244) | Eine verdeckt gehaltene Seite hinter dem Core: Jeder Edit kostet einen moddle-Durchlauf und ein Render | nicht gezeichnet: Edits des Cores an einer verdeckten Seite, kein Flush |
| [adr/bpmn-editor-undo.md:269-271](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/bpmn-editor-undo.md?plain=1#L269-L271) | Eine Seite, die nach einem Park startet, meldet nichts über ihre Skripte; ein Revert von außen bleibt aus dem Tab, der nächste Tastendruck überschreibt ihn | nicht gezeichnet: betrifft das Starten nach dem Park (Meldungen der Skript-Tabs), nicht das Holen der Edits davor |
| [adr/lost-edit-notices.md:82-86](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/lost-edit-notices.md?plain=1#L82-L86) | Hinweise: IntelliJ reicht einen Sync von vor einer Änderung von außen weiter, statt ihn in Kotlin zu verwerfen; ein Sync ohne Revision oder bei toter Bridge fällt still weg | nicht gezeichnet: normaler Sync außerhalb eines Flushs |
| [adr/standalone-app.md:169-172](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/standalone-app.md?plain=1#L169-L172) | Standalone: Ein herausgelöster Modeler kommt nur per Befehl oder durch Schließen seines Fensters zurück | »Zurück nur per Befehl« (Board 8) |
| [adr/architecture-and-hosts.md:224-225](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/architecture-and-hosts.md?plain=1#L224-L225) | Ein Skript-Edit, der beim Schließen des Editors noch auf das Streamen wartet, fällt auf beiden Hosts weg | »Skript-Edit in der Pause weg« (Board 5) |

Dazu die drei Issues: [#3313 [Bug]: A deploy misses properties panel input while an outside change waits in the page](https://github.com/Miragon/bpmn-modeler/issues/3313) (Boards 1 und 3), [#3039 [Bug] The core records a page sync the host refused as the page's latest content](https://github.com/Miragon/bpmn-modeler/issues/3039) (Boards 2 und 3), [#2118 [Bug] Check the revision before writing a flushed export that races a host update](https://github.com/Miragon/bpmn-modeler/issues/2118) (Board 8).

## Nicht belegt

Diese Zettel stützen sich auf Verhalten der Plattform, das im Repo nur vorausgesetzt wird, nicht auf eine Zeile:

- Board 3, Command »Datei schreiben«: Verhalten von VS Code, im Repo nur vorausgesetzt
- Board 3, Event »Datei gespeichert«: Verhalten von VS Code, im Repo nur vorausgesetzt
- Board 5, Command »Tab schließen«: Verhalten von VS Code beim Schließen, im Repo nur als Dispose-Ereignis sichtbar
- Board 6, Command »Dateien schreiben«: Verhalten der IntelliJ-Plattform, im Repo nur vorausgesetzt
- Board 6, Event »Dateien gespeichert«: Verhalten der IntelliJ-Plattform, im Repo nur vorausgesetzt
- Board 7, Event »Tab geschlossen, Seite abgebaut«: Verhalten der IntelliJ-Plattform, im Repo nur vorausgesetzt
- Alle Akteure (»Nutzer«, »Nutzer oder Autosave«): Wer einen Ablauf auslöst, steht nicht im Code.

Eigene Deutungen, die über die zitierte Stelle hinausgehen:

- Board 6, »Core-Write wird überschrieben«: Die ADR nennt die Kosten für einen Sync der Seite. Dass auch der Export eines Flushs den Core-Write überschreibt, folgt aus derselben Revisionsprüfung, ist aber nirgends getestet oder beschrieben.
- Boards 5, 7 und 8 »Weiter trotz unavailable«, Board 5 »Schließen holt keine Edits«, Board 4 »Neuladen bleibt still aus«, Board 8 »Still verweigert, keine Meldung«, Board 3 »VS Code flusht beim Deploy doppelt«: Der Code ist belegt, die Einstufung als Hot Spot ist ein eigener Befund.
- Board 5, »Tab schließen«: dass VS Code vor dem Schließen eines ungesicherten Tabs speichert und dabei der Save-Hook von Board 3 läuft, ist Verhalten von VS Code.

## Nicht gezeichnet

- Der sechste Aufrufer des Core-Flushs, die Engine-Auswahl für Formulare (destruktiv, mit Freigabe) ([FormEngineSelectionService.ts:60-64](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/libs/modeler-core/src/modeler/form/service/FormEngineSelectionService.ts#L60-L64))
- Die Initialisierung einer leeren Datei speichert ohne Flush; die Seite hat dann noch keinen Inhalt ([EditorDocumentSync.ts:155-163](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/libs/modeler-core/src/editorSession/service/EditorDocumentSync.ts#L155-L163))
- IntelliJ: Ein zweiter Editor desselben Documents löst dieselbe Kette wie Board 7 aus; die erste Seite bleibt gesperrt, ihr Tab zeigt einen Hinweis (nur als Notiz auf Board 7) ([EditorSessionRouter.kt:204-209](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/apps/intellij-plugin/src/main/kotlin/io/miragon/intellij/bpmn/bridge/EditorSessionRouter.kt#L204-L209))
- IntelliJ: Ein Reload, den der Core selbst anstößt, läuft über dieselbe Kette und lädt danach die Seite neu ([EditorSessionRouter.kt:525-532](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/apps/intellij-plugin/src/main/kotlin/io/miragon/intellij/bpmn/bridge/EditorSessionRouter.kt#L525-L532))
- Der normale Sync, das Rendern und die Importdrossel außerhalb eines Flushs; Board 1 zeigt davon nur, was in der Seite warten kann
- Die Merge-Regeln selbst (schwarzer Kasten auf Board 2) ([adr/crossing-edits.md:137-139](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/crossing-edits.md?plain=1#L137-L139))
- Ein Flush verwirft eine Panel-Eingabe, die nach einem Re-Import zurück ins Feld soll, aber noch nicht gezeichnet ist (mit Hinweis); in der ADR nicht als Kosten markiert ([adr/editing-across-reimport.md:106-109](https://github.com/Miragon/bpmn-modeler/blob/d58a64f621d1/docs/adr/editing-across-reimport.md?plain=1#L106-L109))
- Der Deploy nach dem Speichern und der Orca-Host

## Bezug zu #1831

[#1831 refactor(modeler-core): model per-session document sync as a DocumentSyncState aggregate with a flush lease](https://github.com/Miragon/bpmn-modeler/issues/1831) verlangt vor PR2 eine Event-Storming-Runde mit den Bändern Webview, Core, VS Code und IntelliJ. Was die Boards zu seinen Fragen heute zeigen:

- **Q3, flusht jeder Save, in welcher Schicht, auf beiden Hosts?** Drei Schichten flushen: der Save-Hook im VS-Code-Host (Board 3), `SaveBeforeDeploy` im Core auf beiden Hosts (Board 3) und der Kotlin-Host vor Save All (Board 6). Ohne Flush speichern `saveDocument` auf IntelliJ und die Initialisierung einer leeren Datei. Ein Deploy fragt die Seite auf VS Code zweimal.
- **Q6, gewinnt `host-updated` bei einem destruktiven Flush?** Ja (Board 1, Abschnitt B). Reload, zweiter Editor und das Schließen auf IntelliJ machen danach weiter, und die offene Eingabe geht mit der Seite (Boards 4, 5, 7). Nur das Parken schützt sich, weil es eine Antwort verlangt, die jeden Edit abgegeben hat.
- **Q7, verliert ein Neustart der Bridge einen ungesyncten Edit?** Die Rettung auf Board 7 fragt jede Seite, die noch lebt, mit `exportWhenEdited`; was eine Seite vor einem Absturz nie abgab, bleibt als Restrisiko.
- **PR5, FlushLease:** Die Sperre wird heute an vielen Stellen von Hand gelöst: in `PendingEditsFlush` selbst, im Reload-Befehl, im Parken, im Kotlin-Host beim Schließen und nach dem Render. Der zweite Editor auf VS Code löst sie nie, die Seite verschwindet mit dem Tab.
- **PR6, Flush vor Saves, die der Core auslöst:** `SaveBeforeDeploy` tut das schon, die Initialisierung einer leeren Datei nicht.
- **#1975, Panel-Eingabe im 600-ms-Debounce:** Ein Flush nimmt sie heute mit (»Offene Edits: Sync oder Eingabe?« auf Board 1), außer wenn in der Seite ein Host-Text wartet (#3313) und wenn auf VS Code der Tab schließt (Board 5).
- **Zwei Fragesteller auf einem Kanal:** Der Core zählt seine Tokens von 1 aufwärts, Kotlin und Theia von -1 abwärts; jede Antwort der Seite erreicht alle. Ein Aggregat im Core sieht also Antworten, nach denen es nicht gefragt hat (Boards 6 bis 8).
- **Fünf Fristen:** 500 ms im Core, 3 s beim Parken, 1,3 s im Save-Hook von VS Code, 250 ms für alle Seiten zusammen auf IntelliJs EDT, in Theia 500 ms je Frage und davor bis zu 700 ms für einen Sync, der noch unterwegs ist.
- **Veraltet im Issue-Text:** »IntelliJ saves without a flush« (Board 6 zeigt den Flush vor Save All) und »Reload (VS Code only)« (Board 7 zeigt Reload Modeler auf IntelliJ).

## Belege je Zettel

Die Liste Zettel → Beleg steht je Board in [evidence.md](evidence.md), dort auch jede Kette rückwärts gelesen.

## Prüfung

Jedes Board wurde mit den Review-Schritten der Event-Storming-Methode geprüft, vorwärts und rückwärts:

- **Notation:** Events in der Vergangenheit, Commands im Imperativ, jede Policy als »Wenn …«-Satz.
- **Struktur:** Jeder Command hat genau einen Auslöser (Akteur oder Policy), jedes Event genau eine Quelle (Command oder externes System), zwischen Event und Command steht immer eine Policy, jedes Read Model steht über seinem Entscheider.
- **Zeitachse:** Kein Pfeil der Hauptkette zeigt nach links; ein wiederkehrender Zettel steht je Zeitpunkt neu.
- **Hot Spots:** Jede Kosten- und Restrisiko-Stelle der ADRs ist oben einem Zettel zugeordnet oder mit Grund ausgelassen.
- **Rückwärts:** Jede Kette wurde vom letzten Event zurück bis zu einem Akteur, einem externen System oder einem benannten Einstieg gelesen (ausklappbar je Board in evidence.md).
- **Technisch:** Der Parser meldet keine Diagnose, der Text ist nach einem Durchlauf durch den Serializer stabil, kein Board hat mehr als 40 Zettel, keine Zettel überlappen, kein Label ist im gerenderten Bild abgeschnitten, und jeder Beleg wurde gegen die zitierten Zeilen des Commits geprüft.

Nicht geprüft: Die Boards hat noch niemand aus dem Team gegengelesen, und das Verhalten der Plattformen (VS Code, IntelliJ, Theia) ist angenommen, nicht gemessen.
