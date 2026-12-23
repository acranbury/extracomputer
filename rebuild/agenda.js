'use strict';

// Ballots follow clockwise seating, starting after the Speaker. A null entry
// is an abstention. Only voters who have finished have an entry.
function votingOrder(game, speaker = game.agenda?.speaker ?? game.speaker) {
    return game.seats.map((_, i) => (speaker + 1 + i) % game.seats.length);
}

function tallyAgenda(agenda) {
    const totals = new Map(agenda.outcomes.map(name => [name, 0]));
    for (const ballot of agenda.ballots) {
        if (ballot) totals.set(ballot.outcome, totals.get(ballot.outcome) + ballot.votes);
    }
    const high = agenda.outcomes.reduce((max, name) => Math.max(max, totals.get(name)), 0);
    return {totals, leaders: agenda.outcomes.filter(name => totals.get(name) === high)};
}

function validOutcomes(options, mode) {
    // An election can have just one eligible target. Factions can still abstain.
    const minimum = ['ElectLaw', 'ElectPlanet', 'ElectObj'].includes(mode) ? 1 : 2;
    return Array.isArray(options) && options.length >= minimum &&
        options.every(name => typeof name === 'string' && name.trim()) &&
        new Set(options.map(name => name.trim().toLowerCase())).size === options.length;
}

function agendaPlanetOptions(game, restriction) {
    const tiles = game.map?.flatMap(tile => tile.seat === undefined ? [tile.label.toLowerCase().split('@')[0]] :
        factionMapHomes[game.seats[tile.seat].faction] ?? []);
    const onMap = tiles && new Set([...laterMapPlanets, ...tiles.flatMap(id => mapTilePlanets[id] ?? []),
        ...(tiles.includes('96a') || tiles.includes('96') ? mapTilePlanets['96b'] : [])]);
    return gPlanet.filter(([name, trait]) => {
        if (name === 'Creus Gate' || (onMap && !onMap.has(name))) return false;
        if (restriction === 'non-home') return trait !== 'homeworld' && name !== 'Mecatol Rex';
        return !restriction || trait.split(' ').includes(restriction);
    }).map(([name]) => name).sort((a, b) => a.localeCompare(b));
}

function validAgendas(game) {
    const count = game.seats.length;
    function validVote(vote) {
        return typeof vote?.name === 'string' && vote.name.trim() &&
            Number.isInteger(vote.speaker) && Boolean(game.seats[vote.speaker]) &&
            Number.isInteger(vote.round) && vote.round >= 1 && vote.round <= game.round &&
            validOutcomes(vote.outcomes, vote.mode) && Array.isArray(vote.ballots) && vote.ballots.length <= count &&
            vote.ballots.every(ballot => ballot === null || (vote.outcomes.includes(ballot.outcome) &&
                Number.isSafeInteger(ballot.votes) && ballot.votes > 0));
    }
    if (game.agenda !== undefined && (game.phase !== 'Agenda' || !validVote(game.agenda) ||
        game.agenda.round !== game.round || game.agenda.speaker !== game.speaker || game.agenda.ruling !== undefined)) return false;
    const {agendas: records = []} = game;
    return Array.isArray(records) && records.every(vote => {
        if (!validVote(vote) || vote.ballots.length !== count || !vote.outcomes.includes(vote.ruling?.outcome)) return false;
        const {leaders} = tallyAgenda(vote);
        return vote.ruling.tieBreak === (leaders.length > 1 && leaders.includes(vote.ruling.outcome));
    }) && lawRecord(records) !== null;
}

