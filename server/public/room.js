'use strict';

function createPlayerRoom({getGame, factions, strategy, action, agenda, scoring, expedition, convertFirmament,
    applyAdminEdit}) {
    const open = document.createElement('button');
    open.textContent = 'Player devices & TV';
    document.querySelector('#game-menu .save-controls').append(open);
    const dialog = document.createElement('dialog');
    dialog.className = 'score-dialog';
    dialog.innerHTML = `
        <h2>Player devices &amp; TV</h2>
        <form>
            <button>Open room</button>
        </form>
        <p role="status"></p>
        <section hidden>
            <strong>Table Display · Read only</strong>
            <p>Open this URL on the TV, or visit /tv and enter <strong id="tv-code"></strong>. Keep this tab open.</p>
            <p><a id="tv-link" style="overflow-wrap:anywhere;color:inherit" target="_blank" rel="noopener"></a></p>
            <strong>Player devices</strong><br>
            <img width="240" alt="Scan to join this game">
            <p>Scan the QR code, open the player link, or visit /player.html and enter <strong id="player-code"></strong>.</p>
            <p><a id="player-link" style="overflow-wrap:anywhere;color:inherit" target="_blank" rel="noopener"></a></p>
            <details>
                <summary>Room admin key</summary>
                <label>Share only with Table Operators
                    <input id="room-admin-key" readonly autocomplete="off" spellcheck="false">
                </label>
            </details>
            <div></div>
            <button type="button">Close room</button>
        </section>
        <form method="dialog"><button>Done</button></form>`;
    document.body.append(dialog);
    const find = selector => dialog.querySelector(selector);
    const status = find('[role=status]');
    const roomStorageKey = 'extracomputer.room';
    let resume = localStorage.getItem(roomStorageKey);
    let socket, view, retry, choices = [];
    let taken = [];
    let watching = false;
    let adminCount = 0;
    const operatorInstance = crypto.getRandomValues(new Uint32Array(4)).join('-');
    let version = 0;
    const playIds = new WeakMap();
    open.onclick = () => dialog.showModal();
    find('form').onsubmit = event => {
        event.preventDefault();
        connect({create: true});
    };
    find('#room-admin-key').onfocus = event => event.currentTarget.select();
    find('section button').onclick = () => {
        stop();
        action.resumeTurn();
        action.renderSecondaries();
    };

    function send(message) {
        if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
    }

    function stop(forget = true) {
        watching = false;
        adminCount = 0;
        taken = [];
        view = null;
        clearTimeout(retry);
        if (forget && resume && localStorage.getItem(roomStorageKey) === resume) {
            localStorage.removeItem(roomStorageKey);
        }
        resume = null;
        send({stop: true});
        socket?.close();
        socket = null;
        find('form').hidden = false;
        find('section').hidden = true;
        find('details').open = false;
        find('#room-admin-key').value = '';
        find('img').removeAttribute('src');
        status.textContent = '';
    }

    function connect(auth) {
        find('form').hidden = true;
        status.textContent = 'Connecting…';
        const ws = socket = new WebSocket('/room');
        ws.onopen = () => { if (socket === ws) send(auth); };
        ws.onclose = event => {
            if (socket !== ws) return;
            if (event.code === 4004) {
                stop(false);
                status.textContent = 'This room is open in another operator tab.';
                return;
            }
            if (!resume || event.code === 4001 || event.code === 4003) {
                const hadRoom = Boolean(resume);
                stop();
                status.textContent = event.code === 4003 ? 'The server cannot open another room right now. Try again later.'
                    : hadRoom ? 'This room has closed. Open a new room to reconnect devices.'
                    : 'Could not open a room. Try again.';
                return;
            }
            status.textContent = 'Disconnected. Reconnecting…';
            retry = setTimeout(() => connect({resume}), 2500);
        };
        ws.onmessage = event => {
            if (socket !== ws) return;
            const msg = JSON.parse(event.data);
            if (msg.resume) {
                adminCount = msg.adminCount ?? 0;
                resume = msg.resume;
                localStorage.setItem(roomStorageKey, resume);
                find('section').hidden = false;
                find('#player-link').href = find('#player-link').textContent = msg.link;
                find('#player-code').textContent = new URL(msg.link).hash.slice(1);
                find('#room-admin-key').value = msg.adminKey;
                find('#tv-link').href = find('#tv-link').textContent = msg.tvLink;
                find('#tv-code').textContent = new URL(msg.tvLink).hash.slice(1);
                watching = msg.watching;
                status.textContent = '';
                update(false);
                sendAdminState();
            }
            if (!msg.resume && msg.adminCount !== undefined) {
                adminCount = msg.adminCount;
                sendAdminState();
            }
            if (msg.adminEdit) {
                const edit = msg.adminEdit;
                let accepted = false;
                try {
                    accepted = edit.version === operatorInstance + ':' + version && applyAdminEdit(edit.game, edit.result);
                } finally {
                    if (!accepted) sendAdminState();
                    send({adminReply: {to: msg.from, accepted}});
                }
            }
            if (msg.adminClose) find('section button').click();
            if (!msg.resume && msg.watching !== undefined) {
                watching = msg.watching;
                if (watching) sendDisplay();
            }
            if (msg.qr) find('img').src = msg.qr;
            if (msg.taken && view) find('div').replaceChildren(...msg.taken.filter(i => view.seats[i]).map(seat => {
                const button = document.createElement('button');
                button.textContent = 'Release ' + view.seats[seat].name;
                button.onclick = () => send({release: seat});
                return button;
            }));
            if (msg.taken && view && msg.revision === view.revision &&
                (taken.length !== msg.taken.length || taken.some((seat, i) => seat !== msg.taken[i]))) {
                taken = msg.taken;
                sendAdminState();
                if (!action.updateWait()) action.renderSecondaries();
            }
            if (msg.secondary && view && !view.paused) {
                const play = action.currentPlays(getGame()).find(p => playIds.get(p) === msg.secondary);
                if (play) action.reply(play, msg.seat, msg.reply === 'Follow');
            }
            if (msg.move) apply(msg);
        };
    }

    function sendAdminState(result) {
        if (adminCount) send({adminState: {game: result?.game ?? getGame(),
            version: operatorInstance + ':' + version, taken, sentAt: Date.now(),
            result: result && {winner: result.winner, date: result.date, vp: result.vp}}});
    }

    function changed(previous) {
        if (previous?.round === getGame().round) {
            const earlier = action.currentPlays(previous);
            for (const play of action.currentPlays(getGame())) {
                const match = earlier.find(item => item.card === play.card && item.seat === play.seat &&
                    item.turn === play.turn && item.at === play.at);
                if (match && playIds.has(match)) playIds.set(play, playIds.get(match));
            }
        }
        version++;
        sendAdminState();
    }

    // Only send the current table. Never include room credentials, phone menus or Game History.
    function sendDisplay(result) {
        if (!watching) return;
        const source = result?.game ?? getGame();
        if (source.phase === 'Setup') return;
        const fields = ['id', 'phase', 'round', 'seats', 'speaker', 'vpTarget', 'expansions', 'galacticEvent',
            'clock', 'strategyPicks', 'strategyTradeGoods', 'initiative', 'activeSeat', 'passedSeats', 'playedCards',
            'actionTurnNumber', 'actionTiming', 'secondaryWait', 'scores', 'objectives', 'expedition',
            'custodiansRemoved', 'statusDone', 'statusReveal', 'agenda', 'agendas'];
        if (result) fields.push('recap', 'roundSpeakers');
        const game = Object.fromEntries(fields.map(key => [key, source[key]]));
        const final = result && {winner: result.winner, date: result.date, vp: result.vp};
        send({display: {game, final, sentAt: Date.now()}});
    }

    function update(unavailable, result) {
        if (result) sendAdminState(result);
        sendDisplay(result);
        open.disabled = unavailable;
        if (unavailable) return stop();
        if (socket?.readyState !== WebSocket.OPEN || !resume) return;
        const game = getGame();
        const {phase, round} = game;
        const seats = game.seats.map(seat => ({
            name: [seat.name, strategy.seatName(seat)].filter(Boolean).join(' · '),
            icon: factions.get(seat.faction)?.icon,
            canConvert: seat.faction === 'Firmament',
        }));
        for (const seat of seats) seat.points = 0;
        for (const score of game.scores ?? []) seats[score.seat].points += score.points;
        let active, next, options = [], ballot;
        if (phase === 'Strategy') {
            [active] = strategy.remainingPicks(game);
            options = gStrategy.map((_, i) => i + 1).filter(n => !game.strategyPicks?.some(p => p.card === n));
        } else if (phase === 'Action') {
            [active, next] = actionTurn(game, strategy.initiativeOrder(game));
            for (const number of strategy.picksFor(game, active)) {
                if (!game.playedCards?.includes(number)) options.push(number);
            }
        } else if (phase === 'Agenda' && game.agenda) {
            const {name, outcomes, ballots} = game.agenda;
            [active, next] = votingOrder(game).slice(ballots.length);
            ballot = {name, outcomes, totals: [...tallyAgenda(game.agenda).totals]};
        }
        const turn = JSON.stringify([round, phase, active, game.actionTurnNumber, game.agendas?.length,
            ballot?.name, game.agenda?.ballots.length]);
        const previous = view;
        // Keep a prompt stable across concurrent replies, but invalidate it on a replay.
        const secondaries = action.currentPlays(game).map(play => {
            if (!playIds.has(play)) playIds.set(play, crypto.getRandomValues(new Uint32Array(4)).join('-'));
            return {id: playIds.get(play), name: strategy.cardName(play.card), waitForAll: play.waitForAll,
                replies: play.replies.map(r => [r.seat, r.follow ? 'Follow' : 'Decline'])};
        });
        view = {round, phase, active, next, seats, ballot, turn,
            waiting: game.secondaryWait?.pending, paused: game.clock?.since === null,
            revision: crypto.getRandomValues(new Uint32Array(4)).join('-'),
            cards: options.map(number => ({number, name: strategy.cardName(number)}))};
        // Independent scores can arrive together, especially in Status. Invalidate a seat's
        // submission only when its choices, total or turn change, or the game pauses.
        choices = seats.map(({points}, seat) => {
            const list = playerScoreChoices(game, seat, active);
            const last = choices[seat];
            if (!view.paused && !previous?.paused && previous?.turn === turn &&
                previous.seats[seat]?.points === points && JSON.stringify(last?.list) === JSON.stringify(list)) return last;
            return {list, revision: view.revision};
        });
        function scoreOption({kind, source, points, supportFrom}) {
            const group = kind === 'secret' ? 'Secret objectives' : kind === 'other' ? 'Other VP' :
                phase === 'Action' ? 'Public objectives via Imperial or equivalent' : 'Public objectives';
            const giver = supportFrom === undefined ? '' : ' from ' + seats[supportFrom].name;
            return {group, label: source + giver + ' · ' + points + ' VP', secret: kind === 'secret'};
        }
        const menus = choices.map(({list, revision}) => ({revision, options: list.map(scoreOption)}));
        view.slices = expedition.available(game);
        send({view, scoring: menus, secondaries});
    }

    function apply({seat, move, revision}) {
        const game = getGame();
        if (!view || view.paused || game.phase !== view.phase ||
            game.round !== view.round || !Number.isInteger(seat) || !game.seats[seat]) return;
        if (move.type === 'convert') {
            if (view.revision === revision && view.seats[seat].canConvert) convertFirmament(seat);
            return;
        }
        if (move.type === 'score') {
            const {list, revision: expected} = choices[seat];
            const choice = revision === expected && Number.isInteger(move.index) && list[move.index];
            if (choice) scoring.recordPlayerScore(seat, choice);
            return;
        }
        if (view.revision !== revision || view.active !== seat || game.secondaryWait) return;
        if (move.type === 'expedition' && expedition.available(game).some(slice => slice.index === move.index)) {
            expedition.assign(move.index, seat);
            return;
        }
        const allowed = view.cards.some(card => card.number === move.card);
        if (view.phase === 'Strategy' && allowed && move.type === 'pick') strategy.pickCard(move.card);
        if (view.phase === 'Action') {
            if (move.type === 'end' || move.type === 'pass') action.finishTurn(move.type === 'pass');
            if (move.type === 'play' && allowed) {
                if (move.card === 3 && !(Number.isInteger(move.speaker) && game.seats[move.speaker])) return;
                action.recordCard(game, move.card, true, null, move.speaker);
            }
        }
        if (view.phase === 'Agenda' && view.ballot) {
            if (move.type === 'abstain') agenda.record(null, true);
            if (move.type === 'vote' && view.ballot.outcomes.includes(move.outcome) &&
                Number.isSafeInteger(move.votes) && move.votes > 0) {
                agenda.record({outcome: move.outcome, votes: move.votes}, true);
            }
        }
    }
    if (resume && getGame().phase !== 'Setup') connect({resume});
    return {update, stop, changed, claimedSeats: () => taken};
}

