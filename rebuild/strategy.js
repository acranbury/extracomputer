'use strict';

function renderInitiativeRows(list, order, labelFor, move, extraControl) {
    list.replaceChildren(...order.map((seat, index) => {
        const item = document.createElement('li');
        const label = document.createElement('span');
        label.textContent = labelFor(seat);
        item.append(label);
        const controls = document.createElement('span');
        controls.className = 'initiative-moves';
        const buttons = [-1, 1].map(offset => {
            const destination = index + offset;
            const button = document.createElement('button');
            button.type = 'button';
            button.textContent = offset < 0 ? 'Move up' : 'Move down';
            button.id = list.id + '-' + seat + (offset < 0 ? '-up' : '-down');
            button.setAttribute('aria-label', button.textContent + ' ' + label.textContent);
            button.disabled = destination < 0 || destination >= order.length;
            button.addEventListener('click', () => {
                const reordered = [...order];
                [reordered[index], reordered[destination]] = [reordered[destination], reordered[index]];
                move(reordered);
                const replacement = document.getElementById(button.id);
                const opposite = document.getElementById(list.id + '-' + seat + (offset < 0 ? '-down' : '-up'));
                (replacement?.disabled ? opposite : replacement)?.focus();
            });
            return button;
        });
        controls.append(...buttons);
        if (extraControl) controls.append(extraControl(seat));
        item.append(controls);
        return item;
    }));
}