function createAgendaPhase({tableDisplay, factions, getGame, seatName, publish, clocks}) {
    const byId = id => document.getElementById(id);
    const panel = byId('agenda-panel');
    const draw = byId('agenda-draw');
    const name = byId('agenda-name');
    const mode = byId('agenda-mode');
    const options = byId('agenda-options');
    const drawMessage = byId('agenda-draw-message');
    const ballot = byId('agenda-ballot');
    const outcome = byId('ballot-outcome');
    const votes = byId('ballot-votes');
    const cancel = byId('cancel-ballot');
    const ruling = byId('agenda-ruling');
    const winner = byId('agenda-winner');
    const finish = byId('finish-agenda');
    const enact = byId('enact-law');
    const repeal = byId('repeal-law');
    const reference = createLawReference({seatName, factions, tableDisplay});
    const result = byId('agenda-result');
    const cards = new Map(agendaCatalog.filter(card => card.set !== 'Twilight’s Fall')
        .map(card => [objectiveKey(card.name), card]));
    const findCard = name => cards.get(objectiveKey(name));
    let editing = null;
    let current;
    let renderedBallots;

    function defaultEnact(agenda) {
        const card = findCard(agenda.name);
        enact.checked = card?.type === 'Law' && (card.mode !== 'ForAgainst' || winner.value === 'For');
    }

    function setBallot(index) {
        editing = index;
        const game = getGame();
        const agenda = game.agenda;
        const voter = votingOrder(game)[index ?? agenda.ballots.length];
        const previous = index === null ? null : agenda.ballots[index];
        ballot.hidden = voter === undefined;
        ruling.hidden = !ballot.hidden;
        if (ballot.hidden) return;
        const faction = seatName(game.seats[voter]);
        byId('ballot-label').textContent = (editing === null ? 'Outcome for ' : 'Correct ballot for ') + faction;
        byId('cast-votes').textContent = editing === null ? 'Record votes' : 'Save correction';
        cancel.hidden = editing === null;
        outcome.replaceChildren(new Option('Choose outcome', ''), ...agenda.outcomes.map(option => new Option(option, option)));
        outcome.value = previous?.outcome ?? '';
        votes.value = previous?.votes ?? '';
    }

    function render(game) {
        reference.render(game);
        panel.hidden = game.phase !== 'Agenda';
        if (panel.hidden) {
            current = undefined;
            renderedBallots = undefined;
            return;
        }
        const agenda = game.agenda;
        const changed = agenda?.ballots !== renderedBallots;
        const past = (game.agendas ?? []).filter(item => item.round === game.round);
        const shown = agenda ?? past.at(-1);
        const count = past.length + (agenda ? 1 : 0);
        byId('agenda-heading').textContent = shown ? 'Agenda ' + count + ' · ' + shown.name : 'Draw the first agenda';
        const tally = byId('agenda-tally');
        tally.replaceChildren();
        result.hidden = true;
        if (shown) {
            const {totals, leaders} = tallyAgenda(shown);
            for (const [option, total] of totals) {
                if (shown.mode === 'ElectPlanet' && total === 0 && option !== shown.ruling?.outcome) continue;
                const item = document.createElement('li');
                const value = document.createElement('b');
                value.textContent = total;
                item.append(option + ' ', value);
                tally.append(item);
            }
            if (shown.ballots.length === game.seats.length) {
                result.hidden = false;
                if (shown.ruling) {
                    result.textContent = (shown.ruling.tieBreak ? 'Speaker tie-break confirmed' : 'Confirmed') +
                        ' · ' + shown.ruling.outcome;
                } else {
                    const tied = leaders.length > 1;
                    result.textContent = tied ? 'Speaker tie-break · ' + seatName(game.seats[shown.speaker]) +
                        (leaders.length === shown.outcomes.length && shown.mode === 'ElectPlanet' ?
                            ' chooses an eligible planet' : ' chooses between ' + leaders.join(' / ')) : 'Leading · ' + leaders[0];
                    if (!tableDisplay && changed) {
                        winner.replaceChildren(new Option('Choose outcome', ''), ...shown.outcomes.map(option => new Option(option, option)));
                        winner.value = tied ? '' : leaders[0];
                        const {active} = lawRecord(game.agendas ?? []);
                        defaultEnact(shown);
                        repeal.parentElement.hidden = !active.size;
                        const labels = lawLabels(active);
                        repeal.replaceChildren(new Option('None', ''), ...Array.from(active.keys(), (id, index) =>
                            new Option(labels[index], id)));
                    }
                }
            }
        }
        if (tableDisplay) return;

        if (game !== current) {
            draw.reset();
            name.setCustomValidity('');
            mode.disabled = false;
            updateMode();
            editing = null;
            current = game;
        }
        renderedBallots = agenda?.ballots;
        draw.hidden = Boolean(agenda);
        byId('agenda-name-label').textContent = past.length ? 'Next agenda drawn' : 'Agenda drawn';
        finish.hidden = !past.length;
        finish.textContent = 'Finish Agenda · Start round ' + (game.round + 1);
        byId('start-vote').textContent = past.length ? 'Start next vote' : 'Start voting';
        byId('ballot-review').hidden = !agenda?.ballots.length;
        const entries = byId('agenda-ballots');
        entries.replaceChildren();
        if (!agenda) {
            ballot.hidden = ruling.hidden = true;
            return;
        }
        const order = votingOrder(game);
        if (changed) setBallot(null);
        for (const [index, entry] of agenda.ballots.entries()) {
            const edit = document.createElement('button');
            edit.type = 'button';
            const faction = seatName(game.seats[order[index]]);
            edit.textContent = faction + (entry ? ' → ' + entry.outcome + ' · ' + entry.votes : ' · Abstained');
            edit.setAttribute('aria-label', 'Edit ballot for ' + faction);
            edit.onclick = () => {
                setBallot(index);
                outcome.focus();
            };
            entries.append(edit);
        }
    }

    function updateMode() {
        options.disabled = options.parentElement.hidden = mode.value !== 'custom';
        options.setCustomValidity('');
        drawMessage.hidden = mode.value !== 'ElectPlanet';
        drawMessage.textContent = mode.value === 'ElectPlanet' ? 'Record votes only for planets controlled by a player that meet the card’s requirements.' : '';
    }

    if (tableDisplay) {
        byId('phase-cues').prepend(panel);
        return {render, record};
    }
    byId('agenda-controls').hidden = false;
    byId('agenda-catalog').replaceChildren(...Array.from(cards.values(), ({name}) => new Option(name, name)));
    name.oninput = () => {
        name.setCustomValidity(name.value.trim() ? '' : 'Enter the agenda name.');
        const card = findCard(name.value);
        if (card) mode.value = card.mode === 'Covert' ? '' : card.mode;
        else if (mode.disabled || !mode.value) mode.value = 'ForAgainst';
        mode.disabled = Boolean(card && card.mode !== 'Covert');
        updateMode();
    };
    mode.onchange = updateMode;
    options.oninput = () => options.setCustomValidity('');
    draw.onsubmit = event => {
        event.preventDefault();
        const game = getGame();
        if (game.phase !== 'Agenda' || game.agenda) return;
        const card = findCard(name.value);
        const method = card && card.mode !== 'Covert' ? card.mode : mode.value;
        let outcomes;
        switch (method) {
            case 'ForAgainst': outcomes = ['For', 'Against']; break;
            case 'ElectPlayer': outcomes = game.seats.map(seatName); break;
            case 'ElectStrategy': outcomes = gStrategy.map(([label]) => label); break;
            case 'ElectLaw': outcomes = lawLabels(lawRecord(game.agendas ?? []).active, true); break;
            case 'ElectPlanet': outcomes = agendaPlanetOptions(game, card?.restriction); break;
            case 'ElectObj': outcomes = [...new Map((game.scores ?? []).filter(score => score.kind === 'secret')
                .map(score => [objectiveKey(score.source), score.source])).values()]; break;
            case 'custom': outcomes = options.value.split('\n').map(line => line.trim()).filter(Boolean); break;
        }
        if (!validOutcomes(outcomes, method)) {
            if (method === 'custom') {
                options.setCustomValidity('Enter at least two different outcomes, one per line.');
                options.reportValidity();
            } else {
                drawMessage.textContent = {ElectLaw: 'There are no active laws.', ElectObj: 'There are no scored secret objectives.',
                    ElectPlanet: 'There are no matching planets on the recorded map.'}[method] ?? 'There are no eligible voting outcomes.';
                drawMessage.hidden = false;
            }
            return;
        }
        game.agenda = {round: game.round, speaker: game.speaker, name: card?.name ?? name.value.trim(), mode: method, outcomes, ballots: []};
        draw.reset();
        mode.disabled = false;
        updateMode();
        publish();
        outcome.focus();
    };

    function record(entry, remote = false) {
        if (remote) editing = null;
        const game = getGame();
        const agenda = game.agenda;
        if (!agenda || (editing === null && agenda.ballots.length === game.seats.length)) return;
        const ballots = [...agenda.ballots];
        ballots[editing ?? ballots.length] = entry;
        agenda.ballots = ballots;
        publish();
        if (!remote) (ballot.hidden ? winner : outcome).focus();
    }

    ballot.onsubmit = event => {
        event.preventDefault();
        record({outcome: outcome.value, votes: votes.valueAsNumber});
    };
    byId('abstain').onclick = () => record(null);
    cancel.onclick = () => setBallot(null);
    winner.onchange = () => defaultEnact(getGame().agenda);
    ruling.onsubmit = event => {
        event.preventDefault();
        const game = getGame();
        const agenda = game.agenda;
        if (!agenda || editing !== null || agenda.ballots.length !== game.seats.length) return;
        const {leaders} = tallyAgenda(agenda);
        const tieBreak = leaders.length > 1 && leaders.includes(winner.value);
        const decision = {
            outcome: winner.value, tieBreak, enacted: enact.checked,
            repeal: repeal.value ? Number(repeal.value) : null,
        };
        (game.agendas ??= []).push({...agenda, ruling: decision});
        delete game.agenda;
        publish();
        name.focus();
    };
    finish.onclick = () => {
        const game = getGame();
        if (game.phase !== 'Agenda' || game.agenda || game.agendas?.at(-1)?.round !== game.round) return;
        game.phase = 'Strategy';
        advanceRound(game);
        clocks.resetTurn(game);
        publish();
        byId('phase').focus();
    };
    return {render, record};
}
