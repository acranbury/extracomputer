'use strict';

// The shared scoring catalog uses the host application's phase identifiers.
const PHASE_ACTION = 'Action';
const PHASE_STATUS = 'Status';
const PHASE_AGENDA = 'Agenda';

function objectiveKey(name) {
    return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

const supportName = 'Support for the Throne';

function isSupport(score) {
    return score.kind === 'other' && objectiveKey(score.source) === objectiveKey(supportName);
}

const scoreSymbols = {
    first: ['Stage I objectives', 'I'],
    second: ['Stage II objectives', 'II'],
    secret: ['Secret objectives', '<svg viewBox="0 0 32 32"><use href="#secret-symbol"/></svg>'],
    agenda: ['Agenda VP', '<svg viewBox="0 0 32 32"><path d="M1 10 16 1l15 9v3H1Zm4 5h4v10H5Zm9 0h4v10h-4Zm9 0h4v10h-4ZM2 27h28v4H2Z"/></svg>'],
    relic: ['Relic VP', '<svg viewBox="0 0 32 32"><path d="M7 3h18l7 10-16 18L0 13Zm1 4-4 6h8l4-6Zm12 6h8l-4-6h-8Zm-8 1 4 13 4-13Z" fill-rule="evenodd"/></svg>'],
    custodians: ['Custodians VP', '<img src="ti4/img/custodians.png" alt="">'],
    other: ['Other VP', '+'],
};

function scoreCategory(score) {
    if (score.kind === 'public') return score.points === 1 ? 'first' : 'second';
    if (score.kind === 'secret') return 'secret';
    if (isSupport(score)) return 'support';
    if (score.category) return score.category;
    // Older saves only recorded a free-form source for these awards.
    const name = objectiveKey(score.source);
    if (/^custodians?( token)?$/.test(name)) return 'custodians';
    if (/^agenda\b/.test(name) || agendaCatalog.some(card => objectiveKey(card.name) === name)) return 'agenda';
    if (/\brelic\b|^(the )?(shard of the throne|obsidian|crown of emphidia)$/.test(name)) return 'relic';
    return 'other';
}

function renderScoreMarks(container, scores, tableDisplay, seats, factions) {
    if (!scores.length) return;
    const groups = Map.groupBy(scores, scoreCategory);
    for (const score of groups.get('support') ?? []) {
        const giver = factions.get(seats[score.supportFrom]?.faction);
        const mark = document.createElement('span');
        mark.dataset.category = 'support';
        mark.setAttribute('role', 'img');
        mark.title = supportName + (giver ? ' from ' + giver.name : ' · Giving faction unknown');
        mark.setAttribute('aria-label', mark.title);
        if (giver) {
            const icon = new Image();
            icon.src = giver.icon;
            icon.alt = '';
            mark.append(icon);
        } else {
            // Older scores did not record the giving faction.
            mark.textContent = '+' + score.points;
        }
        container.append(mark);
    }
    for (const [key, [label, symbol]] of Object.entries(scoreSymbols)) {
        const group = groups.get(key);
        if (!group) continue;
        const count = group[0].kind === 'other' ? group.reduce((sum, s) => sum + s.points, 0) : group.length;
        const mark = document.createElement('span');
        mark.dataset.category = key;
        mark.setAttribute('role', 'img');
        mark.title = label + ' × ' + count + ' · ' + group.map(s => s.source).join(', ');
        mark.setAttribute('aria-label', mark.title);
        const icon = document.createElement('b');
        icon.innerHTML = symbol;
        mark.append(icon);
        // Keep long runs of identical symbols compact on the TV.
        if (tableDisplay && count <= 5) {
            for (let i = 1; i < count; i++) mark.append(icon.cloneNode(true));
        } else {
            mark.append(String(count));
        }
        container.append(mark);
    }
}

function validScoring(game) {
    const {objectives = [], scores = []} = game;
    if (!Array.isArray(objectives) || !Array.isArray(scores)) return false;
    const revealed = new Map();
    for (const card of objectives) {
        if (typeof card?.name !== 'string' || !card.name.trim() || ![1, 2].includes(card.points)) return false;
        const key = objectiveKey(card.name);
        if (revealed.has(key)) return false;
        revealed.set(key, card.points);
    }
    const claimed = new Set();
    const supporters = new Set();
    for (const score of scores) {
        if (game.phase === 'Setup' || !Number.isInteger(score?.seat) || !game.seats[score.seat] ||
            !Number.isInteger(score.round) || score.round < 1 || score.round > game.round ||
            !['Strategy', 'Action', 'Status', 'Agenda'].includes(score.phase) ||
            typeof score.source !== 'string' || !score.source.trim() ||
            !Number.isSafeInteger(score.points) || score.points < 1) return false;
        const key = objectiveKey(score.source);
        if (score.supportFrom !== undefined) {
            const giver = score.supportFrom;
            if (!isSupport(score) || score.points !== 1 || !Number.isInteger(giver) || !game.seats[giver] ||
                giver === score.seat || supporters.has(giver)) return false;
            supporters.add(giver);
        }
        if (score.kind === 'other') {
            if (score.category !== undefined && !['agenda', 'relic', 'custodians', 'other'].includes(score.category)) return false;
            continue;
        }
        if (score.kind === 'public') {
            if (revealed.get(key) !== score.points) return false;
        } else if (score.kind !== 'secret' || score.points !== 1) return false;
        const claim = [score.kind, score.seat, key].join('/');
        if (claimed.has(claim)) return false;
        claimed.add(claim);
    }
    return true;
}

function playerScoreChoices(game, seat, active) {
    const {phase, round, scores = []} = game;
    if (!scoringPhases.includes(phase) || (phase === PHASE_STATUS && game.statusDone?.includes('score'))) return [];
    const mine = scores.filter(score => score.seat === seat);
    const scored = (kind, source) => mine.some(score =>
        score.kind === kind && objectiveKey(score.source) === objectiveKey(source));
    const statusScored = kind => phase === PHASE_STATUS && mine.some(score =>
        score.round === round && score.phase === phase && score.kind === kind);
    const choices = [];
    if ((phase === PHASE_STATUS || (phase === PHASE_ACTION && active === seat)) && !statusScored('public')) {
        for (const {name, points} of game.objectives ?? []) {
            if (name !== game.statusReveal && !scored('public', name)) {
                choices.push({kind: 'public', source: name, points});
            }
        }
    }
    if (!statusScored('secret')) {
        for (const [source] of gSecretObj) {
            const timing = actionSecretObjectiveNames.has(source) ? PHASE_ACTION :
                agendaSecretObjectiveNames.has(source) ? PHASE_AGENDA : PHASE_STATUS;
            if (phase === timing && !scored('secret', source)) choices.push({kind: 'secret', source, points: 1});
        }
    }
    for (const [group, entries] of Object.entries(victoryPointSources)) {
        for (const [source, phases] of entries) {
            if (!phases.includes(phase)) continue;
            if (group === 'Galactic Events' && objectiveKey(game.galacticEvent ?? '') !== objectiveKey(source)) continue;
            if (source === supportName) {
                game.seats.forEach((_, supportFrom) => {
                    if (supportFrom !== seat && !scores.some(score => score.supportFrom === supportFrom)) {
                        choices.push({kind: 'other', source, points: 1, supportFrom});
                    }
                });
                continue;
            }
            const category = awardCategory(group, source);
            if (category === 'custodians' && (game.custodiansRemoved ||
                scores.some(score => scoreCategory(score) === category))) continue;
            if (group === 'Mecatol Rex' && active !== seat) continue;
            choices.push({kind: 'other', source, points: 1, category});
        }
    }
    return choices;
}

function awardCategory(group, name) {
    if (name === 'Custodians token') return 'custodians';
    return group === 'Agendas' ? 'agenda' : group === 'Relics' ? 'relic' : 'other';
}

function createScoring({tableDisplay, factions, getGame, publish, seatName}) {
    const byId = id => document.getElementById(id);
    const panel = byId('scoring');
    const reveal = byId('reveal-objective');
    const record = byId('record-score');
    const history = byId('show-history');
    const historyDialog = byId('history-dialog');
    const objectiveDialog = byId('objective-dialog');
    const objectiveName = byId('objective-name');
    const stage = byId('objective-stage');
    const scoreDialog = byId('score-dialog');
    const form = byId('score-form');
    const faction = byId('score-faction');
    const kind = byId('score-kind');
    const choice = byId('score-option');
    const revealed = byId('score-revealed');
    const source = byId('score-source');
    const points = byId('score-points');
    const support = byId('support-from');
    const error = byId('score-error');
    const remove = byId('remove-score');
    const labels = {public: 'Public', secret: 'Secret', other: 'Other', agenda: 'Agenda', relic: 'Relic', custodians: 'Custodians'};
    let editing;
    let renderedGame;

    function startingObjectivePrompt() {
        const game = getGame();
        if (game.phase !== 'Setup') return '';
        const count = game.objectives?.filter(card => card.points === 1).length ?? 0;
        return count < 2 ? 'Reveal Stage I objective ' + (count + 1) + ' of 2' : '';
    }

    function render() {
        const game = getGame();
        if (renderedGame !== game) {
            objectiveDialog.close();
            scoreDialog.close();
            if (!tableDisplay) historyDialog.close();
            renderedGame = game;
        }
        const {objectives = [], scores = []} = game;
        const setup = game.phase === 'Setup';
        if (!tableDisplay) {
            const anchor = setup ? document.querySelector('.setup-seats') : byId('status-guide');
            if (panel.nextElementSibling !== anchor) anchor.before(panel);
            const pending = game.phase === 'Status' && !game.statusReveal && !game.statusDone?.includes('reveal');
            const target = pending ? byId('status-reveal').parentElement : record;
            if (reveal.nextElementSibling !== target) target.before(reveal);
            reveal.textContent = startingObjectivePrompt() ||
                (pending ? 'Record next public objective' : 'Reveal objective');
        }
        panel.hidden = tableDisplay && !objectives.length;
        reveal.hidden = tableDisplay || (setup && !startingObjectivePrompt());
        record.hidden = tableDisplay || setup;
        history.hidden = !scores.length;
        if (!scores.length) historyDialog.close();

        byId('public-objectives').replaceChildren(...objectives.map(objective => {
            const item = document.createElement('li');
            const value = document.createElement('strong');
            value.textContent = objective.points + ' VP';
            const title = document.createElement('span');
            title.append(value, ' ' + objective.name);
            item.dataset.stage = objective.points;
            item.append(title);
            const logos = document.createElement('div');
            const scorers = scores.filter(score => score.kind === 'public' &&
                objectiveKey(score.source) === objectiveKey(objective.name));
            for (const score of scorers) {
                const seat = game.seats[score.seat];
                const marker = document.createElement('img');
                marker.src = factions.get(seat.faction).icon;
                marker.alt = marker.title = 'Scored by ' + seatName(seat);
                logos.append(marker);
            }
            if (scorers.length) item.append(logos);
            if (!tableDisplay && !scorers.length) {
                const button = document.createElement('button');
                button.type = 'button';
                button.textContent = 'Remove objective';
                button.setAttribute('aria-label', 'Remove ' + objective.name);
                button.onclick = () => {
                    if (!window.confirm('Remove “' + objective.name + '” from public objectives?')) return;
                    if (game.statusReveal === objective.name) delete game.statusReveal;
                    game.objectives = objectives.filter(entry => entry !== objective);
                    publish();
                    byId('reveal-objective').focus();
                };
                const edit = document.createElement('details');
                const summary = document.createElement('summary');
                summary.textContent = 'Edit';
                summary.setAttribute('aria-label', 'Edit ' + objective.name);
                edit.append(summary, button);
                item.append(edit);
            }
            return item;
        }));

        const totals = game.seats.map(() => 0);
        byId('score-history').replaceChildren(...scores.map(score => {
            totals[score.seat] += score.points;
            const row = document.createElement('li');
            const text = document.createElement('span');
            const name = seatName(game.seats[score.seat]);
            const giver = game.seats[score.supportFrom];
            const description = isSupport(score) ? supportName + (giver ? ' from ' + seatName(giver) : ' · Giving faction unknown') :
                labels[score.category ?? score.kind] + ' · ' + score.source;
            text.textContent = 'Round ' + score.round + ' · ' + score.phase + ' · ' + name +
                ' · ' + description + ' · ' + score.points + ' VP';
            row.append(text);
            if (!tableDisplay) {
                const edit = document.createElement('button');
                edit.type = 'button';
                edit.textContent = 'Edit';
                edit.setAttribute('aria-label', 'Edit ' + score.source + ' for ' + name);
                edit.onclick = () => openScore(score);
                row.append(edit);
                if (isSupport(score)) {
                    const giveBack = document.createElement('button');
                    giveBack.type = 'button';
                    giveBack.className = 'return-support';
                    giveBack.textContent = 'Return support';
                    giveBack.setAttribute('aria-label', 'Return ' + description + ' held by ' + name);
                    giveBack.onclick = () => removeScore(score);
                    row.append(giveBack);
                }
            }
            return row;
        }).reverse());
        return totals;
    }

    history.onclick = () => historyDialog.showModal();
    if (tableDisplay) return {render};

    for (const cancel of document.querySelectorAll('.cancel-score')) {
        cancel.onclick = () => cancel.closest('dialog').close();
    }
    function openObjective() {
        const prompt = startingObjectivePrompt();
        byId('objective-title').textContent = prompt || 'Reveal public objective';
        byId('objective-catalog').replaceChildren(...publicObjectiveCatalog
            .filter(card => !prompt || card.stage === 1)
            .map(({name}) => new Option(name, name)));
        byId('objective-form').reset();
        objectiveName.setCustomValidity('');
        stage.disabled = Boolean(prompt);
        objectiveDialog.showModal();
    }
    reveal.onclick = openObjective;

    function promptForStartingObjective() {
        if (!startingObjectivePrompt()) return false;
        openObjective();
        return true;
    }

    objectiveName.oninput = () => {
        const key = objectiveKey(objectiveName.value);
        const match = publicObjectiveCatalog.find(entry => objectiveKey(entry.name) === key);
        if (startingObjectivePrompt()) {
            if (match && match.stage !== 1) {
                objectiveName.setCustomValidity('Choose a Stage I objective.');
                return;
            }
        } else {
            stage.disabled = Boolean(match);
            if (match) stage.value = match.stage;
        }
        const duplicate = getGame().objectives?.some(entry => objectiveKey(entry.name) === key);
        objectiveName.setCustomValidity(duplicate ? 'This objective is already revealed.' : key ? '' : 'Enter a name.');
    };
    byId('objective-form').onsubmit = event => {
        event.preventDefault();
        const game = getGame();
        (game.objectives ??= []).push({name: objectiveName.value.trim(), points: Number(stage.value)});
        if (game.phase === 'Status' && !game.statusReveal) {
            game.statusReveal = objectiveName.value.trim();
            game.statusDone = (game.statusDone ?? []).filter(key => key !== 'reveal');
        }
        objectiveDialog.close();
        publish();
        promptForStartingObjective();
    };

    function scoredNames(type) {
        const game = getGame();
        return new Set((game.scores ?? [])
            .filter(score => score !== editing && score.seat === Number(faction.value) && score.kind === type)
            .map(score => objectiveKey(score.source)));
    }

    function availableObjectives() {
        const game = getGame();
        const scored = scoredNames('public');
        return (game.objectives ?? []).filter(card => !scored.has(objectiveKey(card.name)));
    }

    function showFields() {
        const custom = choice.selectedOptions[0]?.dataset.custom === 'true';
        const award = !['public', 'secret'].includes(kind.value);
        const giving = award && objectiveKey(custom ? source.value : choice.value) === objectiveKey(supportName);
        if (giving) {
            const game = getGame();
            const used = new Set((game.scores ?? []).filter(score => score !== editing).map(score => score.supportFrom));
            const previous = support.value || editing?.supportFrom;
            const options = game.seats.flatMap((seat, index) =>
                index === Number(faction.value) || used.has(index) ? [] : [new Option(seatName(seat), index)]);
            const prompt = new Option(options.length ? 'Choose a faction' : 'No support available', '');
            prompt.disabled = true;
            support.replaceChildren(prompt, ...options);
            support.value = options.some(option => option.value === String(previous)) ? previous : '';
        }
        for (const [field, visible] of [[source, custom], [revealed, kind.value === 'secret'],
            [support, giving], [points, award && !giving]]) {
            field.disabled = field.parentElement.hidden = !visible;
        }
        error.hidden = true;
    }

    function populateChoices(previous) {
        const game = getGame();
        const phase = editing?.phase ?? game.phase;
        const type = kind.value;
        const options = [];
        if (type === 'public') {
            for (const card of availableObjectives()) {
                const option = new Option(card.name + ' · ' + card.points + ' VP', card.name);
                option.dataset.points = card.points;
                options.push(option);
            }
        } else if (type === 'secret') {
            const scored = scoredNames('secret');
            for (const [name] of gSecretObj) {
                if (phase === PHASE_ACTION && !actionSecretObjectiveNames.has(name)) continue;
                if (!scored.has(objectiveKey(name))) options.push(new Option(name, name));
            }
        } else {
            for (const [group, entries] of Object.entries(victoryPointSources)) {
                const section = document.createElement('optgroup');
                section.label = group;
                for (const [name, phases] of entries) {
                    if (phase === PHASE_ACTION && !phases.includes(phase)) continue;
                    if (awardCategory(group, name) !== type) continue;
                    if (group === 'Galactic Events' && objectiveKey(game.galacticEvent ?? '') !== objectiveKey(name)) continue;
                    section.append(new Option(name, name));
                }
                if (section.childElementCount) options.push(section);
            }
        }
        choice.replaceChildren(...options);
        if (!['public', 'custodians'].includes(type)) {
            const prompt = new Option('Choose a source', '');
            prompt.disabled = true;
            choice.prepend(prompt);
            const custom = new Option('Enter another name…', 'custom');
            custom.dataset.custom = 'true';
            choice.append(custom);
            choice.value = '';
        }
        if (previous) {
            const match = Array.from(choice.options).find(option =>
                !option.dataset.custom && objectiveKey(option.value) === objectiveKey(previous));
            if (match) choice.value = match.value;
            else if (type !== 'public' && type !== 'custodians') {
                choice.value = 'custom';
                source.value = previous;
            } else choice.selectedIndex = -1;
        }
        showFields();
    }

    function openScore(score) {
        const game = getGame();
        editing = score;
        form.reset();
        support.replaceChildren();
        byId('score-title').textContent = score ? 'Correct score' : 'Score VP';
        byId('save-score').textContent = score ? 'Save changes' : 'Record score';
        remove.hidden = !score;
        faction.replaceChildren(...game.seats.map((seat, index) => new Option(seatName(seat), index)));
        faction.value = score?.seat ?? game.activeSeat ?? 0;
        kind.options[0].disabled = !availableObjectives().length;
        kind.value = score && isSupport(score) ? 'other' : score?.category ?? score?.kind ?? (kind.options[0].disabled ? 'other' : 'public');
        populateChoices(score?.source);
        revealed.checked = score?.kind === 'secret';
        points.value = score?.kind === 'other' ? score.points : 1;
        scoreDialog.showModal();
    }

    record.onclick = () => openScore();
    faction.onchange = () => {
        kind.options[0].disabled = !availableObjectives().length;
        if (kind.value === 'public' && kind.options[0].disabled) {
            kind.value = 'other';
            populateChoices();
            return;
        }
        if (kind.value === 'public' || kind.value === 'secret') {
            const previous = choice.value;
            populateChoices();
            if (previous) choice.value = previous;
        }
        showFields();
    };
    source.oninput = showFields;
    kind.onchange = () => {
        source.value = '';
        points.value = 1;
        revealed.checked = false;
        populateChoices();
    };
    choice.onchange = () => {
        revealed.checked = false;
        showFields();
    };
    scoreDialog.addEventListener('close', () => { if (!scoreDialog.open) form.reset(); });
    form.onsubmit = event => {
        event.preventDefault();
        const game = getGame();
        const award = !['public', 'secret'].includes(kind.value);
        const name = (source.disabled ? choice : source).value.trim();
        const entry = {
            seat: Number(faction.value), kind: award ? 'other' : kind.value, source: name,
            points: kind.value === 'public' ? Number(choice.selectedOptions[0].dataset.points) :
                kind.value === 'secret' ? 1 : Number(points.value),
            at: editing ? editing.at : recapTime(game),
            round: editing?.round ?? game.round, phase: editing?.phase ?? game.phase,
        };
        if (isSupport(entry)) {
            entry.source = supportName;
            entry.supportFrom = Number(support.value);
            entry.points = 1;
        } else if (award && kind.value !== 'other') entry.category = kind.value;
        const scores = [...(game.scores ?? [])];
        if (editing) scores[scores.indexOf(editing)] = entry;
        else scores.push(entry);
        if (!validScoring({...game, scores})) {
            error.hidden = false;
            error.textContent = !name ? 'Enter a source name.' : 'Check the VP or choose an objective this faction has not scored.';
            return;
        }
        game.scores = scores;
        scoreDialog.close();
        publish();
    };
    function removeScore(score) {
        const game = getGame();
        game.scores = game.scores.filter(entry => entry !== score);
        publish();
    }
    remove.onclick = () => {
        scoreDialog.close();
        removeScore(editing);
    };
    function recordPlayerScore(seat, choice) {
        const game = getGame();
        const entry = {...choice, seat, at: recapTime(game), round: game.round, phase: game.phase};
        const scores = [...(game.scores ?? []), entry];
        if (!validScoring({...game, scores})) return;
        game.scores = scores;
        publish();
    }
    return {render, recordPlayerScore, promptForStartingObjective};
}
