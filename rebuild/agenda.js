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
    // An election can have just one active law. Factions can still abstain.
    return Array.isArray(options) && options.length >= (mode === 'ElectLaw' ? 1 : 2) &&
        options.every(name => typeof name === 'string' && name.trim()) &&
        new Set(options.map(name => name.trim().toLowerCase())).size === options.length;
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

function createAgendaPhase({tableDisplay, getGame, seatName, publish, clocks}) {
    const byId = id => document.getElementById(id);
    const panel = byId('agenda-panel');
    const draw = byId('agenda-draw');
    const name = byId('agenda-name');
    const mode = byId('agenda-mode');
    const options = byId('agenda-options');
    const ballot = byId('agenda-ballot');
    const outcome = byId('ballot-outcome');
    const votes = byId('ballot-votes');
    const cancel = byId('cancel-ballot');
    const ruling = byId('agenda-ruling');
    const winner = byId('agenda-winner');
    const finish = byId('finish-agenda');
    const enact = byId('enact-law');
    const repeal = byId('repeal-law');
    const reference = createLawReference(seatName);
    const result = byId('agenda-result');
    let editing = null;
    let current;
    let renderedBallots;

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
                        ' chooses between ' + leaders.join(' / ') : 'Leading · ' + leaders[0];
                    if (!tableDisplay && changed) {
                        winner.replaceChildren(new Option('Choose outcome', ''), ...shown.outcomes.map(option => new Option(option, option)));
                        winner.value = tied ? '' : leaders[0];
                        const {active} = lawRecord(game.agendas ?? []);
                        enact.checked = false;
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
            updateMode();
            editing = null;
            current = game;
        }
        renderedBallots = agenda?.ballots;
        draw.hidden = Boolean(agenda);
        if (!agenda) mode.querySelector('[value="ElectLaw"]').disabled = lawRecord(game.agendas ?? []).active.size === 0;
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
    }

    if (tableDisplay) {
        byId('phase-cues').prepend(panel);
        return {render};
    }
    byId('agenda-controls').hidden = false;
    const cards = agendaCatalog.filter(card => card.set !== 'Twilight’s Fall');
    byId('agenda-catalog').replaceChildren(...cards.map(card => new Option(card.type, card.name)));
    name.oninput = () => {
        name.setCustomValidity(name.value.trim() ? '' : 'Enter the agenda name.');
        const card = cards.find(item => item.name.toLowerCase() === name.value.trim().toLowerCase());
        if (!card) return;
        mode.value = [...mode.options].some(option => option.value === card.mode && !option.disabled) ? card.mode : 'custom';
        updateMode();
    };
    mode.onchange = updateMode;
    options.oninput = () => options.setCustomValidity('');
    draw.onsubmit = event => {
        event.preventDefault();
        const game = getGame();
        if (game.phase !== 'Agenda' || game.agenda) return;
        const outcomes = {
            ForAgainst: ['For', 'Against'],
            ElectPlayer: game.seats.map(seatName),
            ElectStrategy: gStrategy.map(([label]) => label),
            ElectLaw: lawLabels(lawRecord(game.agendas ?? []).active, true),
            custom: options.value.split('\n').map(line => line.trim()).filter(Boolean),
        }[mode.value];
        if (!validOutcomes(outcomes, mode.value)) {
            options.setCustomValidity('Enter at least two different outcomes, one per line.');
            options.reportValidity();
            return;
        }
        game.agenda = {round: game.round, speaker: game.speaker, name: name.value.trim(), mode: mode.value, outcomes, ballots: []};
        draw.reset();
        updateMode();
        publish();
        outcome.focus();
    };

    function record(entry) {
        const game = getGame();
        const agenda = game.agenda;
        if (!agenda || (editing === null && agenda.ballots.length === game.seats.length)) return;
        const ballots = [...agenda.ballots];
        ballots[editing ?? ballots.length] = entry;
        agenda.ballots = ballots;
        publish();
        (ballot.hidden ? winner : outcome).focus();
    }

    ballot.onsubmit = event => {
        event.preventDefault();
        record({outcome: outcome.value, votes: votes.valueAsNumber});
    };
    byId('abstain').onclick = () => record(null);
    cancel.onclick = () => setBallot(null);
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
        game.round++;
        clocks.resetTurn(game);
        publish();
        byId('phase').focus();
    };
    return {render};
}
