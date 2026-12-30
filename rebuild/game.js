'use strict';

(() => {
    const storageKey = 'extracomputer.rebuild.game';
    const remoteTV = location.pathname === '/tv';
    const params = new URLSearchParams(location.search);
    const tableDisplay = remoteTV || params.get('view') === 'table';
    const remoteAdmin = !tableDisplay && params.get('admin') === '1';
    const byId = id => document.getElementById(id);
    const setup = byId('setup');
    const draftImport = byId('draft-import');
    const draftLink = byId('draft-link');
    const importButton = byId('import-draft');
    const count = byId('seat-count');
    const vpTarget = byId('vp-target');
    const speaker = byId('speaker');
    const pok = byId('prophecy-of-kings');
    const te = byId('thunders-edge');
    const eventInput = byId('galactic-event');
    const seatControls = byId('seat-controls');
    const gameView = byId('game');
    let reviewingDraft = false;
    let draftRequest;

    const startingFactions = new Map(factionList.flatMap((entry, index) => {
        if (index >= DS_FACTION && index !== DRAHN_FACTION) return [];
        const expansion = index >= TE_FACTION ? 'thundersEdge'
            : index >= POK_FACTION ? 'prophecyOfKings' : null;
        const icon = entry[FACTION_ICON];
        // Keleres and Drahn already use the largest matching artwork available.
        const emblem = /\/(keleres|drahn)\.png$/.test(icon) ? icon : icon.replace(IMG_FOLDER, 'rebuild/emblems/');
        const shortName = entry[FACTION_SHORTNAME];
        const sheetName = shortName === 'Ral Nel' ? 'Ralnel' : shortName;
        const jpeg = index >= POK_FACTION && index < DS_FACTION && shortName !== 'Keleres';
        const portrait = index === DRAHN_FACTION ? IMG_FOLDER + 'h_Drahn.png'
            : 'rebuild/sheets/' + sheetName + (jpeg ? '.jpeg' : '.webp');
        return [[shortName, {name: entry[FACTION_NAME_EN], icon, emblem, portrait, expansion}]];
    }));
    // Both sides share a seat. Only The Firmament can be drafted or selected in setup.
    startingFactions.get('Firmament').name = 'The Firmament';
    const factions = new Map(startingFactions);
    const obsidianIcon = 'rebuild/emblems/obsidian.png';
    factions.set('Obsidian', {name: 'The Obsidian', icon: obsidianIcon, emblem: obsidianIcon,
        portrait: IMG_FOLDER + 'h_Obsidian.webp', expansion: 'thundersEdge'});

    // Local files already work offline. On secure web origins keep the app
    // and faction art available even if the host is unreachable next sitting.
    async function prepareOffline() {
        const registration = await navigator.serviceWorker.register('rebuild-offline.js', {scope: 'rebuild.html'});
        const cache = await caches.open('extracomputer:' + registration.scope);
        const assets = [...document.querySelectorAll('script[src], link[rel="stylesheet"]')]
            .map(node => node.src || node.href)
            .filter(url => new URL(url).origin === location.origin);
        const images = ['ti4/img/icon.png', 'ti4/img/bluespace.jpg', 'ti4/img/speaker.png', 'ti4/img/tg.png', 'ti4/img/custodians.png',
            ...new Set([...factions.values()].flatMap(f => [f.icon, f.emblem, f.portrait]))];
        const fonts = ['Aldrich', 'Audiowide'].map(name => 'rebuild/fonts/' + name + '-Regular.ttf');
        const missing = await Promise.all([...images, ...fonts].map(async url => await cache.match(url) ? null : url));
        await cache.addAll(['rebuild.html', ...assets, ...missing.filter(Boolean)]);
    }

    const colors = new Map(playerColorList.map(color => [
        color, color === 'hotpink' ? 'Pink' : color[0].toUpperCase() + color.slice(1),
    ]));
    // Keep the saved color names, but give dark pieces enough contrast on the table surface.
    const seatColors = {
        black: '#757982', blue: '#507aff', green: '#37b65b', purple: '#b05ad9',
        red: '#ff5050', yellow: '#ffef42', orange: '#ff972e', hotpink: '#ff61b6',
    };
    if (document.querySelector('meta[name="shared-recap"]')) {
        showSharedRecap(factions, seatColors);
        return;
    }
    const previewMap = createDraftMap(byId('preview-map'), factions, true);
    const gameMapPanel = byId('game-map');
    const gameMap = tableDisplay ? null : createDraftMap(gameMapPanel, factions);
    // Rank the closest colors in the player palette to each faction symbol.
    const factionColors = {
        Arborec: ['green', 'black'],
        Letnev: ['red', 'black'],
        Saar: ['yellow', 'green'],
        Muaat: ['orange', 'red'],
        Hacan: ['yellow', 'orange'],
        Sol: ['blue', 'yellow'],
        Creuss: ['blue', 'black'],
        L1z1x: ['red', 'black'],
        Mentak: ['yellow', 'orange'],
        Naalu: ['green', 'yellow'],
        Nekro: ['red', 'orange'],
        Sardak: ['black', 'red'],
        Jol: ['blue', 'purple'],
        Winnu: ['yellow', 'orange'],
        Xxcha: ['green', 'black'],
        Yin: ['purple', 'hotpink'],
        Yssaril: ['yellow', 'red'],
        Argent: ['orange', 'yellow'],
        Empyrean: ['purple', 'hotpink'],
        Mahact: ['yellow', 'black'],
        Naaz: ['green', 'black'],
        Nomad: ['black', 'blue'],
        Titans: ['hotpink', 'purple'],
        Vuil: ['red', 'black'],
        Keleres: ['purple', 'yellow'],
        Bastion: ['orange', 'black'],
        'Ral Nel': ['green', 'yellow'],
        Crimson: ['red', 'blue'],
        Deepwrought: ['blue', 'purple'],
        Firmament: ['purple', 'black'],
        Drahn: ['black', 'blue'],
    };

    function suggestDraftColors(seats) {
        const missing = seats.filter(seat => !seat.color);
        if (!missing.length) return;

        const available = [...colors.keys()].filter(color => !seats.some(seat => seat.color === color));
        const choices = missing.map(({faction}) => {
            const preferred = factionColors[faction] ?? [];
            return available.map(color => {
                const rank = preferred.indexOf(color);
                return {color, score: rank < 0 ? 0 : missing.length + 1 - rank};
            }).sort((a, b) => b.score - a.score);
        });
        const used = new Set();
        const assignment = [];
        let best = [];
        let bestScore = -1;

        // At most six seats draw from eight colors. Try each assignment so a
        // shared favorite can go to the faction with fewer good alternatives.
        function search(score) {
            if (assignment.length === missing.length) {
                if (score > bestScore) {
                    bestScore = score;
                    best = [...assignment];
                }
                return;
            }
            for (const choice of choices[assignment.length]) {
                if (used.has(choice.color)) continue;
                used.add(choice.color);
                assignment.push(choice.color);
                search(score + choice.score);
                assignment.pop();
                used.delete(choice.color);
            }
        }

        search(0);
        best.forEach((color, index) => { missing[index].color = color; });
    }

    function emptySeat() {
        return {name: '', faction: '', color: ''};
    }

    function newGame() {
        return {
            phase: 'Setup',
            round: 1,
            vpTarget: 10,
            speaker: null,
            expansions: {prophecyOfKings: true, thundersEdge: true},
            seats: Array.from({length: 6}, emptySeat),
        };
    }

    function showError(message) {
        const error = byId('sync-error');
        error.textContent = message;
        error.hidden = !message;
    }

    function isDraftReview(state) {
        return state.phase === 'Setup' && Boolean(state.map);
    }

    // Older Strategy saves may already have applied the Politics Speaker change.
    function restoreStrategySpeaker(state) {
        if (state.phase === 'Strategy' && state.speakerBeforePolitics !== undefined) {
            state.speaker = state.speakerBeforePolitics;
            delete state.speakerBeforePolitics;
        }
        return state;
    }

    function readGame() {
        try {
            const saved = localStorage.getItem(storageKey);
            const state = saved === null ? newGame() : JSON.parse(saved);
            // A restored draft stays private until the operator starts the game.
            return tableDisplay && isDraftReview(state) ? newGame() : restoreStrategySpeaker(state);
        } catch {
            showError('The shared game could not be loaded.');
            return newGame();
        }
    }

    let game = remoteTV || remoteAdmin ? newGame() : readGame();
    let tvResult;
    reviewingDraft = isDraftReview(game);
    const clocks = createClocks({tableDisplay, remoteAdmin, getGame: () => game, publish, storageKey, showError,
        isFinished: () => Boolean(results.current())});
    const strategyPhase = createStrategyPhase({factions, tableDisplay, getGame: () => game, publish, clocks});
    const actionPhase = createActionPhase({factions, strategy: strategyPhase, tableDisplay, getGame: () => game, publish, clocks,
        claimedSeats: () => room?.claimedSeats() ?? []});
    const agendaPhase = createAgendaPhase({tableDisplay, factions, getGame: () => game, publish, clocks, seatName: strategyPhase.seatName});
    const statusPhase = createStatusPhase({tableDisplay, getGame: () => game, publish, clocks});
    const scoring = createScoring({tableDisplay, factions, getGame: () => game, seatName: strategyPhase.seatName,
        publish: () => reviewingDraft ? scoring.render() : publish()});
    const expedition = createExpedition({tableDisplay, factions, getGame: () => game, publish, seatName: strategyPhase.seatName});
    const results = createResults({tableDisplay, factions, seatColors, seatName: strategyPhase.seatName,
        remoteResult: remoteTV ? () => tvResult : null,
        getGame: () => game, storeGame, snapshot: clocks.snapshot, refresh: renderGame, showError,
        submitResult: remoteAdmin ? result => room?.edit(result.game, {winner: result.winner, date: result.date}) : null});
    let room;
    if (!tableDisplay && !remoteAdmin) room = window.createPlayerRoom?.({
        getGame: () => game, factions, strategy: strategyPhase, action: actionPhase, agenda: agendaPhase,
        expedition, scoring, convertFirmament, applyAdminEdit,
    });
    let displayedMap;

    function storeGame(state) {
        try {
            localStorage.setItem(storageKey, JSON.stringify(state));
            showError('');
            return true;
        } catch {
            showError('The game could not be saved in this browser or shared with the Table Display.');
            return false;
        }
    }

    function publish() {
        if (reviewingDraft) return;
        // The operator can finish entering replies while paused. Advance on Resume.
        if (game.secondaryWait?.pending.length === 0 && game.clock.since !== null && actionPhase.updateWait()) return;
        recordPhase(game);
        if (remoteAdmin) return room?.edit(game);
        storeGame(game);
        room?.changed();
        byId('save-status').hidden = true;
        renderGame();
    }

    function loadAdminGame(state, result) {
        for (const dialog of document.querySelectorAll('dialog[id][open]')) dialog.close();
        game = state;
        results.clearSelection();
        if (result) results.accept({...result, game}, false);
        renderGame();
    }

    function applyAdminEdit(state, result) {
        if ((!result || game.id) && state?.id !== game.id) return false;
        if (state?.phase === 'Setup' || !Array.isArray(state?.seats) ||
            state.seats.length !== game.seats.length || !state.clock || results.current()) return false;
        if (result && (!Number.isInteger(result.winner) || !state.seats[result.winner] ||
            !Number.isSafeInteger(result.date) || state.clock.since !== null)) return false;
        if (!storeGame(state)) return false;
        const previous = game;
        game = state;
        if (result && !results.accept({...result, game})) {
            game = previous;
            storeGame(game);
            return false;
        }
        if (!result) {
            room.changed(previous);
            loadAdminGame(state);
        }
        return true;
    }

    function setOptions(select, placeholder, options, selected) {
        select.replaceChildren(new Option(placeholder, ''), ...options);
        select.value = selected;
    }

    function renderSpeakerOptions() {
        const options = game.seats.map(({name, faction}, index) => {
            const seat = 'Seat ' + (index + 1);
            const nameOrFaction = name?.trim() || factions.get(faction)?.name;
            return new Option(nameOrFaction ? seat + ' — ' + nameOrFaction : seat, index);
        });
        setOptions(speaker, 'Choose a seat', options, game.speaker ?? '');
    }

    function validateSeats() {
        for (const field of ['faction', 'color']) {
            const selections = game.seats.map(seat => seat[field]);
            selections.forEach((value, index) => {
                const duplicate = value && selections.indexOf(value) !== selections.lastIndexOf(value);
                byId(field + '-' + (index + 1)).setCustomValidity(duplicate ? 'Choose a different ' + field + ' for this seat.' : '');
            });
        }
    }

    function renderSetupSeats() {
        previewMap.updateSeats(game.seats);
        const allowedFactions = [...startingFactions].filter(([, faction]) =>
            !faction.expansion || game.expansions[faction.expansion]);
        const rows = game.seats.map((seat, index) => {
            const row = byId('seat-controls-template').content.firstElementChild.cloneNode(true);
            row.querySelector('legend').textContent = 'Seat ' + (index + 1);
            const [faction, color] = row.querySelectorAll('select');
            const name = row.querySelector('input');
            faction.id = 'faction-' + (index + 1);
            color.id = 'color-' + (index + 1);
            name.id = 'name-' + (index + 1);
            name.value = seat.name ?? '';
            setOptions(faction, 'Choose a faction', allowedFactions.map(([id, entry]) => new Option(entry.name, id)), seat.faction);
            setOptions(color, 'Choose a color', [...colors].map(([id, name]) => new Option(name, id)), seat.color);

            name.addEventListener('input', () => {
                seat.name = name.value;
                previewMap.updateSeats(game.seats);
                renderSpeakerOptions();
                publish();
            });
            faction.addEventListener('change', () => {
                seat.faction = faction.value;
                previewMap.updateSeats(game.seats);
                renderSpeakerOptions();
                validateSeats();
                publish();
            });
            color.addEventListener('change', () => {
                seat.color = color.value;
                previewMap.updateSeats(game.seats);
                validateSeats();
                publish();
            });
            const order = row.querySelector('.seat-order');
            order.hidden = !reviewingDraft;
            [...order.querySelectorAll('button')].forEach((button, direction) => {
                const destination = index + (direction === 0 ? -1 : 1);
                button.disabled = !game.seats[destination];
                button.setAttribute('aria-label', button.textContent + ' for seat ' + (index + 1));
                button.addEventListener('click', () => {
                    game.seats[index] = game.seats[destination];
                    game.seats[destination] = seat;
                    if (game.speaker === index) game.speaker = destination;
                    else if (game.speaker === destination) game.speaker = index;
                    renderSetupSeats();
                    byId('name-' + (destination + 1)).focus();
                });
            });
            return row;
        });
        seatControls.replaceChildren(...rows);
        renderSpeakerOptions();
        validateSeats();
    }

    function convertFirmament(index, undo = false) {
        const seat = game.seats[index];
        if (tableDisplay || game.phase === 'Setup' || results.current() ||
            seat?.faction !== (undo ? 'Obsidian' : 'Firmament')) return;
        seat.faction = undo ? 'Firmament' : 'Obsidian';
        // An election in progress stores choices and votes by name. Keep them together.
        const vote = game.agenda;
        if (vote?.mode === 'ElectPlayer') {
            const rename = name => isFirmamentName(name) ? strategyPhase.seatName(seat) : name;
            vote.outcomes = vote.outcomes.map(rename);
            vote.ballots = vote.ballots.map(b => b && {...b, outcome: rename(b.outcome)});
        }
        publish();
    }

    function renderGame() {
        const settingUp = game.phase === 'Setup';
        const currentResult = results.current();
        room?.update?.(settingUp || Boolean(currentResult), currentResult);
        const result = results.viewing();
        const showingResult = Boolean(result);
        setup.hidden = tableDisplay || !settingUp || showingResult;
        draftImport.hidden = setup.hidden;
        gameView.hidden = showingResult || (!tableDisplay && settingUp);
        byId('new-game').hidden = tableDisplay || remoteAdmin || settingUp || (showingResult && result !== currentResult);
        byId('download-save').disabled = Boolean(currentResult);
        if (showingResult) {
            if (tableDisplay) {
                for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close();
            }
            results.render();
            return;
        }
        const voters = game.agenda ? votingOrder(game).slice(game.agenda.ballots.length) : [];
        strategyPhase.render(game, voters);
        agendaPhase.render(game);
        actionPhase.render(game);
        statusPhase.render(game);
        const totals = scoring.render();
        results.render(totals);
        const breakthroughs = expedition.render(game);
        if (gameView.hidden) return clocks.render();

        byId('round').textContent = 'Round ' + game.round;
        byId('phase').textContent = settingUp ? 'Setup' : game.phase + ' Phase';
        byId('target').textContent = game.vpTarget === null ? '' : game.vpTarget + ' VP target';

        const showingInitiative = game.phase === 'Action' || game.phase === 'Status' ||
            (tableDisplay && strategyPhase.awaitingInitiative(game));
        const seatOrder = showingInitiative ? strategyPhase.initiativeOrder(game) : game.seats.map((_, index) => index);
        const [active] = game.phase === 'Action' ? actionTurn(game, seatOrder) : voters;
        const seats = seatOrder.map((index, rank) => {
            const seat = game.seats[index];
            const item = byId('display-seat-template').content.firstElementChild.cloneNode(true);
            if (index === active) item.setAttribute('aria-current', 'true');
            const faction = factions.get(seat.faction);
            const icon = item.querySelector('.faction-icon');
            if (faction) {
                icon.src = faction.icon;
                icon.hidden = false;
            }
            item.querySelector('.faction-name').append(factionLabel(faction?.name ?? 'Faction unassigned'));
            item.querySelector('.seat-vp').textContent = totals[index] + ' VP';
            const scores = (game.scores ?? []).filter(score => score.seat === index);
            const objectives = scores.filter(score => score.kind === 'public' || score.kind === 'secret');
            item.querySelector('.hero-unlocked').hidden = tableDisplay || !game.expansions.prophecyOfKings || objectives.length < 3;
            renderScoreMarks(item.querySelector('.score-marks'), scores, tableDisplay, game.seats, factions);
            const order = item.querySelector('.seat-rank');
            order.hidden = !showingInitiative;
            order.setAttribute('aria-label', 'Initiative position ' + (rank + 1));
            order.textContent = rank + 1;
            const details = item.querySelector('.seat-details');
            if (settingUp) details.textContent = 'Seat ' + (index + 1);
            function addDetail(className, text, tag = 'span') {
                if (!text) return;
                const detail = document.createElement(tag);
                detail.className = className;
                detail.textContent = text;
                if (details.textContent) {
                    const separator = document.createElement('span');
                    separator.className = 'seat-separator';
                    separator.textContent = ' · ';
                    details.append(separator);
                }
                details.append(detail);
                return detail;
            }
            addDetail('player-name', seat.name?.trim());
            addDetail('seat-color', colors.get(seat.color));
            if (seat.color) item.style.setProperty('--seat-color', seatColors[seat.color]);
            if (game.speaker === index) {
                if (tableDisplay) {
                    const speaker = document.createElement('strong');
                    speaker.className = 'speaker';
                    speaker.textContent = 'Speaker';
                    item.querySelector('.seat-heading').before(speaker);
                } else addDetail('speaker', 'Speaker', 'strong');
            }
            if (game.passedSeats?.includes(index)) addDetail('seat-passed', 'Passed', 'strong');
            if (breakthroughs.includes(index)) addDetail('breakthrough', 'Breakthrough', 'strong');
            if (game.phase === 'Action') {
                const total = addDetail('action-total', '00:00:00', 'time');
                total.dataset.seat = index;
                total.title = 'Total Action time';
                if (game.secondaryWait?.pending.includes(index)) total.classList.add('deciding');
            }
            strategyPhase.renderSeatCards(item.querySelector('.seat-cards'), game, index);
            if (!tableDisplay && !settingUp && ['Firmament', 'Obsidian'].includes(seat.faction)) {
                const converted = seat.faction === 'Obsidian';
                const button = document.createElement('button');
                button.type = 'button';
                button.id = 'convert-firmament';
                button.textContent = converted ? 'Undo conversion' : 'Convert to The Obsidian';
                button.onclick = () => {
                    convertFirmament(index, converted);
                    byId('convert-firmament')?.focus();
                };
                details.parentElement.append(button);
            }
            return item;
        });
        const seatList = byId('seats');
        if (tableDisplay) {
            seatList.style.setProperty('--seat-count', seats.length);
            seatList.style.setProperty('--seat-columns', seats.length === 4 ? 2 : 3);
        }
        seatList.setAttribute('aria-label', showingInitiative ? 'Action initiative order' : 'Seats in clockwise order');
        seatList.replaceChildren(...seats);
        clocks.render();
        const mapLayout = gameMap && game.map ? JSON.stringify([game.map, game.seats]) : '';
        if (gameMap && mapLayout !== displayedMap) {
            displayedMap = mapLayout;
            gameMap.render(game.map, game.seats);
            byId('open-game-map').hidden = gameMapPanel.hidden;
        }
    }

    function renderOperator() {
        count.value = game.seats.length;
        vpTarget.value = game.vpTarget;
        pok.checked = game.expansions.prophecyOfKings;
        te.checked = game.expansions.thundersEdge;
        eventInput.value = game.galacticEvent ?? '';
        eventInput.parentElement.hidden = !te.checked;
        eventInput.disabled = !te.checked;
        count.disabled = reviewingDraft;
        byId('setup-heading').textContent = reviewingDraft ? 'Review Draft Result' : 'Game setup';
        byId('discard-draft').hidden = !reviewingDraft;
        previewMap.render(reviewingDraft ? game.map : null, game.seats);
        byId('preview-map').open = reviewingDraft;
        renderSetupSeats();
    }

    function cancelImport() {
        draftRequest?.abort();
        draftRequest = null;
        importButton.disabled = false;
        byId('draft-status').textContent = '';
    }

    byId('current-label').after(byId('turn-time'));
    if (tableDisplay) {
        document.body.classList.add('table-display');
        const gameInfo = document.createElement('div');
        gameInfo.className = 'game-info';
        byId('target').before(gameInfo);
        gameInfo.append(byId('clocks'), byId('target'));
        document.title = 'Table Display | Extracomputer';
        byId('phase').setAttribute('aria-live', 'polite');
        gameMapPanel.remove();
    } else {
        byId('operator-header').hidden = remoteAdmin;
        if (remoteAdmin) {
            byId('restore-save').hidden = true;
            const playerView = byId('open-display');
            playerView.textContent = 'Player view';
            playerView.href = '/player.html' + location.hash;
            playerView.removeAttribute('target');
        }
        renderOperator();

        const menu = byId('game-menu');
        const menuSummary = menu.querySelector('summary');
        function closeGameMenu(restoreFocus) {
            if (!menu.open) return;
            menu.open = false;
            if (restoreFocus) menuSummary.focus();
        }
        document.addEventListener('click', event => {
            if (!menu.contains(event.target)) closeGameMenu(false);
        });
        document.addEventListener('focusin', event => {
            if (!menu.contains(event.target)) closeGameMenu(false);
        });
        document.addEventListener('keydown', event => {
            if (event.key === 'Escape' && menu.open) closeGameMenu(true);
        });
        menu.querySelector('.save-controls').addEventListener('click', event => {
            if (event.target.closest('button')) closeGameMenu(true);
        }, {capture: true});
        byId('open-game-map').addEventListener('click', () => {
            gameMapPanel.open = true;
            gameMapPanel.querySelector('summary').focus();
        });

        const saveFile = byId('save-file');
        const restore = byId('restore-save');
        const saveStatus = byId('save-status');
        byId('download-save').addEventListener('click', () => {
            saveStatus.hidden = true;
            portableSave.download(clocks.snapshot());
        });
        restore.addEventListener('click', () => saveFile.click());
        saveFile.addEventListener('change', async () => {
            const [file] = saveFile.files;
            if (!file) return;
            saveFile.value = '';
            restore.disabled = true;
            saveStatus.hidden = true;
            let saved;
            try {
                saved = restoreStrategySpeaker(await portableSave.read(file, factions, colors));
            } catch (error) {
                saveStatus.textContent = error.message + ' Your current game is unchanged.';
                saveStatus.hidden = false;
                saveStatus.scrollIntoView({block: 'center'});
                return;
            } finally {
                restore.disabled = false;
            }

            const description = 'Round ' + saved.round + ' · ' + saved.phase + ' · ' + saved.seats.length + ' players';
            if ((reviewingDraft || JSON.stringify(game) !== JSON.stringify(newGame())) &&
                !window.confirm('Replace the current game with this save?\n' + description)) return;

            if (!storeGame(saved)) return;
            cancelImport();
            draftLink.value = '';
            reviewingDraft = isDraftReview(saved);
            room?.stop();
            game = saved;
            results.clearSelection();
            renderOperator();
            renderGame();
            saveStatus.textContent = 'Restored ' + description + (saved.clock ? '. Clocks paused.' : '.');
            saveStatus.hidden = false;
            byId(saved.phase === 'Setup' ? 'setup-heading' : 'phase').focus();
        });

        draftImport.addEventListener('submit', async event => {
            event.preventDefault();
            cancelImport();
            const request = new AbortController();
            draftRequest = request;
            importButton.disabled = true;
            const status = byId('draft-status');
            status.textContent = 'Loading Draft Result…';
            try {
                const draft = await tidraft.load(draftLink.value, startingFactions, colors, request.signal);
                if (request.signal.aborted) return;
                suggestDraftColors(draft.seats);
                const expansions = {...game.expansions};
                for (const seat of draft.seats) {
                    const expansion = factions.get(seat.faction).expansion;
                    if (expansion) expansions[expansion] = true;
                }
                game = {...game, ...draft, expansions};
                reviewingDraft = true;
                renderOperator();
                status.textContent = 'Review the assignments and fill in any missing values before starting.';
                byId('setup-heading').focus();
            } catch (error) {
                if (!request.signal.aborted) status.textContent = error.message;
            } finally {
                if (draftRequest === request) {
                    draftRequest = null;
                    importButton.disabled = false;
                }
            }
        });
        byId('discard-draft').addEventListener('click', () => {
            cancelImport();
            reviewingDraft = false;
            game = readGame();
            if (isDraftReview(game)) {
                game = newGame();
                storeGame(game);
            }
            renderOperator();
            renderGame();
            count.focus();
        });
        count.addEventListener('change', () => {
            const seatCount = Number(count.value);
            game.seats = Array.from({length: seatCount}, (_, index) => game.seats[index] ?? emptySeat());
            if (game.speaker >= seatCount) game.speaker = null;
            renderSetupSeats();
            publish();
        });
        speaker.addEventListener('change', () => {
            game.speaker = speaker.value === '' ? null : Number(speaker.value);
            publish();
        });
        vpTarget.addEventListener('input', () => {
            game.vpTarget = vpTarget.validity.valid ? vpTarget.valueAsNumber : null;
            publish();
        });
        eventInput.addEventListener('input', () => {
            const event = eventInput.value.trim();
            if (event) game.galacticEvent = event;
            else delete game.galacticEvent;
            publish();
        });
        for (const [input, expansion] of [[pok, 'prophecyOfKings'], [te, 'thundersEdge']]) {
            input.addEventListener('change', () => {
                game.expansions[expansion] = input.checked;
                if (input === te) {
                    eventInput.parentElement.hidden = !te.checked;
                    eventInput.disabled = !te.checked;
                    if (!te.checked) {
                        delete game.galacticEvent;
                        eventInput.value = '';
                    }
                }
                if (!input.checked) {
                    for (const seat of game.seats) {
                        if (factions.get(seat.faction)?.expansion === expansion) seat.faction = '';
                    }
                }
                renderSetupSeats();
                publish();
            });
        }
        setup.addEventListener('submit', event => {
            event.preventDefault();
            if (scoring.promptForStartingObjective()) return;
            cancelImport();
            reviewingDraft = false;
            game.phase = 'Strategy';
            clocks.start(game);
            publish();
            byId('phase').focus();
        });
        byId('new-game').addEventListener('click', () => {
            if (!window.confirm('Replace the current game with a new setup?')) return;
            game = newGame();
            draftLink.value = '';
            renderOperator();
            publish();
            count.focus();
        });
    }

    if (remoteTV) {
        if (!window.connectTableDisplay) return showError('Could not load the Table Display. Reload this page.');
        window.connectTableDisplay((state, final) => {
            game = state;
            tvResult = final && {...final, game};
            renderGame();
        }, message => {
            if (message) {
                gameView.hidden = true;
                for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close();
            }
            showError(message);
        });
        return;
    }

    if (remoteAdmin) {
        if (!window.createRoomAdmin) return showError('Could not load the room sign-in. Reload this page.');
        room = window.createRoomAdmin({code: location.hash.slice(1), receive: loadAdminGame, showError});
        return;
    }

    let showingDemo = false;
    window.addEventListener('storage', event => {
        if (showingDemo) return;
        if (event.storageArea !== localStorage || (event.key !== storageKey && event.key !== null)) return;
        const saved = readGame();
        if (reviewingDraft && saved.phase === 'Setup') return;
        game = saved;
        room?.changed();
        if (!tableDisplay) {
            reviewingDraft = isDraftReview(game);
            if (game.phase !== 'Setup') {
                cancelImport();
            }
            renderOperator();
        }
        renderGame();
    });
    // Local, read-only Table design comparison.
    if (tableDisplay && params.has('variant') &&
        (location.protocol === 'file:' || ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname))) {
        const script = document.createElement('script');
        script.src = 'rebuild/table-prototype.js';
        script.onload = () => {
            const sample = startTablePrototype();
            if (params.has('demo') || (game.phase === 'Setup' && !game.seats.some(seat => seat.faction))) {
                showingDemo = params.has('demo');
                game = sample;
                renderGame();
            }
        };
        document.head.append(script);
    }
    if (!tableDisplay && location.protocol !== 'file:' && 'serviceWorker' in navigator && navigator.onLine) {
        prepareOffline().catch(() => showError('Offline files could not be updated. Keep this tab open until the connection returns.'));
    }
    clocks.recover();
    renderGame();
})();
