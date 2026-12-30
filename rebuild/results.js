'use strict';

function advanceRound(game) {
    (game.roundSpeakers ??= []).push(game.speaker);
    game.round++;
}

function validResultTracking(game) {
    const {id, roundSpeakers, actionTiming, actionUndo} = game;
    const validTiming = list => Array.isArray(list) && list.length === game.seats.length &&
        list.every(entry => Number.isSafeInteger(entry?.turns) && entry.turns >= 0 &&
            Number.isSafeInteger(entry.ms) && entry.ms >= 0 && entry.ms <= game.clock?.gameMs);
    return (id === undefined || (typeof id === 'string' && /^[a-z0-9-]+$/.test(id))) &&
        (roundSpeakers === undefined || (Array.isArray(roundSpeakers) && roundSpeakers.length < game.round &&
            roundSpeakers.every(seat => Number.isInteger(seat) && Boolean(game.seats[seat])))) &&
        (actionTiming === undefined || validTiming(actionTiming)) &&
        (actionUndo?.previous?.actionTiming == null || validTiming(actionUndo.previous.actionTiming));
}

function resultStats(game) {
    const stats = game.seats.map(() => ({vp: 0, sources: new Map(), speaker: 0, ballots: 0, votes: 0, wins: 0}));
    for (const score of game.scores ?? []) {
        const faction = stats[score.seat];
        const name = score.source;
        faction.vp += score.points;
        faction.sources.set(name, (faction.sources.get(name) ?? 0) + score.points);
    }
    for (const seat of [...(game.roundSpeakers ?? []), game.speaker]) stats[seat].speaker++;
    for (const agenda of game.agendas ?? []) {
        const order = votingOrder(game, agenda.speaker);
        agenda.ballots.forEach((ballot, index) => {
            if (!ballot) return;
            const faction = stats[order[index]];
            faction.ballots++;
            faction.votes += ballot.votes;
            if (ballot.outcome === agenda.ruling.outcome) faction.wins++;
        });
    }
    return stats;
}

function downloadResultJSON(name, data) {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], {type: 'application/json'}));
    link.download = name + '.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

async function showSharedRecap(factions, seatColors) {
    const main = document.querySelector('main');
    const splash = document.getElementById('winner-splash');
    const message = document.createElement('p');
    message.textContent = 'Loading game recap…';
    main.replaceChildren(message, splash);
    document.body.replaceChildren(main);
    try {
        const response = await fetch(location.pathname.replace(/\/$/, '') + '/result');
        if (!response.ok) throw new Error();
        const result = await response.json();
        const renderer = createResultRenderer({factions, seatColors,
            seatName: seat => factions.get(seat.faction).name, isCurrent: () => false});
        renderer.show(result);
        document.getElementById('download-winner-image').onclick = () => renderer.download(result);
        document.getElementById('correct-saved-result').remove();
        document.getElementById('back-to-game').remove();
        document.getElementById('download-result').remove();
        message.remove();
        splash.hidden = false;
    } catch {
        message.textContent = 'Could not load this game recap. Check the link and reload.';
    }
}

