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

function createActionPhase({strategy, tableDisplay, getGame, publish, clocks}) {
    const byId = id => document.getElementById(id);
    const panel = byId('action-panel');
    const controls = byId('action-controls');
    const endTurn = byId('end-action-turn');
    const pass = byId('pass-action-turn');
    const undo = byId('undo-action');
    const corrections = byId('action-corrections');
    const activeSelect = byId('action-active-seat');
    const actionFields = ['phase', 'activeSeat', 'actionTurnNumber', 'initiative', 'passedSeats', 'playedCards'];

    function currentUndo(game) {
        return game.actionUndo?.round === game.round ? game.actionUndo : null;
    }

    function change(game, label, changes) {
        // A checkpoint contains only the fields changed by this operation.
        // Speaker, map, and later Status records can change independently.
        const previous = Object.fromEntries(Object.keys(changes).map(field => [field, game[field] ?? null]));
        Object.assign(game, changes);
        game.actionUndo = {label, round: game.round, previous};
        if (Object.hasOwn(changes, 'activeSeat')) {
            game.actionUndo.turnMs = clocks.resetTurn(game);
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
        change(game, endsTurn ? 'pass' : 'pass correction', changes);
        if (game.phase === 'Status') undo.focus();
    }

    function recordCard(game, number, marked) {
        const played = game.playedCards ?? [];
        if (played.includes(number) === marked) return;
        const playedCards = marked ? [...played, number] : played.filter(card => card !== number);
        change(game, 'card change', {playedCards});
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
                recordCard(game, number, !played.includes(number));
                byId(button.id).focus();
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
            update(checkbox.checked);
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
                        checked => recordCard(game, number, checked)));
                }
                return fields;
            });
    }

    function render(game) {
        if (tableDisplay) return;
        const inAction = game.phase === 'Action';
        const checkpoint = currentUndo(game);
        panel.hidden = !inAction && !(game.phase === 'Status' && checkpoint);
        controls.hidden = !inAction;
        corrections.hidden = !inAction;
        undo.disabled = !checkpoint;
        undo.textContent = checkpoint ? 'Undo ' + checkpoint.label : 'Undo';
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

    if (!tableDisplay) {
        endTurn.addEventListener('click', () => {
            const game = getGame();
            if (game.phase !== 'Action') return;
            const [active, next] = actionTurn(game, strategy.initiativeOrder(game));
            if (active !== undefined) {
                change(game, 'end turn', {activeSeat: next ?? active, actionTurnNumber: (game.actionTurnNumber ?? 1) + 1});
            }
        });
        pass.addEventListener('click', () => {
            const game = getGame();
            if (game.phase !== 'Action') return;
            const [active] = actionTurn(game, strategy.initiativeOrder(game));
            if (active !== undefined) recordPass(game, active, true, true);
        });
        activeSelect.addEventListener('change', () => {
            const game = getGame();
            if (game.phase !== 'Action' || activeSelect.value === '') return;
            const activeSeat = Number(activeSelect.value);
            if (game.activeSeat !== activeSeat) change(game, 'active faction change', {activeSeat});
        });
        undo.addEventListener('click', () => {
            const game = getGame();
            const checkpoint = currentUndo(game);
            if ((game.phase !== 'Action' && game.phase !== 'Status') || !checkpoint) return;
            for (const field of actionFields) {
                if (Object.hasOwn(checkpoint.previous, field)) game[field] = checkpoint.previous[field];
            }
            if (checkpoint.turnMs !== undefined) clocks.resetTurn(game, checkpoint.turnMs);
            delete game.actionUndo;
            publish();
            endTurn.focus();
        });
    }

    return {render};
}
