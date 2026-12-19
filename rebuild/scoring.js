'use strict';

function objectiveKey(name) {
    return name.trim().replace(/\s+/g, ' ').toLowerCase();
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
    for (const score of scores) {
        if (game.phase === 'Setup' || !Number.isInteger(score?.seat) || !game.seats[score.seat] ||
            !Number.isInteger(score.round) || score.round < 1 || score.round > game.round ||
            !['Strategy', 'Action', 'Status', 'Agenda'].includes(score.phase) ||
            typeof score.source !== 'string' || !score.source.trim() ||
            !Number.isSafeInteger(score.points) || score.points < 1) return false;
        const key = objectiveKey(score.source);
        if (score.kind === 'other') continue;
        if (score.kind === 'public') {
            if (revealed.get(key) !== score.points) return false;
        } else if (score.kind !== 'secret' || score.points !== 1) return false;
        const claim = [score.kind, score.seat, key].join('/');
        if (claimed.has(claim)) return false;
        claimed.add(claim);
    }
    return true;
}

function createScoring({tableDisplay, getGame, publish, seatName}) {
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
    const card = byId('score-public');
    const secret = byId('score-secret');
    const revealed = byId('score-revealed');
    const source = byId('score-source');
    const points = byId('score-points');
    const error = byId('score-error');
    const remove = byId('remove-score');
    const labels = {public: 'Public', secret: 'Secret', other: 'Other'};
    let editing;
    let renderedGame;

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
            reveal.textContent = pending ? 'Record next public objective' : 'Reveal objective';
        }
        panel.hidden = tableDisplay && !objectives.length && !scores.length;
        reveal.hidden = tableDisplay;
        record.hidden = tableDisplay || setup;
        history.hidden = !scores.length;
        if (!scores.length) historyDialog.close();

        byId('public-objectives').replaceChildren(...objectives.map(objective => {
            const item = document.createElement('li');
            const value = document.createElement('strong');
            value.textContent = objective.points + ' VP';
            item.append(value, ' ' + objective.name);
            if (!tableDisplay && !scores.some(score => score.kind === 'public' && objectiveKey(score.source) === objectiveKey(objective.name))) {
                const button = document.createElement('button');
                button.type = 'button';
                button.textContent = '×';
                button.setAttribute('aria-label', 'Remove ' + objective.name);
                button.onclick = () => {
                    if (game.statusReveal === objective.name) delete game.statusReveal;
                    game.objectives = objectives.filter(entry => entry !== objective);
                    publish();
                };
                item.append(button);
            }
            return item;
        }));

        const totals = game.seats.map(() => 0);
        byId('score-history').replaceChildren(...scores.map(score => {
            totals[score.seat] += score.points;
            const row = document.createElement('li');
            const text = document.createElement('span');
            const name = seatName(game.seats[score.seat]);
            text.textContent = 'Round ' + score.round + ' · ' + score.phase + ' · ' + name +
                ' · ' + labels[score.kind] + ' · ' + score.source + ' · ' + score.points + ' VP';
            row.append(text);
            if (!tableDisplay) {
                const edit = document.createElement('button');
                edit.type = 'button';
                edit.textContent = 'Edit';
                edit.setAttribute('aria-label', 'Edit ' + score.source + ' for ' + name);
                edit.onclick = () => openScore(score);
                row.append(edit);
            }
            return row;
        }).reverse());
        return totals;
    }

    history.onclick = () => historyDialog.showModal();
    if (tableDisplay) return {render};

    byId('objective-catalog').replaceChildren(...publicObjectiveCatalog.map(({name, stage}) =>
        new Option(stage + ' VP', name)));
    byId('secret-catalog').replaceChildren(...gSecretObj.map(([name]) => new Option(name, name)));
    for (const cancel of document.querySelectorAll('.cancel-score')) {
        cancel.onclick = () => cancel.closest('dialog').close();
    }
    reveal.onclick = () => {
        byId('objective-form').reset();
        objectiveName.setCustomValidity('');
        stage.disabled = false;
        objectiveDialog.showModal();
    };
    objectiveName.oninput = () => {
        const key = objectiveKey(objectiveName.value);
        const match = publicObjectiveCatalog.find(entry => objectiveKey(entry.name) === key);
        stage.disabled = Boolean(match);
        if (match) stage.value = match.stage;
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
    };

    function showFields() {
        for (const [type, fields] of [['public', [card]], ['secret', [secret, revealed]], ['other', [source, points]]]) {
            for (const field of fields) {
                field.disabled = field.parentElement.hidden = kind.value !== type;
            }
        }
        error.hidden = true;
    }

    function openScore(score) {
        const game = getGame();
        editing = score;
        form.reset();
        byId('score-title').textContent = score ? 'Correct score' : 'Score VP';
        byId('save-score').textContent = score ? 'Save changes' : 'Record score';
        remove.hidden = !score;
        faction.replaceChildren(...game.seats.map((seat, index) => new Option(seatName(seat), index)));
        faction.value = score?.seat ?? game.activeSeat ?? '';
        const objectives = game.objectives ?? [];
        card.replaceChildren(...objectives.map(entry => new Option(entry.name + ' · ' + entry.points + ' VP', entry.name)));
        kind.options[0].disabled = !objectives.length;
        kind.value = score?.kind ?? (objectives.length ? 'public' : 'other');
        if (score?.kind === 'public') card.value = score.source;
        if (score?.kind === 'secret') {
            secret.value = score.source;
            revealed.checked = true;
        }
        if (score?.kind === 'other') {
            source.value = score.source;
            points.value = score.points;
        }
        showFields();
        scoreDialog.showModal();
    }

    record.onclick = () => openScore();
    kind.onchange = showFields;
    scoreDialog.addEventListener('close', () => { if (!scoreDialog.open) form.reset(); });
    form.onsubmit = event => {
        event.preventDefault();
        const game = getGame();
        const name = {public: card, secret, other: source}[kind.value].value.trim();
        const entry = {
            seat: Number(faction.value), kind: kind.value, source: name,
            points: kind.value === 'public' ? game.objectives[card.selectedIndex].points :
                kind.value === 'secret' ? 1 : Number(points.value),
            round: editing?.round ?? game.round, phase: editing?.phase ?? game.phase,
        };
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
    remove.onclick = () => {
        const game = getGame();
        game.scores = game.scores.filter(score => score !== editing);
        scoreDialog.close();
        publish();
    };
    return {render};
}