function createResultRenderer({factions, seatColors, seatName, isCurrent, showError}) {
    const byId = id => document.getElementById(id);
    const recap = createRecap({factions, seatColors, isCurrent, showError});
    function node(tag, value) {
        const element = document.createElement(tag);
        element.textContent = value;
        return element;
    }

    function displayName(seat) {
        const player = seat.name.trim();
        return player ? seatName(seat) + ' · ' + player : seatName(seat);
    }

    function resultView(result) {
        const {game, winner, vp} = result;
        const stats = resultStats(game);
        const rows = game.seats.map((seat, index) => ({
            seat, index, name: displayName(seat), vp: vp?.[index] ?? stats[index].vp,
        })).sort((a, b) => b.vp - a.vp);
        return {
            title: seatName(game.seats[winner]) + ' wins',
            time: game.round + (game.round === 1 ? ' round' : ' rounds') + ' · ' + formatPlayTime(game.clock.gameMs) + ' play time',
            rows, stats,
        };
    }

    function show(result) {
        if (!result) return recap(null);
        const {title, time, rows, stats} = resultView(result);
        const recapPlayers = recap(result, stats);
        const faction = factions.get(result.game.seats[result.winner].faction);
        const portrait = byId('winner-portrait');
        portrait.onerror = () => {
            portrait.onerror = null;
            portrait.src = faction.emblem;
        };
        portrait.src = faction.portrait;
        byId('winner-title').textContent = title;
        byId('winner-time').textContent = time;
        byId('final-standings').replaceChildren(...rows.map(({seat, name, vp, index}) => {
            const row = document.createElement('li');
            const icon = new Image(32, 32);
            icon.src = factions.get(seat.faction).icon;
            icon.alt = '';
            row.append(icon, node('span', name), node('strong', vp + ' VP'));
            if (index === result.winner) row.setAttribute('data-winner', '');
            return row;
        }));
        byId('result-faction-stats').replaceChildren(...rows.map(({index, name, vp}) => {
            const entry = stats[index];
            const timing = result.game.actionTiming?.[index];
            const section = document.createElement('section');
            const sources = document.createElement('ul');
            const difference = vp - entry.vp;
            sources.replaceChildren(...Array.from(entry.sources, ([source, points]) => node('li', source + ' · ' + points + ' VP')));
            if (difference) sources.append(node('li', 'Result correction · ' + (difference > 0 ? '+' : '') + difference + ' VP'));
            section.append(
                node('h3', name + ' · ' + vp + ' VP'),
                sources,
                node('p', timing?.turns ? 'Action turns · ' + timing.turns + ' · Total ' + formatPlayTime(timing.ms) +
                    ' · Average ' + formatPlayTime(timing.ms / timing.turns) : timing?.ms ? 'Secondary decisions · ' + formatPlayTime(timing.ms) :
                        'No timed Action turns recorded'),
                node('p', 'Rounds as Speaker · ' + entry.speaker + ' · Ballots cast · ' + entry.ballots +
                    ' · Votes cast · ' + entry.votes + ' · Agenda Wins · ' + entry.wins),
            );
            const timeline = recapPlayers[index].milestones.filter(m => m.at != null);
            if (timeline.length) section.append(node('p', 'Scoring times · ' +
                timeline.map(m => m.vp + ' VP at ' + formatPlayTime(m.at)).join(' · ')));
            return section;
        }));
    }

    function download(result) {
        const {title, time, rows} = resultView(result);
        downloadWinnerImage(title, time, rows);
    }

    return {show, download, resultView};
}

