# Self-hosting Extracomputer

One Docker container serves the rebuild, player pages and WebSockets. Use a dedicated hostname at the root of your HTTPS reverse proxy. The default upstream is `http://127.0.0.1:4080` for a proxy running directly on the same machine.

## Start the server

From the project root, create a private `.env` on first use. Keep the operator key for opening rooms.

```sh
(umask 077 && set -C && printf 'OPERATOR_KEY=%s\n' "$(openssl rand -hex 24)" > .env)
docker compose up -d --build
docker compose logs --tail=30
```

The first command refuses to overwrite an existing file. See [.env.example](../.env.example) for all settings. Re-run `docker compose up -d --build` after changes. Use `docker compose down` to stop the service and retain the archived games and push keys.

- For a proxy on another machine, set `BIND_ADDRESS` to the Docker host's private interface address and use that address as the upstream. Restrict access to that port to your proxy. A proxy container on the same Docker network can use `http://extracomputer:3000`.
- To enable turn alerts, set `PUSH_CONTACT=mailto:you@example.org` with your own contact address. The server creates VAPID keys in the named volume mounted at `/data`. Preserve the volume when upgrading. Web Push requires outbound HTTPS to browser push services.
- The operator key controls who can open or replace the single room. Treat the QR code and link as private invitations. Anyone with the link can see the player view and take an available seat. The static site is public unless you limit access at your proxy.

## Game Archive

The self-hosted rebuild stores completed games in SQLite at `/data/games.sqlite` in the existing `push-keys` volume. Rebuild the container with `docker compose up -d --build` to enable the archive. Keep the same public hostname and volume so old links keep working. Removing the volume with `docker compose down -v` deletes the archive and push keys.

1. Opening a player room also signs that tab into the archive. Without a room, use **Game → Game Archive** and sign in with the operator key. Sessions last up to 24 hours or until the server restarts.
2. Confirm the winner. The operator page saves locally first and uploads the result automatically when signed in. If offline, reopen the same browser profile at the same address to finish syncing. Check for **Archived** before clearing browser data. Use **Sync now** to retry. For older games, open **Game History** and choose **Save to archive** or **Sign in to archive**.
3. **Share recap** copies the unlisted link. **QR code** displays it on the laptop and the Table Display for the current game. Anyone with the link can see the player names, scoring history, votes, timing, secondary decisions and awards. Their navigation is independent. Share links only with people you want to have this information.
4. On another operator laptop, open **Game → Game Archive**. **View recap** opens the reader. Selecting the dated winner loads the result into local Game History for corrections. Corrections preserve the link. If a second operator has changed the result, review the server copy before replacing local changes.

**Download result** saves one completed game as JSON. **Download archive** exports all server records including their link identifiers. These files are for data export. **Restore save** accepts unfinished games only. For disaster recovery, stop the container and back up the whole volume. Restore that volume under the same hostname to restore the links.

The reader needs only `/games/*`, `/ti4/*` and `/rebuild/*` on the same origin. If using a proxy to restrict operator access, keep those paths accessible to recipients. Keep `/api/archive*` available to operators. The server requires an operator session for archive listing, exports and writes. Direct file and static-site builds keep local Game History and result downloads without the server archive.

## Reverse proxy

Forward the entire hostname, preserve the original Host header, and enable WebSocket upgrades on `/room`. For example, a Caddy configuration for a proxy running directly on the Docker host is

```caddyfile
game.example.org {
    reverse_proxy 127.0.0.1:4080
}
```

For Nginx, use the following inside the HTTPS server block.

```nginx
location / {
    proxy_pass http://127.0.0.1:4080;
    proxy_http_version 1.1;
    proxy_set_header Host $http_host;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_read_timeout 90s;
}
```

## At the table

1. Open the public HTTPS address on the laptop so the QR code points to the address phones can reach. If moving an existing game from a different address, use **Download save** there, then **Restore save** on the new host.
2. Start the game and choose **Game → Player devices**. Enter the operator key from `.env` and open the room. Show the QR code on the laptop or share the link. **Done** dismisses the dialog and leaves the room running.
3. Players choose a free seat. The Table Operator can release a seat under **Player devices**. Releasing also removes its push subscription from the room.
4. If configured, players can enable turn alerts on their phones. On iPhone, add the player page to the Home Screen and launch it there before claiming a seat. Paste the invitation link if asked. If you already claimed a seat in Safari, the operator may need to release it first.
5. Leave the operator tab open and the laptop awake. Players can pick a strategy card, mark it played, choose the Speaker for Politics, end a turn, pass or submit an Agenda Ballot when eligible. The laptop can still enter every action, handle corrections and advance phases. Alerts cover Action turns and Agenda votes. Browser delivery can be delayed.

### Strategy card secondaries

When the active player or laptop operator marks the active player’s strategy card played, every other claimed seat can choose **Follow** or **Decline**, including players who have passed. You can change your answer during the turn. The active phone and laptop show who is waiting and each group of replies. Resolve the secondary and pay costs at the table.

Tap **End turn** when the active player is done. If anyone still owes a reply, the active clock freezes. Each unanswered player adds time to their own Action total until they respond. Overlapping decisions count independently. A player waiting on multiple cards accrues time once until they answer them all. **Pause** stops all timing. The last reply automatically advances the turn. **Pass** uses the same timing.

Replies survive reconnects in the same room. A disconnected seat stays on the list until the operator releases it under **Player devices**. If someone ends a turn too early, select **Resume active turn** on the laptop. Time already recorded stays in the totals. Closing the room or restoring a portable save returns control to the active player without the old prompts.

### Expeditions and scoring on phones

With Thunder’s Edge enabled, the active player can select an unclaimed **Expedition** slice by cost during Action. Pay the cost at the table, then tap **Claim expedition slice**. The first claim grants the Breakthrough if needed. Resolve pending Fracture rolls and correct claims on the laptop.

Choose a **Scoring option** and tap **Score VP** to score for your own seat. The laptop supplies the point value. Reveal a secret to the table before confirming it. The phone filters by timing and recorded scores. Players still check the physical requirements, including whether an effect allows them to score.

- During Action, the active player can score a revealed public objective via Imperial or an equivalent effect. Action secrets and eligible awards are available even off turn.
- During Status, score in initiative order. Each player can score one public and one secret objective in this step. The new objective revealed during Status waits until the next round. Checking off **Score objectives** closes phone scoring for Status.
- During Agenda, players can record Agenda secrets and awards independently of voting order.

Use the laptop for exceptions, custom awards and corrections. Mark **Custodians token removed from Mecatol Rex** separately to enable the Agenda Phase.

### Room availability

The laptop remains the source of the saved game. The Table Display still uses the same browser profile as the operator. The container only keeps the current room, seat claims and subscriptions in memory. A network interruption leaves the operator able to play locally. The same operator tab reconnects automatically, and reloading pauses the clocks until **Resume**. After an hour disconnected, a container restart, or closing the room, open a new room and have players rejoin and enable alerts again. Closing a room leaves the laptop save intact.

## Browser smoke test

Use a disposable server and a Chromium debugging profile. This test replaces any room on the target instance. Set `OPERATOR_KEY` in the test environment to match that instance.

```sh
node tests/room-browser.mjs 9222 http://127.0.0.1:4080
# Adds a demo result to the disposable server
node tests/archive-browser.mjs 9222 http://127.0.0.1:4080
```
