# extracomputer
Twilight Imperium 4 assistance webapp

Live version:

https://saturnnitrik.github.io/extracomputer/extracomputer

## Rebuild preview

Open [rebuild.html](rebuild.html) in Chromium. Set up manually or paste a completed TIdraft link and select **Import draft**. The preview keeps drafted colors and suggests faction colors for the remaining seats. Review the seats and map and make any corrections. The Draft Result appears on the Table Display when you select **Start game**.

Use **Open Table Display** to open the TV view in a separate window or tab in the same browser profile, then move it to the TV. Manual setup updates appear there as you enter them.

On a widescreen display, the active and next factions sit between two columns of players. Read initiative down the left column, then down the right. Strategy cards have a colored number that becomes an outline when played. Select **Map** to show an imported map beside the turn cues with initiative across the bottom. Collapse **Map** to return to the two columns.

**Review map** shows each planet and space station’s resources in gold and influence in blue. Select a hex to inspect its planets and wormholes or edit its tile ID. Hover over, focus, or tap a legendary planet to see its ability. The reviewed map is available from **Map** on the Table Display.

Use **Reveal objective** during setup and whenever a public objective is revealed. Choose a card from the catalog or enter its name and stage. The Table Display shows the revealed objectives and each faction’s VP.

Use **Score VP** to record a public objective, a scored and revealed secret, or another award with a named source. Only confirm a secret after the table has seen it. Open **Score history** on the laptop to edit or remove a score. Both views update immediately.

During Strategy, select a card for the faction shown as **Picking**. Picking **Politics** prompts the operator to assign Speaker. Choose a faction or select **Decide later** and use the Speaker selector when ready. Use **Correct strategy picks** to revise assignments. After all picks, review the initiative order and select **Start Action**. The Table Display follows the picks and shows the active and next factions.

During Action, record each strategy card played and select **End turn** or **Pass**. **Correct Action Phase** lets you change initiative, the active faction, or who has passed. You can also correct a played card for any faction without changing whose turn it is. **Undo** reverses the latest Action change, including a final pass that opened Status.

After the last pass, check off the physical **Status** steps on the laptop. Use **Score VP** for scoring. **Record next public objective** completes the reveal step when you enter the card. If there is no card, select **No objective to reveal**. The TV highlights the first unfinished step.

Check **Custodians token removed from Mecatol Rex** during Action or Status when that happens on the board. This enables Agenda for the rest of the game. Record any VP separately. After completing the checklist, start Agenda if enabled or go straight to the next round. During Agenda, enter the card drawn and check its voting options. Choose **Custom outcomes** for a list such as eligible planets, one per line.

Voting starts clockwise after the Speaker and ends with the Speaker. Record each faction’s chosen outcome and total votes cast, or select **Abstain**. Select an earlier ballot under **Edit a ballot** to correct it before confirming. Both displays update the tally. Confirm the actual outcome, including the Speaker’s choice in a tie. Enter another agenda or select **Finish Agenda** to start the next Strategy round with the Speaker.

When confirming the outcome, check **Enact as law** or choose a law under **Repeal active law** to match the Table Ruling. Use **Laws & agendas** on either screen to look up the active laws and past votes. Select a law to see its original vote. Repealed laws remain in agenda history. An **Agenda Win** marks a ballot for the confirmed outcome, including a Speaker tie-break.

The **Game Clock** starts with **Start game**. The **Turn Clock** resets for each strategy pick and Action turn, including consecutive turns by the last eligible faction. Use **Pause** on the laptop to stop both clocks during a break. **Resume** continues from the saved times.

The browser saves the game automatically. Closing or reloading the operator tab pauses both clocks. Reopen the same address in the same browser profile, open the Table Display if needed, and select **Resume**. A game saved before clocks were added starts paused at zero.

Use **Download save** on the operator page to back up an unfinished game as a JSON file. Play can continue while you make the copy. On another laptop, open the rebuild and choose **Restore save**. Check the round and phase before replacing an existing game. The restored clocks stay paused until you select **Resume**. The original Extracomputer and the rebuild use different save formats.

For offline play, open the local `rebuild.html` file or load the operator page over localhost or HTTPS before going offline. Plain HTTP on a network address needs the local server to be reachable for reloads. Each address has its own saved game. Importing a new TIdraft link needs a connection.

Run `node tests/rebuild-setup-browser.mjs` with Node 22 or newer and Chromium running with a disposable profile on debugging port 9222. Add `--live-tidraft` to also verify the public completed draft over the network.

