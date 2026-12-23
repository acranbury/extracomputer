'use strict';

function createPlayerRoom({getGame, factions, strategy, action, agenda, scoring, expedition, storeGame}) {
    const secondaries = document.createElement('div');
    secondaries.id = 'secondary-summary';
    secondaries.setAttribute('role', 'status');
    secondaries.hidden = true;
    document.querySelector('#action-controls').after(secondaries);
    const open = document.createElement('button');
    open.textContent = 'Player devices';
    document.querySelector('#game-menu .save-controls').append(open);
    const dialog = document.createElement('dialog');
    dialog.className = 'score-dialog';
    dialog.innerHTML = `
        <h2>Player devices</h2>
        <form>
            <label>Operator key <input type="password" required autocomplete="off"></label>
            <button>Open room</button>
            <p>Opening a room replaces any existing room on this server.</p>
        </form>
        <p role="status"></p>
        <section hidden>
            <img width="240" alt="Scan to join this game">
            <p><a style="overflow-wrap:anywhere;color:inherit" target="_blank" rel="noopener"></a></p>
            <div></div>
            <button type="button">Close room</button>
        </section>
        <form method="dialog"><button>Done</button></form>`;
    document.body.append(dialog);
    const find = selector => dialog.querySelector(selector);
    const status = find('[role=status]');
    const session = 'extracomputer.room';
    let socket, view, retry, choices = [];
    let taken = [];
    const pending = new Map();
    function pendingSecondaries() {
        return [...new Set([...pending.values()].flat())];
    }

    open.onclick = () => dialog.showModal();
    find('form').onsubmit = event => {
        event.preventDefault();
        connect({key: find('input').value});
        find('input').value = '';
    };
    find('section button').onclick = () => {
        stop();
        action.resumeTurn();
    };

    function send(message) {
        if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
    }

    function stop() {
        secondaries.hidden = true;
        pending.clear();
        taken = [];
        view = null;
        clearTimeout(retry);
        sessionStorage.removeItem(session);
        send({stop: true});
        socket?.close();
        socket = null;
        find('form').hidden = false;
        find('section').hidden = true;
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
            secondaries.hidden = true;
            const resume = sessionStorage.getItem(session);
            if (!resume || event.code === 4001) {
                stop();
                status.textContent = 'Check the operator key or open a new room.';
                return;
            }
            status.textContent = 'Disconnected. Reconnecting…';
            retry = setTimeout(() => connect({resume}), 2500);
        };
        ws.onmessage = event => {
            if (socket !== ws) return;
            const msg = JSON.parse(event.data);
            if (msg.archiveSession) window.archiveSignIn?.(msg.archiveSession);
            if (msg.resume) {
                sessionStorage.setItem(session, msg.resume);
                find('section').hidden = false;
                find('a').href = find('a').textContent = msg.link;
                status.textContent = 'Scan to join. Keep the operator tab open.';
                update(false);
            }
            if (msg.qr) find('img').src = msg.qr;
            if (msg.taken && view) find('div').replaceChildren(...msg.taken.filter(i => view.seats[i]).map(seat => {
                const button = document.createElement('button');
                button.textContent = 'Release ' + view.seats[seat].name;
                button.onclick = () => send({release: seat});
                return button;
            }));
            if (msg.secondaries && view && msg.revision === view.revision) {
                taken = msg.taken;
                pending.clear();
                const game = getGame();
                const round = recapRound(game);
                let changed = false;
                for (const item of msg.pending) {
                    pending.set(item.card, item.seats);
                    const play = round?.plays.find(p => p.card === item.card && p.turn === game.actionTurnNumber);
                    if (!play || !item.replies) continue;
                    const replies = item.replies.map(([seat, answer]) => {
                        const follow = answer === 'Follow';
                        return play.replies.find(r => r.seat === seat && r.follow === follow) ??
                            {seat, follow, ms: Math.max(0, recapTime(game) - play.at)};
                    });
                    if (replies.length !== play.replies.length || replies.some((r, i) => r !== play.replies[i])) {
                        play.replies = replies;
                        changed = true;
                    }
                }
                if (changed) storeGame(game);
                secondaries.hidden = !msg.secondaries.length;
                secondaries.replaceChildren(...msg.secondaries.map(({name, lines}) => {
                    const row = document.createElement('p');
                    row.textContent = name + ' secondary · ' + lines.join(' / ');
                    return row;
                }));
                if (msg.secondaries.length) action.updateWait(pendingSecondaries());
            }
            if (msg.move) apply(msg);
        };
    }

    function update(unavailable) {
        open.disabled = unavailable;
        if (unavailable) return stop();
        if (socket?.readyState !== WebSocket.OPEN || !sessionStorage.getItem(session)) return;
        const game = getGame();
        const {phase, round} = game;
        const seats = game.seats.map(seat => ({
            name: [seat.name, strategy.seatName(seat)].filter(Boolean).join(' · '),
            icon: factions.get(seat.faction)?.icon,
        }));
        for (const seat of seats) seat.points = 0;
        for (const score of game.scores ?? []) seats[score.seat].points += score.points;
        let active, options = [], played = [], ballot;
        if (phase === 'Strategy') {
            [active] = strategy.remainingPicks(game);
            options = gStrategy.map((_, i) => i + 1).filter(n => !game.strategyPicks?.some(p => p.card === n));
        } else if (phase === 'Action') {
            [active] = actionTurn(game, strategy.initiativeOrder(game));
            for (const number of strategy.picksFor(game, active)) {
                if (game.playedCards?.includes(number)) played.push({number, name: strategy.cardName(number)});
                else options.push(number);
            }
        } else if (phase === 'Agenda' && game.agenda) {
            const {name, outcomes, ballots} = game.agenda;
            active = votingOrder(game)[ballots.length];
            ballot = {name, outcomes, totals: [...tallyAgenda(game.agenda).totals]};
        }
        const turn = JSON.stringify([round, phase, active, game.actionTurnNumber, game.agendas?.length,
            ballot?.name, game.agenda?.ballots.length]);
        const previous = view;
        // The laptop can mark a card and end the turn before the server echoes the play.
        if (previous?.turn !== turn) pending.clear();
        else {
            for (const number of pending.keys()) {
                if (!played.some(card => card.number === number)) pending.delete(number);
            }
            for (const {number} of played) {
                if (previous.cards.some(card => card.number === number)) {
                    pending.set(number, taken.filter(seat => seat !== active));
                }
            }
        }
        view = {round, phase, active, seats, ballot, turn, played,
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
        send({view, scoring: menus});
    }

    function apply({seat, move, revision}) {
        const game = getGame();
        if (!view || view.paused || game.phase !== view.phase ||
            game.round !== view.round || !Number.isInteger(seat) || !game.seats[seat]) return;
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
    const resume = sessionStorage.getItem(session);
    if (resume && getGame().phase !== 'Setup') connect({resume});
    return {update, stop, pendingSecondaries};
}
