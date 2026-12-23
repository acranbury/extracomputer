'use strict';

function validExpedition(game) {
    const {galacticEvent, expedition} = game;
    const validSeat = seat => Number.isInteger(seat) && seat >= 0 && seat < game.seats.length;
    const validSeats = seats => Array.isArray(seats) && seats.every(validSeat) && new Set(seats).size === seats.length;
    if (galacticEvent !== undefined && (!game.expansions.thundersEdge ||
        typeof galacticEvent !== 'string' || !galacticEvent.trim())) return false;
    if (expedition === undefined) return true;
    return expedition !== null && game.expansions.thundersEdge && game.phase !== 'Setup' &&
        Array.isArray(expedition.claims) && expedition.claims.length === 6 &&
        validSeats(expedition.unlocked) &&
        expedition.claims.every(seat => seat === null || expedition.unlocked.includes(seat)) &&
        validSeats(expedition.pendingRolls) &&
        expedition.pendingRolls.every(seat => expedition.unlocked.includes(seat)) &&
        typeof expedition.fracture === 'boolean' && (!expedition.fracture || !expedition.pendingRolls.length);
}

function createExpedition({tableDisplay, factions, getGame, publish, seatName}) {
    const byId = id => document.getElementById(id);
    const button = byId('show-expedition');
    const dialog = byId('expedition-dialog');
    const claims = byId('expedition-claims');
    const costs = byId('expedition-costs').content.children;
    const unlock = byId('unlock-breakthrough');
    let rendered;

    const empty = {claims: Array(6).fill(null), unlocked: [], pendingRolls: [], fracture: false};
    const editable = !tableDisplay;
    button.onclick = () => dialog.showModal();

    function update(apply) {
        const game = getGame();
        if (!editable || !game.expansions.thundersEdge || game.phase === 'Setup') return;
        const state = game.expedition ??= structuredClone(empty);
        apply(state);
        publish();
    }

    function gain(state, seat) {
        if (state.unlocked.includes(seat)) return;
        state.unlocked.push(seat);
        if (!state.fracture) state.pendingRolls.push(seat);
    }

    if (!tableDisplay) {
        byId('breakthrough-form').onsubmit = event => {
            event.preventDefault();
            if (unlock.value !== '') update(state => gain(state, Number(unlock.value)));
        };
        byId('fracture-miss').onclick = () => update(state => state.pendingRolls.shift());
        byId('fracture-enters').onclick = () => update(state => {
            state.fracture = true;
            state.pendingRolls = [];
        });
    }

    const owner = byId('expedition-owner');
    const claimant = byId('expedition-claimant');
    owner.hidden = tableDisplay;
    claimant.hidden = editable;
    let selected = 0;

    function selectSlice(index) {
        selected = index;
        const game = getGame();
        const seat = game.expedition?.claims[index];
        Array.from(claims.children).forEach((slice, i) => slice.setAttribute('aria-pressed', i === index));
        byId('expedition-cost').textContent = costs[index].dataset.cost;
        owner.value = seat ?? '';
        claimant.textContent = seat == null ? 'Unclaimed' : seatName(game.seats[seat]);
    }

    for (const [index, cost] of Array.from(costs).entries()) {
        const slice = document.createElement('button');
        slice.type = 'button';
        slice.style.setProperty('--angle', index * 60 + 'deg');
        slice.onclick = () => selectSlice(index);
        slice.append(cost.cloneNode(true), document.createElement('span'));
        claims.append(slice);
    }
    function assign(index, seat) {
        update(state => {
            state.claimOrder ??= [];
            if (seat === null) state.claimOrder = state.claimOrder.filter(slice => slice !== index);
            else if (state.claims[index] === null) state.claimOrder.push(index);
            state.claims[index] = seat;
            if (seat !== null) gain(state, seat);
        });
    }
    owner.onchange = () => assign(selected, owner.value === '' ? null : Number(owner.value));

    function available(game) {
        if (!game.expansions.thundersEdge || game.phase !== 'Action') return [];
        return Array.from(costs, (cost, index) => ({index, cost: cost.dataset.cost}))
            .filter(({index}) => game.expedition?.claims[index] == null);
    }

    function render(game) {
        const event = byId('galactic-event-display');
        event.hidden = !game.galacticEvent;
        event.textContent = game.galacticEvent ? 'Galactic Event · ' + game.galacticEvent : '';
        button.hidden = game.phase === 'Setup' || !game.expansions.thundersEdge;
        if (button.hidden) {
            dialog.close();
            return empty.unlocked;
        }
        const state = game.expedition ?? empty;
        button.textContent = state.pendingRolls.length ? 'Expedition · Fracture roll pending' : 'Expedition';
        const key = JSON.stringify([game.seats, state]);
        if (key === rendered) return state.unlocked;
        rendered = key;
        const options = game.seats.map((seat, i) => new Option(seatName(seat), i));
        owner.replaceChildren(new Option('Unclaimed', ''), ...options.map(option => option.cloneNode(true)));
        state.claims.forEach((seat, index) => {
            const slice = claims.children[index];
            const marker = slice.querySelector('span');
            const player = game.seats[seat];
            slice.title = costs[index].dataset.cost + ' · ' + (player ? seatName(player) : 'Unclaimed');
            slice.setAttribute('aria-label', slice.title);
            marker.replaceChildren();
            if (player) {
                const icon = document.createElement('img');
                icon.alt = '';
                icon.src = factions.get(player.faction).icon;
                marker.append(icon);
            }
        });
        selectSlice(selected);

        const eligible = options.filter(option => !state.unlocked.includes(Number(option.value)));
        byId('breakthrough-form').hidden = !editable || !eligible.length;
        unlock.replaceChildren(new Option('Choose faction', ''), ...eligible);
        const pendingSeat = state.pendingRolls[0];
        byId('fracture-status').textContent = state.fracture ? 'The Fracture is in play.' :
            pendingSeat === undefined ? 'The Fracture is out.' :
            seatName(game.seats[pendingSeat]) + ' gained a Breakthrough. Roll a die. A 1 or 10 brings The Fracture into play.';
        byId('fracture-controls').hidden = !editable || pendingSeat === undefined;
        return state.unlocked;
    }

    return {render, available, assign};
}
