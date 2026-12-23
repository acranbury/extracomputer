'use strict';

const statusSteps = [
    ['score', 'Score objectives in initiative order'],
    ['reveal', 'Reveal the next public objective'],
    ['draw', 'Draw 1 action card'],
    ['return', 'Return command tokens from the board'],
    ['gain', 'Gain 2 command tokens and redistribute'],
    ['ready', 'Ready all cards'],
    ['repair', 'Repair units'],
    ['strategies', 'Return strategy cards'],
];

function validStatus(game) {
    const {custodiansRemoved, statusDone, statusReveal} = game;
    if (custodiansRemoved !== undefined && typeof custodiansRemoved !== 'boolean') return false;
    if (game.phase === 'Agenda' && !custodiansRemoved) return false;
    if (statusDone === undefined && statusReveal === undefined) return true;
    // Undoing the final pass keeps any physical steps already recorded this round.
    if (game.phase !== 'Status' && game.phase !== 'Action') return false;
    if (statusReveal !== undefined && !game.objectives?.some(card => card.name === statusReveal)) return false;
    return statusDone === undefined || (Array.isArray(statusDone) &&
        new Set(statusDone).size === statusDone.length &&
        !(statusReveal && statusDone.includes('reveal')) &&
        statusDone.every(key => statusSteps.some(([id]) => id === key)));
}

function createStatusPhase({tableDisplay, getGame, publish, clocks}) {
    const byId = id => document.getElementById(id);
    const guide = byId('status-guide');
    const heading = byId('status-heading');
    const list = byId('status-list');
    const custodians = byId('custodians-removed');
    const advance = byId('advance-phase');
    const next = byId('status-next');

    function completed(game, key) {
        return (key === 'reveal' && Boolean(game.statusReveal)) || Boolean(game.statusDone?.includes(key));
    }

    const rows = statusSteps.map(([key, text]) => {
        const row = document.createElement('li');
        const label = document.createElement('label');
        const check = document.createElement('input');
        check.type = 'checkbox';
        check.id = 'status-' + key;
        const copy = document.createElement('span');
        label.append(check, copy);
        row.append(label);
        if (!tableDisplay) {
            check.onchange = () => {
                const game = getGame();
                if (game.phase !== 'Status') return;
                const done = new Set(game.statusDone);
                if (check.checked) done.add(key);
                else done.delete(key);
                game.statusDone = [...done];
                publish();
            };
        }
        return {row, key, text, check, copy};
    });
    list.replaceChildren(...rows.map(item => item.row));

    function render(game) {
        const status = game.phase === 'Status';
        custodians.parentElement.hidden = tableDisplay || (!status && game.phase !== 'Action');
        custodians.checked = Boolean(game.custodiansRemoved);
        guide.hidden = !status;
        if (guide.hidden) return;

        const pending = rows.find(item => !completed(game, item.key));
        heading.textContent = 'Status checklist';
        for (const {key, text, row, check, copy} of rows) {
            const reveal = key === 'reveal';
            check.checked = completed(game, key);
            check.disabled = tableDisplay || (reveal && Boolean(game.statusReveal));
            row.toggleAttribute('data-done', check.checked);
            if (row === pending?.row) row.setAttribute('aria-current', 'step');
            else row.removeAttribute('aria-current');
            copy.textContent = text;
            if (reveal && game.statusReveal) copy.textContent = 'Revealed · ' + game.statusReveal;
            else if (reveal && (check.checked || !tableDisplay)) copy.textContent = 'No objective to reveal';
        }
        const toAgenda = status && game.custodiansRemoved;
        const destination = toAgenda ? 'Agenda Phase' : 'Round ' + (game.round + 1) + ' · Strategy';
        next.textContent = 'Next · ' + destination;
        advance.hidden = tableDisplay;
        advance.disabled = status && Boolean(pending);
        advance.textContent = toAgenda ? 'Start Agenda' : 'Start round ' + (game.round + 1);
    }

    if (!tableDisplay) {
        custodians.onchange = () => {
            const game = getGame();
            game.custodiansRemoved = custodians.checked;
            publish();
        };
        advance.onclick = () => {
            const game = getGame();
            if (game.phase !== 'Status' || !statusSteps.every(([key]) => completed(game, key))) return;
            for (const field of ['statusDone', 'statusReveal', 'strategyPicks', 'initiative', 'activeSeat',
                'actionTurnNumber', 'playedCards', 'passedSeats', 'actionUndo', 'speakerBeforePolitics']) delete game[field];
            if (game.custodiansRemoved) {
                game.phase = 'Agenda';
            } else {
                advanceRound(game);
                game.phase = 'Strategy';
            }
            clocks.resetTurn(game);
            publish();
            byId('phase').focus();
        };
    }
    return {render};
}