function createRoomAdmin({code, receive, showError}) {
    const session = 'extracomputer.admin.' + code;
    const form = document.createElement('form');
    form.className = 'draft-controls';
    form.innerHTML = `
        <label>Room admin key <input type="password" required autocomplete="off"></label>
        <button>Join as admin</button>
        <a>Return to player view</a>`;
    const playerURL = '/player.html#' + encodeURIComponent(code);
    form.querySelector('a').href = playerURL;
    const status = document.createElement('p');
    status.setAttribute('role', 'status');
    const main = document.querySelector('main');
    main.prepend(status, form);
    const header = document.querySelector('#operator-header');
    const controls = [...main.children].filter(child => ![status, form, document.querySelector('#sync-error')].includes(child));
    let socket, state, stateOffset = 0, offset = 0, pending = false, online = false, finished = false;

    const roomButton = document.createElement('button');
    roomButton.textContent = 'Player devices & TV';
    header.querySelector('.save-controls').append(roomButton);
    const dialog = document.createElement('dialog');
    dialog.className = 'score-dialog';
    dialog.innerHTML = `
        <h2>Player devices &amp; TV</h2>
        <p>Player link <a></a></p>
        <div></div>
        <button type="button">Close room</button>
        <form method="dialog"><button>Done</button></form>`;
    document.body.append(dialog);
    const playerLink = dialog.querySelector('a');
    playerLink.href = playerURL;
    playerLink.textContent = playerLink.href;
    roomButton.onclick = () => dialog.showModal();
    dialog.querySelector('button').onclick = () => {
        if (online && confirm('Close the room for all devices?')) send({stop: true});
    };

    function refresh(message = '') {
        status.textContent = message;
        header.inert = (!online && !finished) || pending;
        header.hidden = !state;
        roomButton.disabled = !online;
        for (const control of controls) control.inert = (!online && !finished) || pending;
        for (const popup of document.querySelectorAll('body > dialog')) popup.inert = (!online && !finished) || pending;
        if (!online) dialog.close();
    }

    function send(message) {
        socket.send(JSON.stringify(message));
    }

    function loadState() {
        const game = structuredClone(state.game);
        offset = stateOffset;
        if (game.clock.since !== null) game.clock.since += offset;
        receive(game, state.result);
    }

    function connect(auth) {
        form.hidden = true;
        refresh('Connecting to the room…');
        socket = new WebSocket('/room');
        socket.onopen = () => send({adminJoin: code, ...auth});
        socket.onmessage = event => {
            const msg = JSON.parse(event.data);
            if (msg.adminResume) sessionStorage.setItem(session, msg.adminResume);
            if (msg.adminState) {
                const next = msg.adminState;
                const changed = !online || next.version !== state?.version || Boolean(next.result);
                state = next;
                stateOffset = Date.now() - next.sentAt;
                online = true;
                finished = Boolean(next.result);
                if (changed) loadState();
                dialog.querySelector('div').replaceChildren(...next.taken.map(seat => {
                    const button = document.createElement('button');
                    button.textContent = 'Release ' + (next.game.seats[seat]?.name || 'seat ' + (seat + 1));
                    button.onclick = () => { if (online) send({release: seat}); };
                    return button;
                }));
                refresh(pending ? 'Saving edit…' : '');
            }
            if (typeof msg.adminReply === 'boolean') {
                pending = false;
                refresh();
                if (!msg.adminReply) {
                    loadState();
                    showError('The game changed on another device or the edit could not be saved. Check the current state and try again.');
                }
            }
            if (msg.adminOffline) {
                online = pending = false;
                refresh('Waiting for the Table Operator to reconnect…');
            }
            if (msg.error) {
                pending = false;
                if (state) loadState();
                refresh();
                showError(msg.error);
            }
        };
        socket.onclose = event => {
            online = pending = false;
            if (finished) return refresh('Room closed. The recap is available below.');
            if (event.code === 4001 || event.code === 4002) {
                sessionStorage.removeItem(session);
                form.hidden = false;
                refresh(event.code === 4002 ? 'Too many sign-in attempts. Try again in one minute.'
                    : 'Check the room admin key or ask for the current room link.');
                return;
            }
            const adminResume = sessionStorage.getItem(session);
            if (!adminResume) {
                form.hidden = false;
                return refresh('Could not connect to the room. Try again.');
            }
            refresh('Disconnected. Reconnecting…');
            setTimeout(() => connect({adminResume}), 2500);
        };
    }

    form.onsubmit = event => {
        event.preventDefault();
        const input = form.querySelector('input');
        connect({adminKey: input.value});
        input.value = '';
    };
    refresh();
    const adminResume = sessionStorage.getItem(session);
    if (adminResume) connect({adminResume});
    return {
        edit(game, result) {
            if (!online || pending || socket.readyState !== WebSocket.OPEN) {
                if (state) loadState();
                return showError('The room is reconnecting. Try your edit again once connected.');
            }
            const proposed = structuredClone(game);
            if (proposed.clock.since !== null) proposed.clock.since -= offset;
            send({adminEdit: {version: state.version, game: proposed, result}});
            pending = true;
            refresh('Saving edit…');
        },
        claimedSeats: () => state?.taken ?? [],
    };
}
