'use strict';

(() => {
    const storageKey = 'extracomputer.rebuild.game';
    const tableDisplay = new URLSearchParams(location.search).get('view') === 'table';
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
    const seatControls = byId('seat-controls');
    const gameView = byId('game');
    let reviewingDraft = false;
    let draftRequest;

    const factions = new Map(factionList.flatMap((entry, index) => {
        if (index >= DS_FACTION && index !== DRAHN_FACTION) return [];
        const expansion = index >= TE_FACTION ? 'thundersEdge'
            : index >= POK_FACTION ? 'prophecyOfKings' : null;
        return [[entry[FACTION_SHORTNAME], {name: entry[FACTION_NAME_EN], icon: entry[FACTION_ICON], expansion}]];
    }));
    // Local files already work offline. On secure web origins keep the app
    // and faction art available even if the host is unreachable next sitting.
    async function prepareOffline() {
        const registration = await navigator.serviceWorker.register('rebuild-offline.js', {scope: 'rebuild.html'});
        const cache = await caches.open('extracomputer:' + registration.scope);
        const assets = [...document.querySelectorAll('script[src], link[rel="stylesheet"]')]
            .map(node => node.src || node.href)
            .filter(url => new URL(url).origin === location.origin);
        const images = ['ti4/img/icon.png', 'ti4/img/bluespace.jpg', ...Array.from(factions.values(), f => f.icon)];
        const missing = await Promise.all(images.map(async url => await cache.match(url) ? null : url));
        await cache.addAll(['rebuild.html', ...assets, ...missing.filter(Boolean)]);
    }

    const colors = new Map(playerColorList.map(color => [
        color, color === 'hotpink' ? 'Pink' : color[0].toUpperCase() + color.slice(1),
    ]));
    const previewMap = createDraftMap(byId('preview-map'), factions, true);
    const gameMapPanel = byId('game-map');
    const gameMap = createDraftMap(gameMapPanel, factions);
    const wideDisplay = tableDisplay ? matchMedia('(min-width: 70rem) and (min-aspect-ratio: 3/2)') : null;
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

    function readGame() {
        try {
            const saved = localStorage.getItem(storageKey);
            const state = saved === null ? newGame() : JSON.parse(saved);
            // A restored draft stays private until the operator starts the game.
            return tableDisplay && isDraftReview(state) ? newGame() : state;
        } catch {
            showError('The shared game could not be loaded.');
            return newGame();
        }
    }

    let game = readGame();
    reviewingDraft = isDraftReview(game);
    const clocks = createClocks({tableDisplay, getGame: () => game, publish, storageKey, showError});
    const strategyPhase = createStrategyPhase({factions, tableDisplay, getGame: () => game, publish, clocks});
    const actionPhase = createActionPhase({strategy: strategyPhase, tableDisplay, getGame: () => game, publish, clocks});
    const agendaPhase = createAgendaPhase({tableDisplay, getGame: () => game, publish, clocks, seatName: strategyPhase.seatName});
    const statusPhase = createStatusPhase({tableDisplay, getGame: () => game, publish, clocks});
    const scoring = createScoring({tableDisplay, getGame: () => game, seatName: strategyPhase.seatName,
        publish: () => reviewingDraft ? scoring.render() : publish()});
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
        storeGame(game);
        byId('save-status').hidden = true;
        renderGame();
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
        const allowedFactions = [...factions].filter(([, faction]) =>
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

    function renderGame() {
        const settingUp = game.phase === 'Setup';
        setup.hidden = tableDisplay || !settingUp;
        draftImport.hidden = setup.hidden;
        gameView.hidden = !tableDisplay && settingUp;
        byId('new-game').hidden = tableDisplay || settingUp;
        const voters = game.agenda ? votingOrder(game).slice(game.agenda.ballots.length) : [];
        strategyPhase.render(game, voters);
        agendaPhase.render(game);
        actionPhase.render(game);
        statusPhase.render(game);
        clocks.render();
        const totals = scoring.render();
        if (gameView.hidden) return;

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
            item.querySelector('.faction-name').textContent = faction?.name ?? 'Faction unassigned';
            item.querySelector('.seat-vp').textContent = totals[index] + ' VP';
            const order = item.querySelector('.seat-rank');
            order.hidden = !showingInitiative;
            order.textContent = rank + 1;
            const details = item.querySelector('.seat-details');
            details.textContent = [
                settingUp ? 'Seat ' + (index + 1) : null,
                seat.name?.trim(),
                colors.get(seat.color),
            ].filter(Boolean).join(' · ');
            if (seat.color) item.style.setProperty('--seat-color', seat.color);
            if (game.speaker === index) {
                const marker = document.createElement('strong');
                marker.className = 'speaker';
                marker.textContent = 'Speaker';
                details.append(' · ', marker);
            }
            if (game.passedSeats?.includes(index)) {
                const marker = document.createElement('strong');
                marker.className = 'seat-passed';
                marker.textContent = 'Passed';
                details.append(' · ', marker);
            }
            strategyPhase.renderSeatCards(item.querySelector('.seat-cards'), game, index);
            return item;
        });
        const seatList = byId('seats');
        if (tableDisplay) {
            seatList.style.setProperty('--seat-count', seats.length);
            seatList.style.setProperty('--seat-columns', seats.length === 4 ? 2 : 3);
        }
        seatList.setAttribute('aria-label', showingInitiative ? 'Action initiative order' : 'Seats in clockwise order');
        seatList.replaceChildren(...seats);
        const mapLayout = game.map ? JSON.stringify([game.map, game.seats]) : '';
        if (mapLayout !== displayedMap) {
            displayedMap = mapLayout;
            gameMap.render(game.map, game.seats);
        }
    }

    function renderOperator() {
        count.value = game.seats.length;
        vpTarget.value = game.vpTarget;
        pok.checked = game.expansions.prophecyOfKings;
        te.checked = game.expansions.thundersEdge;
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

    if (tableDisplay) {
        document.body.classList.add('table-display');
        document.title = 'Table Display | Extracomputer';
        byId('phase').setAttribute('aria-live', 'polite');
        const mapInspector = gameMapPanel.querySelector('.map-inspector');
        mapInspector.tabIndex = 0;
        mapInspector.setAttribute('role', 'region');
        mapInspector.setAttribute('aria-label', 'Selected map system');
        document.body.classList.toggle('wide-display', wideDisplay.matches);
        wideDisplay.addEventListener('change', event => {
            document.body.classList.toggle('wide-display', event.matches);
        });
    } else {
        byId('operator-header').hidden = false;
        renderOperator();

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
                saved = await portableSave.read(file, factions, colors);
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
            game = saved;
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
                const draft = await tidraft.load(draftLink.value, factions, colors, request.signal);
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
        for (const [input, expansion] of [[pok, 'prophecyOfKings'], [te, 'thundersEdge']]) {
            input.addEventListener('change', () => {
                game.expansions[expansion] = input.checked;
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

    let showingDemo = false;
    window.addEventListener('storage', event => {
        if (showingDemo) return;
        if (event.storageArea !== localStorage || (event.key !== storageKey && event.key !== null)) return;
        const saved = readGame();
        if (reviewingDraft && saved.phase === 'Setup') return;
        game = saved;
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
    const params = new URLSearchParams(location.search);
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