function createResults({tableDisplay, remoteResult, factions, seatColors, seatName, getGame, storeGame, snapshot, refresh,
    showError, submitResult}) {
    const key = 'extracomputer.rebuild.history';
    const byId = id => document.getElementById(id);
    const confirmDialog = byId('winner-dialog');
    const historyDialog = byId('game-history');
    const editDialog = byId('correct-result');
    const finish = byId('confirm-game-result');
    const targetStatus = byId('winner-target-status');
    const splash = byId('winner-splash');
    const renderer = createResultRenderer({factions, seatColors, seatName,
        isCurrent: result => !remoteResult && result.game.id === getGame().id, showError});
    const {resultView} = renderer;
    let history = remoteResult ? [] : read();
    let selected;
    let shown;
    let total;
    const archive = window.createArchive?.({tableDisplay, read, save, viewing, openResult});
    function openResult(result) {
        selected = result.game.id === getGame().id ? undefined : result.game.id;
        historyDialog.close();
        refresh();
        byId('winner-title').focus();
    }

    function read() {
        try {
            const records = JSON.parse(localStorage.getItem(key) ?? '[]');
            return Array.isArray(records) ? records : [];
        } catch {
            return [];
        }
    }

    function save(records) {
        try {
            localStorage.setItem(key, JSON.stringify(records));
            history = records;
            showError('');
        } catch {
            showError('Game History could not be saved.');
            return false;
        }
        refresh();
        return true;
    }

    function current() {
        if (remoteResult) return remoteResult();
        return history.find(result => result.game.id === getGame().id);
    }

    function accept(result, share = true) {
        history = read();
        if (history.some(record => record.game.id === result.game.id)) return true;
        const entry = archive && share ? {...result, archive: {pending: true}} : result;
        if (!save([entry, ...history])) return false;
        if (share) archive?.sync();
        return true;
    }

    function viewing() {
        return history.find(result => result.game.id === selected) ?? current();
    }

    function node(tag, value) {
        const element = document.createElement(tag);
        element.textContent = value;
        return element;
    }

    function choices(game) {
        return game.seats.map((seat, i) => new Option(seatName(seat), i));
    }

    function render(totals) {
        total = totals;
        const result = viewing();
        const game = getGame();
        finish.hidden = tableDisplay || Boolean(result) || game.phase === 'Setup' ||
            !totals?.some(vp => vp >= game.vpTarget);
        const prompt = finish.hidden ? '' : game.vpTarget + ' VP target reached.';
        if (targetStatus.textContent !== prompt) targetStatus.textContent = prompt;
        splash.hidden = !result;
        byId('back-to-game').hidden = selected === undefined || result === current();
        if (result === shown) return;
        shown = result;
        archive?.render(result);
        if (!result) {
            renderer.show(null);
            editDialog.close();
            byId('result-stats').open = false;
            return;
        }

        byId('correct-saved-result').hidden = tableDisplay;
        renderer.show(result);
    }

    byId('download-winner-image').onclick = () => renderer.download(viewing());
    byId('download-result').onclick = () => {
        const {game, date, winner, vp} = viewing();
        downloadResultJSON('extracomputer-result-' + game.id, {format: 'extracomputer-result', version: 1,
            result: {game, date, winner, vp}});
    };

    if (!tableDisplay) {
        const winner = byId('winner-seat');
        finish.onclick = () => {
            const game = getGame();
            winner.replaceChildren(new Option('Choose faction', ''), ...choices(game));
            const leaders = total.map((vp, index) => vp >= game.vpTarget ? index : null).filter(index => index !== null);
            winner.value = leaders.length === 1 ? leaders[0] : '';
            confirmDialog.showModal();
        };
        byId('winner-form').onsubmit = event => {
            event.preventDefault();
            const game = getGame();
            history = read();
            if (current() || finish.hidden || winner.value === '') return;
            if (!game.id) {
                game.id = crypto.randomUUID?.() ?? Date.now() + '-' + Math.random().toString(36).slice(2);
                if (!submitResult && !storeGame(game)) {
                    delete game.id;
                    return;
                }
            }
            const result = {game: snapshot(), winner: Number(winner.value), date: Date.now()};
            if (submitResult) {
                submitResult(result);
                confirmDialog.close();
                return;
            }
            if (!accept(result)) {
                confirmDialog.close();
                return;
            }
            game.clock = result.game.clock;
            storeGame(game);
            confirmDialog.close();
            byId('winner-title').focus();
        };

        byId('show-game-history').onclick = () => {
            history = read();
            const list = byId('game-history-list');
            byId('empty-game-history').hidden = history.length > 0;
            list.replaceChildren(...history.map(result => {
                const row = document.createElement('li');
                const button = node('button', new Date(result.date).toLocaleString() + ' · ' + resultView(result).title);
                button.onclick = () => openResult(result);
                row.append(button);
                return row;
            }));
            historyDialog.showModal();
        };
        byId('back-to-game').onclick = () => {
            clearSelection();
            refresh();
            byId('show-game-history').focus();
        };
        byId('correct-saved-result').onclick = () => {
            const result = viewing();
            const {rows} = resultView(result);
            const selector = byId('correct-winner');
            selector.replaceChildren(...choices(result.game));
            selector.value = result.winner;
            byId('correct-vp').replaceChildren(...rows.map(({name, vp, index}) => {
                const label = node('label', name + ' · Final VP ');
                const input = document.createElement('input');
                input.type = 'number';
                input.min = 0;
                input.step = 1;
                input.required = true;
                input.value = vp;
                input.name = 'vp-' + index;
                label.append(input);
                return label;
            }));
            editDialog.showModal();
        };
        byId('correct-result-form').onsubmit = event => {
            event.preventDefault();
            const result = viewing();
            const form = new FormData(event.currentTarget);
            const vp = result.game.seats.map((_, i) => Number(form.get('vp-' + i)));
            if (vp.some(value => !Number.isSafeInteger(value) || value < 0)) return;
            const updated = {...result, winner: Number(byId('correct-winner').value), vp};
            history = read();
            if (archive) updated.archive = {...result.archive, pending: true};
            if (save(history.map(record => record.game.id === result.game.id ? updated : record))) archive?.sync();
            editDialog.close();
        };
    }

    if (!remoteResult) window.addEventListener('storage', event => {
        if (event.storageArea !== localStorage || (event.key !== key && event.key !== null)) return;
        history = read();
        refresh();
    });
    function clearSelection() {
        selected = undefined;
    }

    return {current, viewing, render, clearSelection, accept};
}

function downloadWinnerImage(title, time, rows) {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    context.font = 'bold 36px sans-serif';
    const titleWidth = context.measureText(title).width;
    context.font = '22px sans-serif';
    const rowWidth = Math.max(...rows.map(row => context.measureText(row.name + '    ' + row.vp + ' VP').width));
    canvas.width = Math.ceil(Math.max(600, titleWidth + 64, rowWidth + 90));
    canvas.height = 148 + rows.length * 48;
    context.fillStyle = '#091326';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = '#f3e8cc';
    context.font = 'bold 36px sans-serif';
    context.fillText(title, 32, 58);
    context.font = '22px sans-serif';
    context.fillText(time, 32, 96);
    rows.forEach(({name, vp}, index) => {
        const y = 142 + index * 48;
        context.textAlign = 'left';
        context.fillText(name, 32, y);
        context.textAlign = 'right';
        context.fillText(vp + ' VP', canvas.width - 32, y);
    });
    canvas.toBlob(blob => {
        if (!blob) return;
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = 'extracomputer-winner.png';
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    }, 'image/png');
}
