'use strict';

function nextEligibleSeat(order, passed, after) {
    const start = order.indexOf(after) + 1;
    return [...order.slice(start), ...order.slice(0, start)].find(seat => !passed.includes(seat));
}

function actionTurn(game, order) {
    const passed = game.passedSeats ?? [];
    const active = order.includes(game.activeSeat) && !passed.includes(game.activeSeat)
        ? game.activeSeat : nextEligibleSeat(order, passed, game.activeSeat);
    const next = nextEligibleSeat(order, passed, active);
    return [active, next === active ? undefined : next];
}

function createActionPhase({factions, strategy, tableDisplay, getGame, publish, clocks, claimedSeats}) {
    const byId = id => document.getElementById(id);
    const panel = byId('action-panel');
    const controls = byId('action-controls');
    const endTurn = byId('end-action-turn');
    const pass = byId('pass-action-turn');
    const undo = byId('undo-action');
    const corrections = byId('action-corrections');
    const activeSelect = byId('action-active-seat');
    const speakerDialog = byId('politics-speaker');
    const politics = 3;
    const waitKey = 'extracomputer.rebuild.waitForAll';
    let waitForAll = false;
    if (!tableDisplay) {
        try { waitForAll = localStorage.getItem(waitKey) === 'true'; }
        catch { /* The preference still works for this session. */ }
    }
    const actionFields = ['phase', 'activeSeat', 'actionTurnNumber', 'initiative', 'passedSeats', 'playedCards',
        'actionTiming', 'speaker', 'speakerBeforePolitics'];

    function currentUndo(game) {
        return game.actionUndo?.round === game.round ? game.actionUndo : null;
    }

    function change(game, label, changes, completedSeat, plays) {
        // A checkpoint contains only the fields changed by this operation.
        // Map and later Status records can change independently.
        const previous = Object.fromEntries(Object.keys(changes).map(field => [field, game[field] ?? null]));
        recordPhase(game);
        const round = recapRound(game);
        const solo = game.passedSeats?.length === game.seats.length - 1;
        Object.assign(game, changes);
        game.actionUndo = {label, round: game.round, previous};
        if (plays) {
            game.actionUndo.plays = round.plays;
            round.plays = plays;
        }
        if (Object.hasOwn(changes, 'activeSeat')) {
            game.actionUndo.turnMs = clocks.resetTurn(game);
            delete game.secondaryWait;
        }
        if (completedSeat !== undefined) {
            round.turns.push({seat: completedSeat, ms: game.actionUndo.turnMs, solo});
            const timing = game.actionTiming ?? game.seats.map(() => ({turns: 0, ms: 0}));
            previous.actionTiming = game.actionTiming ?? null;
            game.actionTiming = timing.map((seat, index) => index === completedSeat ?
                {turns: seat.turns + 1, ms: seat.ms + game.actionUndo.turnMs} : seat);
        }
        publish();
    }

    function recordPass(game, seat, passed, endsTurn = false) {
        const order = strategy.initiativeOrder(game);
        const [active] = actionTurn(game, order);
        const seats = game.passedSeats ?? [];
        if (seats.includes(seat) === passed) return;
        const passedSeats = passed ? [...seats, seat] : seats.filter(index => index !== seat);
        const changes = {passedSeats};
        if (passed && active === seat) {
            const next = nextEligibleSeat(order, passedSeats, seat);
            changes.activeSeat = next ?? null;
            if (next === undefined) changes.phase = 'Status';
            else if (endsTurn) changes.actionTurnNumber = (game.actionTurnNumber ?? 1) + 1;
        }
        change(game, endsTurn ? 'pass' : 'pass correction', changes, endsTurn ? seat : undefined);
        if (game.phase === 'Status') undo.focus();
    }

    function askForSpeaker(game, selectSpeaker) {
        const choices = game.seats.map((seat, index) => {
            const button = document.createElement('button');
            button.type = 'button';
            const icon = new Image(32, 32);
            icon.alt = '';
            icon.src = factions.get(seat.faction).icon;
            const player = seat.name?.trim();
            const label = player ? player + ' · ' + strategy.seatName(seat) : strategy.seatName(seat);
            button.append(icon, label + (game.speaker === index ? ' (current)' : ''));
            button.addEventListener('click', () => {
                if (!speakerDialog.open) return;
                speakerDialog.close();
                if (game === getGame() && game.phase === 'Action') selectSpeaker(index);
            });
            return button;
        });
        byId('speaker-choices').replaceChildren(...choices);
        speakerDialog.showModal();
    }

    function recordCard(game, number, marked, control, chosenSpeaker) {
        const played = game.playedCards ?? [];
        if (played.includes(number) === marked) return;
        const playedCards = marked ? [...played, number] : played.filter(card => card !== number);
        function commit(changes) {
            const plays = (recapRound(game)?.plays ?? []).filter(play => play.card !== number);
            const {seat} = game.strategyPicks.find(pick => pick.card === number);
            if (marked) plays.push({card: number, seat, at: recapTime(game), turn: game.actionTurnNumber ?? 1, waitForAll, replies: []});
            change(game, 'card change', {playedCards, ...changes}, undefined, plays);
            if (control) byId(control.id).focus();
        }

        if (number === politics && marked) {
            if (chosenSpeaker !== undefined) return commit({speaker: chosenSpeaker, speakerBeforePolitics: game.speaker});
            if (control.type === 'checkbox') control.checked = false;
            askForSpeaker(game, speaker => commit({speaker, speakerBeforePolitics: game.speaker}));
            return;
        }
        if (number === politics && game.speakerBeforePolitics !== undefined) {
            commit({speaker: game.speakerBeforePolitics, speakerBeforePolitics: undefined});
            return;
        }
        commit();
    }

    function renderCards(game, seat) {
        const played = game.playedCards ?? [];
        const cards = strategy.picksFor(game, seat).sort((a, b) => a - b);
        byId('action-card-controls').replaceChildren(...cards.map(number => {
            const button = document.createElement('button');
            button.type = 'button';
            button.id = 'action-card-' + number;
            button.setAttribute('aria-pressed', String(played.includes(number)));
            const name = strategy.cardName(number);
            button.setAttribute('aria-label', 'Mark ' + name + ' played');
            button.textContent = played.includes(number) ? name + ' · Played' : 'Mark ' + name + ' played';
            button.addEventListener('click', () => {
                if (getGame() !== game || game.phase !== 'Action') return;
                const [active] = actionTurn(game, strategy.initiativeOrder(game));
                if (active !== seat) return;
                recordCard(game, number, !played.includes(number), button);
            });
            return button;
        }));
    }

    function correctionCheckbox(game, id, text, faction, checked, update) {
        const label = document.createElement('label');
        label.className = 'action-correction-control';
        const checkbox = document.createElement('input');
        checkbox.id = id;
        checkbox.type = 'checkbox';
        checkbox.checked = checked;
        checkbox.setAttribute('aria-label', text + ' for ' + faction);
        checkbox.addEventListener('change', () => {
            if (getGame() !== game || game.phase !== 'Action') return;
            update(checkbox.checked, checkbox);
            if (game.phase === 'Action') byId(id).focus();
        });
        label.append(checkbox, ' ' + text);
        return label;
    }

    function renderCorrections(game, order, active) {
        const passed = game.passedSeats ?? [];
        activeSelect.replaceChildren(...order.filter(index => !passed.includes(index))
            .map(index => new Option(strategy.seatName(game.seats[index]), index)));
        activeSelect.value = active ?? '';
        renderInitiativeRows(byId('action-initiative-order'), order, index => strategy.seatName(game.seats[index]),
            reordered => {
                if (getGame() === game && game.phase === 'Action') {
                    change(game, 'initiative change', {initiative: reordered});
                }
            }, index => {
                const faction = strategy.seatName(game.seats[index]);
                const fields = document.createDocumentFragment();
                fields.append(correctionCheckbox(game, 'action-passed-' + index, 'Passed', faction,
                    passed.includes(index), checked => recordPass(game, index, checked)));
                for (const number of strategy.picksFor(game, index).sort((a, b) => a - b)) {
                    fields.append(correctionCheckbox(game, 'action-played-' + number,
                        strategy.cardName(number) + ' played', faction, game.playedCards?.includes(number) ?? false,
                        (checked, checkbox) => recordCard(game, number, checked, checkbox)));
                }
                return fields;
            });
    }

    function currentPlays(game) {
        if (game.phase !== 'Action') return [];
        return recapRound(game)?.plays.filter(play => play.turn === game.actionTurnNumber &&
            play.seat === game.activeSeat && game.playedCards.includes(play.card)) ?? [];
    }

    function pendingSecondaries(game) {
        const claimed = claimedSeats();
        const plays = currentPlays(game);
        return game.seats.flatMap((_, seat) => seat !== game.activeSeat && plays.some(play =>
            (play.waitForAll || claimed.includes(seat)) && !play.replies.some(r => r.seat === seat)) ? [seat] : []);
    }

    function reply(play, seat, follow) {
        const game = getGame();
        if (!currentPlays(game).includes(play) || seat === play.seat || !game.seats[seat]) return;
        const replies = play.replies.filter(r => r.seat !== seat);
        if (follow !== undefined) replies.push({seat, follow, ms: Math.max(0, recapTime(game) - play.at)});
        play.replies = replies;
        if (!updateWait()) publish();
    }

    function renderSecondaries() {
        const game = getGame();
        const panel = byId('secondary-summary');
        const plays = currentPlays(game);
        const focused = document.activeElement.id;
        panel.hidden = !plays.length;
        panel.replaceChildren();
        if (!plays.length) return;
        const help = document.createElement('p');
        help.textContent = 'Choose Follow or Decline here or on a player device. End turn or Pass starts the clock for anyone marked Waiting.';
        if (game.secondaryWait) {
            help.textContent = game.secondaryWait.pending.length
                ? 'The active clock is frozen. The turn advances after the last waiting player answers.'
                : 'All replies are in. Resume the clocks to advance.';
        }
        panel.append(help);
        for (const play of plays) {
            const name = strategy.cardName(play.card);
            const heading = document.createElement('strong');
            heading.textContent = name + ' secondary';
            panel.append(heading);
            if (!game.secondaryWait) {
                const label = document.createElement('label');
                const check = document.createElement('input');
                check.type = 'checkbox';
                check.id = 'wait-all-' + play.card;
                check.checked = Boolean(play.waitForAll);
                check.onchange = () => {
                    play.waitForAll = check.checked;
                    waitForAll = check.checked;
                    try { localStorage.setItem(waitKey, String(waitForAll)); }
                    catch { /* Keep the in-memory default if storage is unavailable. */ }
                    publish();
                };
                label.append(check, ' Wait for all seats, including those without devices');
                panel.append(label);
            }
            game.seats.forEach((player, seat) => {
                if (seat === play.seat) return;
                const answer = play.replies.find(r => r.seat === seat);
                const waiting = !answer && (play.waitForAll || claimedSeats().includes(seat));
                const row = document.createElement('div');
                const icon = new Image(24, 24);
                icon.alt = '';
                icon.src = factions.get(player.faction).icon;
                const who = document.createElement('span');
                const faction = strategy.seatName(player);
                if (player.name?.trim()) who.append(player.name.trim() + ' · ');
                who.append(factionLabel(faction));
                if (waiting) who.append(' · Waiting');
                row.append(icon, who);
                for (const option of ['Follow', 'Decline']) {
                    const button = document.createElement('button');
                    const follow = option === 'Follow';
                    const selected = answer?.follow === follow;
                    button.type = 'button';
                    button.id = 'secondary-' + play.card + '-' + seat + '-' + option;
                    button.textContent = option;
                    button.setAttribute('aria-label', option + ' ' + name + ' for ' + faction);
                    button.setAttribute('aria-pressed', String(selected));
                    button.onclick = () => reply(play, seat, selected ? undefined : follow);
                    row.append(button);
                }
                panel.append(row);
            });
        }
        if (focused && panel.contains(byId(focused))) byId(focused).focus();
    }

    function render(game) {
        if (tableDisplay) return;
        renderSecondaries();
        if (speakerDialog.open) speakerDialog.close();
        const inAction = game.phase === 'Action';
        const checkpoint = currentUndo(game);
        panel.hidden = !inAction && !(game.phase === 'Status' && checkpoint);
        const waiting = Boolean(game.secondaryWait);
        controls.hidden = !inAction || waiting;
        corrections.hidden = !inAction || waiting;
        undo.disabled = !waiting && !checkpoint;
        undo.textContent = waiting ? 'Resume active turn' : checkpoint ? 'Undo ' + checkpoint.label : 'Undo';
        if (!inAction) {
            if (game.phase !== 'Status') corrections.open = false;
            byId('action-initiative-order').replaceChildren();
            return;
        }
        const order = strategy.initiativeOrder(game);
        const [active] = actionTurn(game, order);
        endTurn.disabled = active === undefined;
        pass.disabled = active === undefined;
        renderCards(game, active);
        renderCorrections(game, order, active);
    }

    function finishTurn(passing) {
        const game = getGame();
        if (game.phase !== 'Action' || game.secondaryWait) return;
        const pending = pendingSecondaries(game);
        if (pending.length) {
            clocks.checkpoint(game);
            game.secondaryWait = {pending, passing};
            publish();
            return;
        }
        advance(game, passing);
    }

    function updateWait() {
        const game = getGame();
        const wait = game.secondaryWait;
        if (!wait || game.phase !== 'Action') return;
        const pending = pendingSecondaries(game);
        if (!pending.length && game.clock.since !== null) {
            advance(game, wait.passing);
            return true;
        }
        if (pending.length === wait.pending.length && pending.every(seat => wait.pending.includes(seat))) return;
        clocks.checkpoint(game);
        wait.pending = pending;
        publish();
        return true;
    }

    function resumeTurn() {
        const game = getGame();
        if (!game.secondaryWait) return;
        clocks.checkpoint(game);
        delete game.secondaryWait;
        publish();
    }

    function advance(game, passing) {
        const [active, next] = actionTurn(game, strategy.initiativeOrder(game));
        if (active === undefined) return;
        if (passing) recordPass(game, active, true, true);
        else change(game, 'end turn', {activeSeat: next ?? active, actionTurnNumber: (game.actionTurnNumber ?? 1) + 1}, active);
    }

    if (!tableDisplay) {
        endTurn.addEventListener('click', () => finishTurn(false));
        pass.addEventListener('click', () => finishTurn(true));
        activeSelect.addEventListener('change', () => {
            const game = getGame();
            if (game.phase !== 'Action' || activeSelect.value === '') return;
            const activeSeat = Number(activeSelect.value);
            if (game.activeSeat !== activeSeat) change(game, 'active faction change', {activeSeat});
        });
        undo.addEventListener('click', () => {
            const game = getGame();
            if (game.secondaryWait) return resumeTurn();
            const checkpoint = currentUndo(game);
            if ((game.phase !== 'Action' && game.phase !== 'Status') || !checkpoint) return;
            const round = recapRound(game);
            if (round && checkpoint.plays) round.plays = checkpoint.plays;
            if (round && Object.hasOwn(checkpoint.previous, 'actionTiming')) round.turns.pop();
            for (const field of actionFields) {
                if (!Object.hasOwn(checkpoint.previous, field)) continue;
                if (checkpoint.previous[field] === null && (field === 'actionTiming' || field === 'speakerBeforePolitics')) {
                    delete game[field];
                } else {
                    game[field] = checkpoint.previous[field];
                }
            }
            if (checkpoint.turnMs !== undefined) clocks.resetTurn(game, checkpoint.turnMs);
            delete game.actionUndo;
            publish();
            endTurn.focus();
        });
    }

    return {render, finishTurn, recordCard, currentPlays, reply, renderSecondaries, updateWait, resumeTurn};
}