function createStrategyPhase({factions, tableDisplay, getGame, publish, clocks}) {
    const byId = id => document.getElementById(id);
    const speaker = byId('phase-speaker');
    const politics = 3;
    const speakerDialog = byId('politics-speaker');
    const correction = byId('strategy-corrections');
    const startAction = byId('start-action');
    const naalu = factionList[NAALU_FACTION][FACTION_SHORTNAME];
    const cardColors = ['#ff7474', '#f3a052', '#ffe08a', '#7cd7a2', '#74dce6', '#8bbfff', '#a8aaff', '#da9af5'];
    const cards = gStrategy.map(([name], index) => ({name, number: index + 1, color: cardColors[index]}));

    function seatName(seat) {
        return factions.get(seat.faction)?.name ?? 'Unassigned faction';
    }

    function cardName(number) {
        return number + ' ' + cards[number - 1].name;
    }

    function picksFor(game, seat) {
        return (game.strategyPicks ?? []).filter(pick => pick.seat === seat).map(pick => pick.card);
    }

    function remainingPicks(game) {
        const count = game.seats.length;
        const picksPerSeat = count === 4 ? 2 : 1;
        const lastPick = game.strategyPicks?.at(-1);
        const first = lastPick ? (lastPick.seat + 1) % count : game.speaker ?? 0;
        const remaining = game.seats.map((_, seat) => picksPerSeat - picksFor(game, seat).length);
        const order = [];
        for (let offset = 0; offset < count * picksPerSeat; offset++) {
            const seat = (first + offset) % count;
            if (remaining[seat] > 0) {
                order.push(seat);
                remaining[seat]--;
            }
        }
        return order;
    }

    function awaitingInitiative(game) {
        return game.phase === 'Strategy' && remainingPicks(game).length === 0;
    }

    function cardInitiative(game, seat) {
        if (game.seats[seat].faction === naalu) return 0;
        return Math.min(...picksFor(game, seat));
    }

    function initiativeOrder(game) {
        return game.initiative ?? game.seats.map((_, seat) => seat)
            .sort((a, b) => cardInitiative(game, a) - cardInitiative(game, b));
    }

    function renderSeatCards(container, game, seat) {
        const picks = picksFor(game, seat).sort((a, b) => a - b);
        container.hidden = picks.length === 0;
        container.replaceChildren(...picks.map(number => {
            const card = document.createElement('span');
            const played = game.playedCards?.includes(number);
            if (tableDisplay) {
                const rank = document.createElement('b');
                rank.textContent = number;
                card.append(rank, ' ' + cards[number - 1].name);
            } else {
                card.textContent = cardName(number);
            }
            if (played) card.append(' · Played');
            card.classList.toggle('played', Boolean(played));
            card.style.setProperty('--strategy-color', cards[number - 1].color);
            return card;
        }));
    }

    function askForSpeaker(game) {
        const choices = game.seats.map((seat, index) => {
            const button = document.createElement('button');
            button.type = 'button';
            const icon = new Image(32, 32);
            icon.alt = '';
            icon.src = factions.get(seat.faction).icon;
            const player = seat.name?.trim();
            const label = player ? player + ' · ' + seatName(seat) : seatName(seat);
            button.append(icon, label + (game.speaker === index ? ' (current)' : ''));
            button.addEventListener('click', () => {
                speakerDialog.close();
                if (game !== getGame() || game.phase !== 'Strategy' || game.speaker === index) return;
                game.speakerBeforePolitics = game.speaker;
                game.speaker = index;
                publish();
            });
            return button;
        });
        byId('speaker-choices').replaceChildren(...choices);
        speakerDialog.showModal();
    }

    function undoPoliticsSpeaker(game) {
        if (!Object.hasOwn(game, 'speakerBeforePolitics')) return;
        game.speaker = game.speakerBeforePolitics;
        delete game.speakerBeforePolitics;
    }

    const pickerButtons = tableDisplay ? [] : cards.map(card => {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = cardName(card.number);
        button.style.setProperty('--strategy-color', card.color);
        button.addEventListener('click', () => {
            const game = getGame();
            if (game.phase !== 'Strategy') return;
            const [seat] = remainingPicks(game);
            const picks = game.strategyPicks ?? [];
            if (seat === undefined || picks.some(pick => pick.card === card.number)) return;
            const focused = document.activeElement === button;
            const previousTurnMs = clocks.resetTurn(game);
            game.strategyPicks = [...picks, {seat, card: card.number, previousTurnMs}];
            publish();
            if (focused) {
                const next = remainingPicks(game).length ? pickerButtons.find(item => !item.disabled) : startAction;
                next?.focus();
            }
            if (card.number === politics) askForSpeaker(game);
        });
        return button;
    });
    byId('strategy-picker').replaceChildren(...pickerButtons);

    function renderCorrections(game, picks) {
        const list = byId('strategy-pick-edits');
        list.replaceChildren(...picks.map((pick, index) => {
            const label = document.createElement('label');
            label.textContent = (index + 1) + '. ' + seatName(game.seats[pick.seat]);
            const select = document.createElement('select');
            select.id = 'strategy-pick-' + (index + 1);
            select.replaceChildren(...cards.map(({number}) => {
                const owner = picks.find(other => other.card === number && other !== pick);
                return new Option(cardName(number) + (owner ? ' — ' + seatName(game.seats[owner.seat]) : ''), number);
            }));
            select.value = pick.card;
            select.addEventListener('change', () => {
                if (getGame() !== game || game.phase !== 'Strategy') return;
                const number = Number(select.value);
                if (!cards[number - 1] || number === pick.card) return;
                const other = picks.find(entry => entry.card === number);
                if (!other && pick.card === politics) undoPoliticsSpeaker(game);
                if (other) other.card = pick.card;
                pick.card = number;
                publish();
                byId(select.id).focus();
                if (!other && number === politics) askForSpeaker(game);
            });
            label.append(select);
            return label;
        }));
    }

    function renderInitiative(game) {
        renderInitiativeRows(byId('initiative-order'), initiativeOrder(game), seat => {
            const zero = cardInitiative(game, seat) === 0 && !game.initiative;
            return seatName(game.seats[seat]) + (zero ? ' · Initiative 0' : '');
        }, reordered => {
            if (getGame() !== game || game.phase !== 'Strategy') return;
            game.initiative = reordered;
            publish();
        });
    }

    function renderCue(id, game, seat) {
        const cue = byId(id + '-cue');
        cue.hidden = seat === undefined;
        if (cue.hidden) return;
        const player = game.seats[seat];
        cue.style.setProperty('--cue-color', player.color || '#758399');
        byId(id + '-faction').textContent = seatName(player);
        if (tableDisplay) {
            const emblem = cue.querySelector('.cue-emblem');
            const faction = factions.get(player.faction);
            emblem.hidden = !faction;
            if (faction) emblem.src = faction.icon;
        }
    }

    function render(game, voters) {
        if (speakerDialog.open) speakerDialog.close();
        const strategy = game.phase === 'Strategy';
        const action = game.phase === 'Action';
        const pending = strategy ? remainingPicks(game) : voters;
        const reviewing = strategy && pending.length === 0;
        const picks = game.strategyPicks ?? [];
        const voting = game.phase === 'Agenda' && (tableDisplay || voters.length > 0);
        byId('phase-cues').hidden = !strategy && !action && !voting;
        const turn = byId('action-turn-number');
        turn.hidden = !action;
        turn.textContent = 'Turn ' + (game.actionTurnNumber ?? 1);
        const completed = byId('strategy-complete');
        completed.hidden = !reviewing;
        completed.textContent = tableDisplay ? 'Action initiative' : 'Strategy picks complete';
        byId('phase-speaker-control').hidden = tableDisplay || (!strategy && !action);
        byId('strategy-controls').hidden = tableDisplay || !strategy || reviewing;
        correction.hidden = tableDisplay || !strategy || !picks.length;
        byId('initiative-review').hidden = tableDisplay || !reviewing;
        byId('initiative-controls').hidden = tableDisplay || !reviewing;
        byId('reset-initiative').hidden = !game.initiative;

        const [active, next] = action ? actionTurn(game, initiativeOrder(game)) : pending;
        byId('current-label').textContent = voting ? 'Voting' : strategy ? 'Picking' : 'Active';
        renderCue('current', game, active);
        renderCue('next', game, next);
        if (tableDisplay) return;

        if (reviewing) renderInitiative(game);
        else byId('initiative-order').replaceChildren();
        if (strategy || action) {
            speaker.replaceChildren(...game.seats.map((seat, index) => new Option(seatName(seat), index)));
            speaker.value = game.speaker ?? '';
        }
        if (!strategy) {
            correction.open = false;
            return;
        }
        for (const [index, button] of pickerButtons.entries()) {
            button.disabled = picks.some(pick => pick.card === index + 1);
        }
        renderCorrections(game, picks);
    }

    if (!tableDisplay) {
        speaker.addEventListener('change', () => {
            const game = getGame();
            if ((game.phase !== 'Strategy' && game.phase !== 'Action') || speaker.value === '') return;
            delete game.speakerBeforePolitics;
            game.speaker = Number(speaker.value);
            publish();
        });
        byId('undo-strategy-pick').addEventListener('click', () => {
            const game = getGame();
            if (game.phase !== 'Strategy' || !game.strategyPicks?.length) return;
            const pick = game.strategyPicks.pop();
            clocks.resetTurn(game, pick.previousTurnMs);
            if (pick.card === politics) undoPoliticsSpeaker(game);
            delete game.initiative;
            publish();
            if (!game.strategyPicks.length) pickerButtons[0].focus();
        });
        byId('reset-initiative').addEventListener('click', () => {
            const game = getGame();
            if (game.phase !== 'Strategy') return;
            delete game.initiative;
            publish();
            startAction.focus();
        });
        startAction.addEventListener('click', () => {
            const game = getGame();
            if (game.phase !== 'Strategy' || remainingPicks(game).length) return;
            game.initiative = initiativeOrder(game);
            game.activeSeat = game.initiative[0];
            game.actionTurnNumber = 1;
            game.passedSeats = [];
            game.playedCards = [];
            delete game.actionUndo;
            delete game.speakerBeforePolitics;
            clocks.resetTurn(game);
            game.phase = 'Action';
            publish();
            byId('phase').focus();
        });
    }

    return {render, renderSeatCards, initiativeOrder, awaitingInitiative, seatName, picksFor, cardName};
}
