# Game recap

After confirming the winner in the rebuild, use the arrows or page menu on the laptop or Table Display. Left, Right, Page Up and Page Down also work. The last page wraps to the winner. Open **Game → Game History** on the laptop to revisit a result. The laptop also keeps the detailed **Game statistics**, winner image download and result corrections.

## Reading the charts

- The race uses round-end scores, including the final partial round. Ties count as rounds led. A comeback requires catching the leader. A final VP correction changes the finish and standings. The source chart and scoring times still reflect the individual scores recorded at the table.
- Strategy picks count when Action begins, after draft corrections. Draft position counts from the first pick, including both passes through a four-player draft. Card plays use the Action turn number when the play was marked.
- The Game Clock excludes pauses. Turn medians, longest turns and the speed award use completed turns. Action totals and averages also include extra decision time. The table's wait counts overlapping decisions once.
- Follow rates use explicit player-device replies. Missing replies and unclaimed seats are excluded. Reply time runs from the recorded play to the final answer and excludes pauses.
- Voting alignment compares agendas on which both factions cast a ballot. Abstentions are excluded. A decisive ballot backed the confirmed leading outcome and removing it would put another outcome strictly ahead. A resulting tie alone does not qualify.
- Saves from before recap tracking retain their existing scores, votes and other records. New timing and strategy history start when tracking begins. A dash indicates missing or inapplicable data.

## Galactic Awards

Only qualifying awards appear. Ranked awards go to the best qualifying result, including ties. A more specific award replaces its lesser version for the same faction.

| Award | Qualification |
| --- | --- |
| The Imperialist | Pick Imperial at least 3 times. |
| Creature of Habit | Pick the same card at least 4 times. Imperial has its own award. |
| Jack of All Trades | Pick at least 6 different strategy cards. |
| The Collector | Collect at least 5 trade goods from strategy cards. |
| The Opportunist | Follow at least 75% of 12 or more recorded decisions. |
| The Isolationist | Decline at least 75% of 12 or more recorded decisions. |
| Unanimous Consent | Every other seat explicitly followed a single card play. |
| The Diplomat | Win at least 80% of 5 or more ballots. |
| Perfect Record | Win every ballot with at least 6 cast. |
| The Coalition | Agree on at least 80% of 5 or more shared ballots. |
| The Kingmaker | Cast at least 3 decisive ballots. |
| The Silent Majority | Abstain at least 5 times. |
| The Speedrunner | Average at least 30% less time than the table average over at least 10 completed turns. |
| The Grand Strategist | Take at least 10 minutes on one turn. |
| The Last One Standing | Take at least 4 consecutive turns after everyone else passed. |
| The Comeback | Recover from at least 4 VP behind to tie or lead. |
| From the Ashes | Recover from at least 5 VP behind and win. |
| Wire to Wire | Win and lead outright at every round end. |
| The Clutch | Score at least 4 VP in the winning round and win. |
| The Marathon | Play for more than 12 hours. |

Run `node tests/recap.mjs` to check the award rules and saved records.
