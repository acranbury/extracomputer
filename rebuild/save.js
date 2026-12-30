'use strict';

const portableSave = (() => {
    const format = 'extracomputer-rebuild';
    const version = 1;
    const integer = (value, min, max = Number.MAX_SAFE_INTEGER) =>
        Number.isSafeInteger(value) && value >= min && value <= max;
    const distinct = list => new Set(list).size === list.length;
    const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);

    function validMap(map, count) {
        if (!Array.isArray(map) || map.length > 61) return false;
        const homes = [];
        const positions = [];
        for (const tile of map) {
            if (!record(tile)) return false;
            const {x, y, seat, label} = tile;
            if (!integer(x, -4, 4) || !integer(y, -4, 4) || Math.abs(x + y) > 4 ||
                typeof label !== 'string' || (label && !/^[a-z0-9-]+(@(0|60|120|180|240|300))?$/i.test(label))) return false;
            positions.push(x + ',' + y);
            if (seat !== undefined) {
                if (!integer(seat, 0, count - 1) || label) return false;
                homes.push(seat);
            }
        }
        return homes.length === count && distinct(homes) && distinct(positions);
    }

    function validGame(game, factions, colors) {
        if (!record(game) || !Array.isArray(game.seats)) return false;
        const {phase, seats, expansions, clock, strategyPicks = [], initiative, actionUndo} = game;
        const count = seats.length;
        const seatIndex = index => integer(index, 0, count - 1);
        const setup = phase === 'Setup';
        if (!['Setup', 'Strategy', 'Action', 'Status', 'Agenda'].includes(phase) || !integer(count, 4, 6) ||
            !integer(game.round, 1) || !(seatIndex(game.speaker) || (setup && game.speaker === null)) ||
            !(integer(game.vpTarget, 1, 20) || (setup && game.vpTarget === null)) ||
            typeof expansions?.prophecyOfKings !== 'boolean' || typeof expansions.thundersEdge !== 'boolean') return false;

        if (seats.some(s => s?.faction === 'Obsidian') &&
            (setup || seats.some(s => s?.faction === 'Firmament'))) return false;
        for (const seat of seats) {
            if (!record(seat) || typeof seat.name !== 'string') return false;
            const faction = factions.get(seat.faction);
            if (!(setup && seat.faction === '') && (!faction || (faction.expansion && !expansions[faction.expansion]))) return false;
            if (!colors.has(seat.color) && !(setup && seat.color === '')) return false;
        }
        if (!setup && (!distinct(seats.map(s => s.faction)) || !distinct(seats.map(s => s.color)))) return false;
        if (!validScoring(game) || !validStatus(game) || !validAgendas(game) || !validExpedition(game) || !validResultTracking(game) || !validRecap(game)) return false;
        if (game.map !== undefined && !validMap(game.map, count)) return false;
        if (game.speakerBeforePolitics !== undefined && !seatIndex(game.speakerBeforePolitics)) return false;
        if (!setup && (!record(clock) || clock.since !== null || !integer(clock.gameMs, 0) ||
            !integer(clock.turnMs, 0, clock.gameMs))) return false;

        const wait = game.secondaryWait;
        if (wait !== undefined && (phase !== 'Action' || !record(wait) || typeof wait.passing !== 'boolean' ||
            !Array.isArray(wait.pending) || !distinct(wait.pending) || !wait.pending.every(seatIndex) ||
            wait.pending.includes(game.activeSeat))) return false;

        const goods = game.strategyTradeGoods;
        if (goods !== undefined && (!Array.isArray(goods) || goods.length !== 8 ||
            !goods.every(amount => integer(amount, 0, game.round)))) return false;

        const handSize = count === 4 ? 2 : 1;
        const hands = Array(count).fill(0);
        const cards = new Set();
        if (!Array.isArray(strategyPicks)) return false;
        for (const pick of strategyPicks) {
            if (!seatIndex(pick?.seat) || !integer(pick.card, 1, 8) || cards.has(pick.card) ||
                ++hands[pick.seat] > handSize ||
                (pick.previousTurnMs !== undefined && !integer(pick.previousTurnMs, 0, clock?.gameMs))) return false;
            cards.add(pick.card);
        }
        const complete = cards.size === count * handSize;
        const validOrder = order => Array.isArray(order) && order.length === count && distinct(order) && order.every(seatIndex);
        if (initiative !== undefined && (!complete || !validOrder(initiative))) return false;
        if (phase === 'Agenda') {
            return !cards.size && !actionUndo && game.activeSeat === undefined && game.passedSeats === undefined && game.playedCards === undefined;
        }
        if (setup || phase === 'Strategy') {
            return (!setup || (clock === undefined && !cards.size)) && !actionUndo &&
                game.passedSeats === undefined && game.playedCards === undefined;
        }

        function validAction(state) {
            const {passedSeats, playedCards, activeSeat} = state;
            if (!validOrder(state.initiative) || !integer(state.actionTurnNumber, 1) ||
                !Array.isArray(passedSeats) || !distinct(passedSeats) || !passedSeats.every(seatIndex) ||
                !Array.isArray(playedCards) || !distinct(playedCards) || !playedCards.every(card => cards.has(card))) return false;
            return state.phase === 'Status' ? passedSeats.length === count && activeSeat === null :
                state.phase === 'Action' && seatIndex(activeSeat) && !passedSeats.includes(activeSeat);
        }

        if (!complete || !validAction(game)) return false;
        if (actionUndo === undefined) return true;
        // A restored undo must itself lead to a playable Action turn.
        return actionUndo?.round === game.round && typeof actionUndo.label === 'string' &&
            (actionUndo.turnMs === undefined || integer(actionUndo.turnMs, 0, clock.gameMs)) &&
            record(actionUndo.previous) && (actionUndo.previous.phase ?? phase) === 'Action' &&
            (actionUndo.previous.speaker === undefined || seatIndex(actionUndo.previous.speaker)) &&
            (actionUndo.previous.speakerBeforePolitics == null || seatIndex(actionUndo.previous.speakerBeforePolitics)) &&
            validAction({...game, ...actionUndo.previous});
    }

    async function read(file, factions, colors) {
        let save;
        try {
            save = JSON.parse(await file.text());
        } catch {
            throw new Error('Cannot read this file. Choose an Extracomputer JSON save.');
        }
        if (save?.format !== format || save.version !== version) {
            throw new Error('Unsupported save format or version. Choose a version 1 Extracomputer rebuild save.');
        }
        if (!validGame(save.game, factions, colors)) {
            throw new Error('This save contains incomplete or invalid game data.');
        }
        // The portable file includes accrued time. The original room owns the live prompts.
        delete save.game.secondaryWait;
        return save.game;
    }

    function download(game) {
        const data = JSON.stringify({format, version, game});
        const link = document.createElement('a');
        link.href = URL.createObjectURL(new Blob([data], {type: 'application/json'}));
        link.download = 'extracomputer-round-' + game.round + '-' + game.phase.toLowerCase() + '.json';
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    }

    return {read, download};
})();
