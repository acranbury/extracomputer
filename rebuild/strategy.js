'use strict';

// Keep compound names together without changing the text used by ballots and saves.
function factionLabel(name) {
    const label = document.createElement('bdi');
    label.className = 'faction-label';
    const parts = name.split(/(Ral Nel|\S+-\S+)/);
    parts.forEach((part, index) => {
        if (index % 2 === 0) return label.append(part);
        const word = document.createElement('bdi');
        word.textContent = part;
        label.append(word);
    });
    return label;
}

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

const strategyCardColors = ['#ff5757', '#ff942f', '#ffdf4d', '#47db83', '#37dce9', '#5baaff', '#9485ff', '#e676ff'];

function createStrategyPhase({factions, tableDisplay, getGame, publish, clocks}) {
    const byId = id => document.getElementById(id);
    const speaker = byId('phase-speaker');
    const correction = byId('strategy-corrections');
    const startAction = byId('start-action');
    const naalu = factionList[NAALU_FACTION][FACTION_SHORTNAME];
    const cards = gStrategy.map(([name], index) => ({name, number: index + 1, color: strategyCardColors[index]}));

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
            const rank = document.createElement('b');
            rank.textContent = number;
            card.append(rank, ' ' + cards[number - 1].name);
            if (played) {
                const state = document.createElement('small');
                state.className = 'played-label';
                state.textContent = ' · Played';
                card.append(state);
            }
            card.classList.toggle('played', Boolean(played));
            card.style.setProperty('--strategy-color', cards[number - 1].color);
            return card;
        }));
    }

    function pickCard(number) {
        const game = getGame();
        if (game.phase !== 'Strategy') return;
        const [seat] = remainingPicks(game);
        const picks = game.strategyPicks ?? [];
        if (seat === undefined || picks.some(pick => pick.card === number)) return;
        const previousTurnMs = clocks.resetTurn(game);
        game.strategyPicks = [...picks, {seat, card: number, previousTurnMs}];
        publish();
        return true;
    }

    const pickerButtons = tableDisplay ? [] : cards.map(card => {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = cardName(card.number);
        button.style.setProperty('--strategy-color', card.color);
        button.addEventListener('click', () => {
            const focused = document.activeElement === button;
            if (!pickCard(card.number)) return;
            if (focused) {
                const next = remainingPicks(game).length ? pickerButtons.find(item => !item.disabled) : startAction;
                next?.focus();
            }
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
                if (other) other.card = pick.card;
                pick.card = number;
                publish();
                byId(select.id).focus();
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
        byId(id + '-faction').replaceChildren(factionLabel(seatName(player)));
        const emblem = cue.querySelector('.cue-emblem');
        const faction = factions.get(player.faction);
        emblem.hidden = !faction;
        if (!faction) return;
        const large = tableDisplay && id === 'current';
        const src = large ? faction.emblem : faction.icon;
        if (emblem.getAttribute('src') === src) return;
        if (large) {
            emblem.style.maxWidth = '';
            emblem.onload = () => {
                emblem.style.maxWidth = Math.round(emblem.naturalWidth * 1.35) + 'px';
            };
            emblem.onerror = () => {
                emblem.onerror = null;
                faction.emblem = faction.icon;
                emblem.src = faction.icon;
            };
        }
        emblem.src = src;
    }

    function tradeGoods(game, number) {
        return game.strategyTradeGoods?.[number - 1] ?? 0;
    }

    function strategyWedge(number) {
        // Stretch a circular fan to the available TV space, keeping its labels upright.
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('viewBox', '0 0 1000 500');
        svg.setAttribute('preserveAspectRatio', 'none');
        svg.setAttribute('aria-hidden', 'true');
        const wedge = document.createElementNS(svg.namespaceURI, 'path');
        wedge.setAttribute('d', 'M 5 500 A 495 495 0 0 1 42.68 310.57 L 241.31 392.85 A 280 280 0 0 0 220 500 Z');
        wedge.setAttribute('transform', 'rotate(' + (number - 1) * 22.5 + ' 500 500)');
        svg.append(wedge);
        return svg;
    }

    function renderBoard(game, picks, reviewing) {
        const board = byId('strategy-board');
        const initiative = byId('strategy-initiative');
        board.hidden = game.phase !== 'Strategy';
        byId('seats').hidden = !board.hidden;
        initiative.hidden = !reviewing;
        if (board.hidden) return;

        board.replaceChildren(...cards.map(({number, color}) => {
            const item = document.createElement('li');
            item.style.setProperty('--strategy-color', color);
            const title = document.createElement('strong');
            const rank = document.createElement('em');
            rank.textContent = number;
            title.append(rank, ' ' + cards[number - 1].name);
            const label = document.createElement('div');
            label.style.setProperty('--angle', (number - .5) * 22.5 + 'deg');
            label.append(title);
            item.append(strategyWedge(number), label);
            const amount = tradeGoods(game, number);
            const pick = picks.find(entry => entry.card === number);
            if (pick) {
                const player = game.seats[pick.seat];
                const owner = document.createElement('span');
                const icon = document.createElement('img');
                icon.alt = '';
                icon.src = factions.get(player.faction).icon;
                owner.append(icon, factionLabel(seatName(player)));
                label.append(owner);
                item.className = 'chosen';
            }
            if (amount) {
                const goods = document.createElement('b');
                goods.textContent = (pick ? '+' : '') + amount + ' TG';
                label.append(goods);
            }
            return item;
        }));
        if (reviewing) initiative.replaceChildren(...initiativeOrder(game).map(seat => {
            const item = document.createElement('li');
            item.append(factionLabel(seatName(game.seats[seat])));
            return item;
        }));
    }

    function render(game, voters) {
        const strategy = game.phase === 'Strategy';
        const action = game.phase === 'Action';
        const pending = strategy ? remainingPicks(game) : voters;
        const reviewing = strategy && pending.length === 0;
        const picks = game.strategyPicks ?? [];
        const voting = game.phase === 'Agenda' && (tableDisplay || voters.length > 0);
        byId('phase-cues').hidden = !strategy && !action && !voting;
        const turn = byId('action-turn-number');
        turn.hidden = tableDisplay || !action;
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
        byId('current-label').textContent = game.secondaryWait ? 'Secondaries' : voting ? 'Voting' : strategy ? 'Picking' : 'Active';
        renderCue('current', game, active);
        renderCue('next', game, next);
        if (tableDisplay) return renderBoard(game, picks, reviewing);

        if (reviewing) renderInitiative(game);
        else byId('initiative-order').replaceChildren();
        if (strategy || action) {
            if (speaker.options.length !== game.seats.length ||
                game.seats.some((seat, index) => speaker.options[index]?.text !== seatName(seat))) {
                speaker.replaceChildren(...game.seats.map((seat, index) => new Option(seatName(seat), index)));
            }
            speaker.value = game.speaker ?? '';
            byId('phase-speaker-name').textContent = game.seats[game.speaker]
                ? seatName(game.seats[game.speaker]) : 'Unassigned';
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
            if (game.actionUndo) {
                delete game.actionUndo.previous.speaker;
                delete game.actionUndo.previous.speakerBeforePolitics;
            }
            game.speaker = Number(speaker.value);
            publish();
        });
        byId('undo-strategy-pick').addEventListener('click', () => {
            const game = getGame();
            if (game.phase !== 'Strategy' || !game.strategyPicks?.length) return;
            const pick = game.strategyPicks.pop();
            clocks.resetTurn(game, pick.previousTurnMs);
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
            // Commit only the final picks so undo and corrections preserve the opening balances.
            recordPhase(game);
            recapRound(game).picks = game.strategyPicks.map(({seat, card}) => ({seat, card, goods: tradeGoods(game, card)}));
            game.strategyTradeGoods = cards.map(({number}) =>
                game.strategyPicks.some(pick => pick.card === number) ? 0 : tradeGoods(game, number) + 1);
            game.initiative = initiativeOrder(game);
            game.activeSeat = game.initiative[0];
            game.actionTurnNumber = 1;
            game.passedSeats = [];
            game.playedCards = [];
            delete game.actionUndo;
            clocks.resetTurn(game);
            game.phase = 'Action';
            publish();
            byId('phase').focus();
        });
    }

    return {render, renderSeatCards, initiativeOrder, awaitingInitiative, seatName, picksFor, cardName, remainingPicks, pickCard};
}
