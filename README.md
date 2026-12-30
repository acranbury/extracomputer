# extracomputer
Twilight Imperium 4 assistance webapp

Live version:

https://saturnnitrik.github.io/extracomputer/extracomputer

## Self-hosted player devices and TV

[Run the rebuild with Docker Compose](docs/self-hosting.md) to let players scan a QR code, claim a seat, pick and play strategy cards, follow or decline secondaries, take turns, claim expedition slices, score VP and vote from their phones. Optional Web Push alerts tell players when they’re up next and when it’s their turn during Action and Agenda voting. The operator laptop keeps the save and must stay open for player input.

Each table can open its own room. The room generates an admin key for other devices that need to edit the live game.

For a TV with its own browser, start the game and open a room under **Game → Player devices & TV**. Open the read-only **Table Display** link on the TV, or visit [`/tv` on your server](docs/self-hosting.md#table-display-on-a-tv-browser) and enter the four-digit TV code. Keep the laptop tab open. No player devices are required.

The [self-hosted Game Archive](docs/self-hosting.md#game-archive) keeps completed games in SQLite. Use **Share recap** or **QR code** after victory to give the table a read-only link. Open **Game → Game Archive** to find past games or export the archive.

## Rebuild preview

Open [rebuild.html](rebuild.html) in Chromium. Set up manually or paste a completed TIdraft link and select **Import draft**. The preview keeps drafted colors and suggests faction colors for the remaining seats. Review the seats and map and make any corrections. The Draft Result appears on the Table Display when you select **Start game**.

Use **Open Table Display** to open the TV view in a separate window or tab in the same browser profile, then move it to the TV. Manual setup updates appear there as you enter them.

During Action on a widescreen display, the active and next factions sit between two columns of players. Read initiative down the left column, then down the right. Each faction has a border in its player color. Player names and Breakthrough labels stay on the laptop. Strategy cards appear in solid color until played, then switch to a colored outline. The Table Display leaves the map off screen.

**Review map** shows each planet and space station’s resources in gold and influence in blue. Select a hex to inspect its planets and wormholes or edit its tile ID. Hover over, focus, or tap a legendary planet to see its ability. The reviewed map is available from **Map** on the laptop.

During setup, record the two starting Stage I public objectives. Choose each card from the catalog or enter its name. **Start game** prompts for any missing cards. During play, use **Reveal objective** to add another card and select its stage if needed. Both views show faction symbols beside each public objective to indicate who scored it.

Use **Score VP** to record a public objective, a revealed secret, an agenda, a relic, the Custodians token, or another named award. During Action, choose the faction and source, then select a **Scoring option**. The dropdown skips public and secret objectives that faction has scored and lists Action-phase awards. For a custom secret or award, select **Enter another name…**.

With Prophecy of Kings enabled, **Hero** appears below the faction symbol on the laptop only after three scored public or secret objectives. Each objective counts once, including Stage II. Correcting a score updates the indicator.

For **Support for the Throne**, select **Score VP**, choose the receiving faction, then **Other VP** and **Support for the Throne**. Choose the giving faction under **Support from**. Its symbol appears in the recipient’s score breakdown on both screens. Use **Score history** → **Return support** to remove that card and its VP. For older entries marked “Giving faction unknown”, use **Edit** to assign the giver.

On the Table Display, each faction shows one symbol per scored Stage I, Stage II or secret objective, followed by one symbol per VP from other sources. More than five identical symbols collapse into a symbol and count. The laptop always shows counts. Hover over a symbol to see the names. Only confirm a secret after the table has seen it. Open **Score history** on the laptop to edit or remove a score. Both views update immediately.

During Strategy, select a card for the faction shown as **Picking**. Use **Correct strategy picks** to revise assignments. After all picks, review the initiative order and select **Start Action**. On widescreens, the Table Display arranges all eight cards in an arc. Trade goods (TG) appear only on cards that have them. A picked card shows its faction and any payout, such as **+2 TG**. Starting Action clears those payouts and adds 1 TG to each unpicked card for the next round.

During Action, record each strategy card played and select **End turn** or **Pass**. Select **Mark 3 Politics played** and choose the Speaker to record the play. **Correct Action Phase** lets you change initiative, the active faction, or who has passed. You can also correct a played card for any faction without changing whose turn it is. **Undo** reverses the latest Action change, including a final pass that opened Status.

With Thunder’s Edge, choose **The Firmament** during setup. When the faction converts, select **Convert to The Obsidian** under its seat on the laptop or on that player’s device. The name and symbol change across the table while the player keeps their seat, cards, VP and time. Use **Undo conversion** on the laptop to correct a mistake.

After the last pass, check off the physical **Status** steps on the laptop. Use **Score VP** for scoring. **Record next public objective** completes the reveal step when you enter the card. If there is no card, select **No objective to reveal**. The TV highlights the first unfinished step.

Check **Custodians token removed from Mecatol Rex** during Action or Status when that happens on the board. This enables Agenda for the rest of the game. Record any VP separately. After completing the checklist, start Agenda if enabled or go straight to the next round. During Agenda, enter the card drawn. Known cards supply their voting options automatically. For planet elections, record votes for planets currently controlled by a player. For **Covert Legislation**, use the options announced by the Speaker.

Voting starts clockwise after the Speaker and ends with the Speaker. Record each faction’s chosen outcome and total votes cast, or select **Abstain**. Select an earlier ballot under **Edit a ballot** to correct it before confirming. Both displays update the tally. Confirm the actual outcome, including the Speaker’s choice in a tie. Enter another agenda or select **Finish Agenda** to start the next Strategy round with the Speaker.

When confirming the outcome, **Enact as law** is checked automatically for elections on known laws and for a **For** outcome on a known law. You can change the checkbox or choose a law under **Repeal active law** to match the Table Ruling. Both screens list active laws and their outcomes in the header. The Table Display omits the **For** label in every phase. During Action, it shows faction symbols for elected factions. Open **Laws & agendas** on the laptop to review past votes. Select a law to see its original vote. Repealed laws remain in agenda history. An **Agenda Win** marks a ballot for the confirmed outcome, including a Speaker tie-break.

With Thunder’s Edge enabled, enter an optional **Galactic Event** during setup. Open **Expedition**, select a wedge on the wheel and choose the faction on the laptop. Its symbol appears on the outer rim. Use **Breakthrough from another source** for gains outside the expedition. Older saves use the [rulebook](https://images-cdn.fantasyflightgames.com/filer_public/ca/e7/cae7706f-cdb5-4ee1-a20c-7f76a13d135c/te_rulebook_web.pdf#page=8) order for slices 1–6 (resources, action cards, influence, secret objective, technology specialty planet, trade goods). The first claim grants the faction’s Breakthrough. While The Fracture is out, resolve each pending die roll in the expedition view. Changing a claimant records the corrected slice assignment and preserves Breakthroughs already recorded.

The **Game Clock** starts with **Start game**. The **Turn Clock** shows the time for each Strategy pick. During Action, **Total** shows the active player’s cumulative Action time across all rounds. Each seat also shows its own running total on the laptop and Table Display. Use **Pause** during a break and **Resume** to continue.

Mark the active player’s strategy card played to see its secondary on the laptop. Choose **Follow** or **Decline** for each other player, even without player devices. Select an answer again to clear it. To time everyone, check **Wait for all seats** before selecting **End turn** or **Pass**. The operator’s browser remembers this choice for future cards and games. With the box unchecked, only seats claimed on player devices need to answer.

While waiting, the active player’s total freezes. Each waiting player’s total increases until they answer. The last reply advances the turn. Extra decision time counts toward each player’s Action total and average without adding a turn. Choose **Resume active turn** if the active player still has actions to resolve.

The browser saves the game automatically. Closing or reloading the operator tab pauses both clocks. Reopen the same address in the same browser profile, open the Table Display if needed, and select **Resume**. A game saved before clocks were added starts paused at zero.

Use **Game** → **Download save** on the operator page to back up an unfinished game as a JSON file. Play can continue while you make the copy. On another laptop, open the rebuild and choose **Game** → **Restore save**. Check the round and phase before replacing an existing game. The restored clocks stay paused until you select **Resume**. The original Extracomputer and the rebuild use different save formats.

When a faction reaches the VP target, select **Confirm winner** and record the table’s decision. The Table Display opens the game recap on the winner and final standings. Use the arrows, Left and Right keys, Page Up and Page Down, or the page menu on either screen. The laptop and TV stay on the same page for the current result. Browsing older results on the laptop leaves the TV alone.

The recap charts scores, strategy picks, card plays, Action turns, phase times, secondary decisions, votes and expedition progress. It ends with any [Galactic Awards](docs/game-recap.md) the table earned. Pages depend on the records available. Older games keep their existing statistics.

Select **Download winner image** from the splash or reopen the result from **Game** → **Game History** to download it later. The operator can correct the winner and final VP from the saved result. Game statistics count completed Action turns, the Speaker recorded at the end of each round or game, and non-abstaining ballots. Older saves have timing and Speaker records from the point this tracking began.

For offline play, open the local `rebuild.html` file or load the operator page over localhost or HTTPS before going offline. Plain HTTP on a network address needs the local server to be reachable for reloads. Each address has its own saved game. Importing a new TIdraft link needs a connection.

Run `node tests/rebuild-setup-browser.mjs` with Node 22 or newer and Chromium running with a disposable profile on debugging port 9222. Add `--live-tidraft` to also verify the public completed draft over the network.

