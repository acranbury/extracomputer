// Run with Node 22+ and Chromium using a disposable profile and --remote-debugging-port=9222.
// Usage: node tests/rebuild-setup-browser.mjs [debugger port] [rebuild page URL] [--live-tidraft]
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';
import { completedDraft } from './tidraft-fixtures.mjs';

const args = process.argv.slice(2).filter(arg => arg !== '--live-tidraft');
const liveTIdraft = process.argv.includes('--live-tidraft');
const debuggerUrl = 'http://127.0.0.1:' + (args[0] ?? 9222);
const appUrl = args[1] ?? new URL('../rebuild.html', import.meta.url).href;
const displayUrl = new URL(appUrl);
displayUrl.searchParams.set('view', 'table');

async function waitFor(check, description) {
    for (let attempt = 0; attempt < 100; attempt++) {
        const value = await check();
        if (value) return value;
        await delay(50);
    }
    assert.fail('Timed out waiting for ' + description);
}

async function connect(target) {
    const socket = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
        socket.onopen = resolve;
        socket.onerror = reject;
    });
    let id = 0;
    const pending = new Map();
    const events = new Map();
    const errors = [];
    socket.onmessage = ({data}) => {
        const message = JSON.parse(data);
        if (message.method === 'Runtime.exceptionThrown') {
            errors.push(message.params.exceptionDetails.text);
        }
        if (events.has(message.method)) {
            events.get(message.method)(message.params);
            events.delete(message.method);
        }
        const request = pending.get(message.id);
        if (!request) return;
        pending.delete(message.id);
        if (message.error) request.reject(new Error(message.error.message));
        else request.resolve(message.result);
    };
    function send(method, params = {}) {
        return new Promise((resolve, reject) => {
            pending.set(++id, {resolve, reject});
            socket.send(JSON.stringify({id, method, params}));
        });
    }
    async function run(expression) {
        const {result, exceptionDetails} = await send('Runtime.evaluate', {expression, returnByValue: true, userGesture: true});
        if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
        return result.value;
    }
    const nextEvent = method => new Promise(resolve => events.set(method, resolve));
    return {run, send, nextEvent, errors, close: () => socket.close()};
}

function choose(selector, text) {
    return `{
        const select = document.querySelector(${JSON.stringify(selector)});
        const option = [...select.options].find(option => option.textContent === ${JSON.stringify(text)});
        if (!option) throw new Error('Option missing: ' + ${JSON.stringify(text)});
        select.value = option.value;
        select.dispatchEvent(new Event('change', {bubbles: true}));
    }`;
}

function enter(selector, value) {
    return `{
        const input = document.querySelector(${JSON.stringify(selector)});
        input.value = ${JSON.stringify(value)};
        input.dispatchEvent(new Event('input', {bubbles: true}));
    }`;
}

const browser = await connect(await (await fetch(debuggerUrl + '/json/version')).json());
const {browserContextId} = await browser.send('Target.createBrowserContext');
let operator;
let display;
try {
    const {targetId} = await browser.send('Target.createTarget', {url: 'about:blank', browserContextId});
    const targets = async () => (await (await fetch(debuggerUrl + '/json/list')).json());
    operator = await connect((await targets()).find(page => page.id === targetId));
    await operator.send('Runtime.enable');
    await operator.send('Page.navigate', {url: appUrl});
    await waitFor(() => operator.run('document.querySelector("#setup")?.hidden === false'), 'operator setup');
    await operator.run('document.querySelector("#open-display").click()');
    const displayTarget = await waitFor(async () => (await targets()).find(page => page.url === displayUrl.href),
        'a separate Table Display');
    display = await connect(displayTarget);
    await display.send('Runtime.enable');
    await display.send('Emulation.setDeviceMetricsOverride', {
        width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false,
    });
    await waitFor(() => display.run('document.title === "Table Display | Extracomputer"'), 'Table Display title');
    assert.equal(await display.run('document.querySelector("#setup").hidden'), true);

    const factions = ['Arborec', 'Federation of Sol', 'Argent Flight', 'Last Bastion',
        'The Nomad', 'The Ral Nel Consortium'];
    const colors = ['Red', 'Blue', 'Green', 'Purple', 'Yellow', 'Pink'];
    const readSeats = `[...document.querySelectorAll('#seats li')].map(seat => ({
        faction: seat.querySelector('.faction-name').textContent,
        details: seat.querySelector('.seat-details').textContent,
    }))`;
    const readCards = `[...document.querySelectorAll('#seats li')].map(seat =>
        [...seat.querySelectorAll('.seat-cards span')].map(card => card.textContent))`;
    const readInitiative = `[...document.querySelectorAll('#initiative-order li > span:first-child')]
        .map(seat => seat.textContent.split(' · ')[0])`;
    const readCues = `['current', 'next'].map(cue =>
        document.querySelector('#' + cue + '-cue')?.hidden === false ?
            document.querySelector('#' + cue + '-faction').textContent : null)`;
    const readTurn = 'document.querySelector("#action-turn-number").textContent';
    const displaySize = (width, height) => display.send('Emulation.setDeviceMetricsOverride', {
        width, height, deviceScaleFactor: 1, mobile: false,
    });
    const readWideLayout = `(() => {
        const bounds = selector => document.querySelector(selector).getBoundingClientRect();
        const seats = [...document.querySelectorAll('#seats li')].map(seat => seat.getBoundingClientRect());
        const game = bounds('#game');
        const map = document.querySelector('#game-map');
        const current = bounds('#current-cue');
        return {
            layout: seats.every(seat => Math.abs(seat.top - seats[0].top) < 1) ? 'row' :
                seats.every((seat, i) => i < 3 ? seat.right <= current.left : seat.left >= current.right)
                    ? 'council' : 'stacked',
            fullWidth: Math.abs(seats[0].left - game.left) < 1 && Math.abs(seats.at(-1).right - game.right) < 1,
            fits: document.documentElement.scrollWidth <= innerWidth && bounds('#seats').bottom <= innerHeight,
            iconVisible: bounds('#current-cue .cue-emblem').width > 0,
            mapAlongside: !map.hidden && map.open && bounds('#game-map .map-board').left >= current.right &&
                bounds('#game-map .map-board').bottom <= bounds('#seats').top,
        };
    })()`;
    const click = selector => operator.run(`document.querySelector(${JSON.stringify(selector)}).click()`);
    const waitForCues = (active, next) => waitFor(async () => isDeepStrictEqual(await display.run(readCues), [active, next]),
        'the Action cue for ' + active + ' followed by ' + next);
    const reopenDisplay = async () => {
        await display.send('Page.navigate', {url: 'about:blank'});
        await waitFor(() => display.run('location.href === "about:blank"'), 'blank page');
        await display.send('Page.navigate', {url: displayUrl.href});
    };
    const readTotals = `[...document.querySelectorAll('#seats .seat-vp')].map(node => node.textContent)`;
    const readHistory = `[...document.querySelectorAll('#score-history span')].map(node => node.textContent)`;
    const readObjectives = `[...document.querySelectorAll('#public-objectives li')].map(node =>
        node.textContent.replace(/×$/, ''))`;
    async function revealObjective(name) {
        await click('#reveal-objective');
        await operator.run(enter('#objective-name', name));
        await click('#objective-form button[type=submit]');
        await waitFor(async () => (await display.run(readObjectives)).some(text => text.includes(name)), 'revealed ' + name);
    }

    async function testScoring() {
        assert.deepEqual(await display.run(readTotals), Array(4).fill('0 VP'));
        await click('#record-score');
        await click('#save-score');
        await waitFor(async () => (await display.run(readTotals))[0] === '1 VP', 'public objective score');
        await click('#record-score');
        await click('#save-score');
        assert.equal(await operator.run('document.querySelector("#score-error").hidden'), false);
        await operator.run(choose('#score-kind', 'Scored and revealed secret'));
        await operator.run(enter('#score-secret', 'Become a Martyr'));
        await click('#save-score');
        assert.equal(await operator.run('document.querySelector("#score-dialog").open'), true);
        assert.equal((await display.run(readHistory)).length, 1);
        assert.equal((await operator.run(readHistory)).length, 1);
        await click('#score-revealed');
        await click('#save-score');
        await waitFor(async () => (await display.run(readTotals))[0] === '2 VP', 'revealed secret scored');
        await click('#record-score');
        await operator.run(choose('#score-kind', 'Other VP'));
        await operator.run(enter('#score-source', 'Custodians token'));
        await operator.run(enter('#score-points', '2'));
        await click('#save-score');
        await waitFor(async () => (await display.run(readTotals))[0] === '4 VP', 'other award');
        await click('#show-history');
        await display.run('document.querySelector("#show-history").click()');
        await click('#score-history button');
        await operator.run(choose('#score-faction', 'Federation of Sol'));
        await operator.run(enter('#score-points', '1'));
        await click('#save-score');
        const totals = ['2 VP', '0 VP', '1 VP', '0 VP'];
        await waitFor(async () => isDeepStrictEqual(await display.run(readTotals), totals), 'corrected totals on TV');
        assert.deepEqual(await operator.run(readTotals), totals);
        const entries = await display.run(readHistory);
        assert.equal(entries.length, 3);
        assert.match(entries[0], /Federation of Sol · Other · Custodians token · 1 VP/);
        assert.match(entries[1], /Secret · Become a Martyr/);
        assert.match(entries[2], /Public · Expand Borders/);
        assert.deepEqual(await operator.run(readHistory), entries);
        await click('#score-history button');
        await click('#remove-score');
        await waitFor(async () => isDeepStrictEqual(await display.run(readHistory), entries.slice(1)), 'mistaken award removed');
        assert.deepEqual(await display.run(readTotals), ['2 VP', '0 VP', '0 VP', '0 VP']);
        assert.deepEqual(await operator.run(readHistory), entries.slice(1));
        await click('#history-dialog form button');
        await display.run('document.querySelector("#history-dialog form button").click()');
        console.log('Public, secret and other VP with synchronized score corrections passed');
    }

    const readStatus = `[...document.querySelectorAll('#status-guide:not([hidden]) #status-list:not([hidden]) li')].map(row => ({
        done: row.hasAttribute('data-done'), current: row.hasAttribute('aria-current'),
        text: row.querySelector('span').textContent,
    }))`;
    const waitForPhase = phase => waitFor(() => display.run(
        'document.querySelector("#phase")?.textContent === ' + JSON.stringify(phase + ' Phase')), phase + ' on TV');

    const readTally = `[...document.querySelectorAll('#agenda-panel:not([hidden]) #agenda-tally li')].map(row => row.textContent)`;
    const readLaws = `[...document.querySelectorAll('#active-laws li')].map(row => row.textContent)`;
    const readAgendas = `[...document.querySelectorAll('#agenda-history details')].map(row => row.textContent)`;
    async function voteOnAgendas() {
        const seats = await display.run(readSeats);
        const speaker = seats.findIndex(seat => seat.details.includes('Speaker'));
        const order = seats.map((_, index) => seats[(speaker + 1 + index) % seats.length].faction);
        const cast = async (outcome, votes) => {
            await operator.run(choose('#ballot-outcome', outcome));
            await operator.run(enter('#ballot-votes', String(votes)));
            await click('#cast-votes');
        };
        const tally = (...values) => waitFor(async () => isDeepStrictEqual(await display.run(readTally), values), 'tally ' + values);
        await operator.run(enter('#agenda-name', 'Mutiny'));
        await click('#start-vote');
        await waitForCues(order[0], order[1]);
        assert.deepEqual(await operator.run(readCues), order.slice(0, 2));
        assert.equal(await display.run('document.querySelector("#agenda-controls").hidden'), true);
        await cast('For', 2);
        await click('#abstain');
        await cast('Against', 4);
        await waitForCues(order[3], order[4]);
        await tally('For 2', 'Against 4');
        await click('#agenda-ballots button');
        await cast('For', 4);
        await tally('For 4', 'Against 4');
        assert.deepEqual(await display.run(readCues), order.slice(3));
        assert.match(await operator.run('document.querySelector("#agenda-ballots button:nth-child(2)").textContent'), /Abstained/);
        await testPortableSave('Agenda');
        await click('#abstain');
        await waitForCues(order[4], null);
        await click('#abstain');
        await waitForCues(null, null);
        assert.match(await display.run('document.querySelector("#agenda-result").textContent'), /Speaker tie-break/);
        assert.equal(await operator.run('document.querySelector("#agenda-winner").value'), '');
        await operator.run(choose('#agenda-winner', 'Against'));
        await click('#confirm-outcome');
        await waitFor(() => display.run('document.querySelector("#agenda-result").textContent === "Speaker tie-break confirmed · Against"'),
            'confirmed tie-break');
        await operator.run(enter('#agenda-name', 'Minister of War'));
        assert.equal(await operator.run('document.querySelector("#agenda-mode").value'), 'ElectPlayer');
        await click('#start-vote');
        await waitForCues(order[0], order[1]);
        assert.equal(await display.run('document.querySelector("#agenda-heading").textContent'), 'Agenda 2 · Minister of War');
        await cast(order[0], 5);
        for (let i = 1; i < order.length; i++) await click('#abstain');
        await waitForCues(null, null);
        assert.equal(await operator.run('document.querySelector("#agenda-winner").value'), order[0]);
        await operator.run(choose('#agenda-winner', order[2]));
        await click('#enact-law');
        await click('#confirm-outcome');
        await waitFor(async () => await display.run('document.querySelector("#agenda-result").textContent') ===
            'Confirmed · ' + order[2], 'table-confirmed outcome overrides the lead');
        const minister = 'Minister of War · ' + order[2] + ' · Round 1';
        await display.run('document.querySelector("#show-laws").click()');
        assert.deepEqual(await display.run(readLaws), [minister]);
        await display.run('document.querySelector("#active-laws button").click()');
        const opened = '#agenda-history details[open]';
        assert.match(await display.run(`document.querySelector('${opened}').innerText`), /Enacted · Active law/);
        assert.equal(await display.run(`document.querySelectorAll('${opened} li').length`), order.length);
        assert.equal(await display.run(`document.querySelectorAll('${opened} strong').length`), 0,
            'votes for the unconfirmed leader earn no Agenda Win');
        await display.run('document.querySelector("#agenda-history details:last-child summary").click()');
        const mutiny = await display.run('document.querySelector("#agenda-history details:last-child").innerText');
        assert.ok(mutiny.includes('Speaker tie-break by ' + order.at(-1)));
        assert.ok(mutiny.includes(order[0] + ' · For · 4'));
        assert.ok(mutiny.includes(order[1] + ' · Abstained'));
        assert.ok(mutiny.includes(order[2] + ' · Against · 4 · Agenda Win'));
        await operator.run(enter('#agenda-name', 'Research Team: Biotic'));
        await operator.run(choose('#agenda-mode', 'Custom outcomes'));
        await operator.run(enter('#agenda-options', 'Primor\nprimor'));
        await click('#start-vote');
        assert.equal(await operator.run('document.querySelector("#agenda-options").validity.valid'), false);
        await operator.run(enter('#agenda-options', 'Primor\nHope’s End\nMecatol Rex'));
        await click('#start-vote');
        await waitForCues(order[0], order[1]);
        await cast('Primor', 3);
        for (let i = 1; i < order.length; i++) await click('#abstain');
        await tally('Primor 3', 'Hope’s End 0', 'Mecatol Rex 0');
        await click('#agenda-ballots button');
        await cast('Hope’s End', 2);
        await tally('Primor 0', 'Hope’s End 2', 'Mecatol Rex 0');
        assert.equal(await operator.run('document.querySelector("#agenda-winner").value'), 'Hope’s End');
        assert.equal(await operator.run('document.querySelector("#enact-law").checked'), false);
        await click('#enact-law');
        await click('#confirm-outcome');
        const research = 'Research Team: Biotic · Hope’s End · Round 1';
        await waitFor(async () => isDeepStrictEqual(await display.run(readLaws), [minister, research]), 'two active laws');
        await operator.run(enter('#agenda-name', 'Judicial Abolishment'));
        await click('#start-vote');
        await waitForCues(order[0], order[1]);
        await cast('Minister of War', 6);
        for (let i = 1; i < order.length; i++) await click('#abstain');
        await operator.run(choose('#repeal-law', minister));
        await click('#confirm-outcome');
        await waitFor(async () => isDeepStrictEqual(await display.run(readLaws), [research]), 'live repeal on TV');
        assert.equal(await display.run('document.querySelector("#laws-dialog").open'), true);
        const records = await display.run(readAgendas);
        assert.equal(records.length, 4);
        assert.match(records[0], /Repealed Minister of War/);
        assert.match(records[2], /Enacted · Repealed by Judicial Abolishment in round 1/);
        assert.deepEqual(await operator.run(readAgendas), records);
        await display.run('document.querySelector("#laws-dialog button").click()');
        await click('#finish-agenda');
        console.log('Agenda abstention, correction, tie-break, election and Table Ruling passed');
    }

    async function finishStatus(agenda) {
        await waitForPhase('Status');
        assert.equal(await operator.run('document.querySelector("#advance-phase").disabled'), true);
        assert.equal((await display.run(readStatus)).length, 8);
        const previousTotals = await display.run(readTotals);
        await click('#record-score');
        await operator.run(choose('#score-faction', 'Arborec'));
        if (agenda) {
            await operator.run(choose('#score-kind', 'Other VP'));
            await operator.run(enter('#score-source', 'Table award'));
        } else {
            await operator.run(choose('#score-public', 'Amass Wealth · 1 VP'));
        }
        await click('#save-score');
        await waitFor(async () => (await display.run(readHistory))[0]?.includes('Status · Arborec'), 'Status scoring');
        assert.notDeepEqual(await display.run(readTotals), previousTotals);
        await click('#status-score');
        await waitFor(async () => (await display.run(readStatus))[1].current, 'physical reveal pending');
        if (agenda) {
            await click('#status-reveal');
        } else {
            await click('#status-list button');
            await operator.run(enter('#objective-name', 'Build Defenses'));
            await click('#objective-form button[type=submit]');
            await waitFor(async () => (await display.run(readStatus))[2].current, 'draw after revealing a public objective');
            assert.match((await display.run(readStatus))[1].text, /Build Defenses/);
            await testPortableSave('Status');
            await operator.send('Page.reload');
            await waitFor(() => operator.run('document.querySelector("#status-reveal")?.checked'), 'restored reveal');
            assert.equal((await operator.run(readStatus))[2].current, true);
        }
        for (const id of ['draw', 'return', 'gain', 'ready', 'repair']) await click('#status-' + id);
        assert.equal(await operator.run('document.querySelector("#advance-phase").disabled'), true);
        await click('#status-strategies');
        const scores = await display.run(readHistory);
        const objectives = await display.run(readObjectives);
        await click('#advance-phase');
        if (agenda) {
            await waitForPhase('Agenda');
            assert.equal(await display.run('document.querySelector("#round").textContent'), 'Round 1');
            await voteOnAgendas();
        }
        await waitForPhase('Strategy');
        assert.equal(await display.run('document.querySelector("#round").textContent'), 'Round 2');
        assert.deepEqual(await display.run(readHistory), scores);
        assert.deepEqual(await display.run(readObjectives), objectives);
        assert.ok((await display.run(readCards)).every(cards => !cards.length));
        assert.ok((await display.run(readSeats)).every(seat => !seat.details.includes('Passed')));
        const seats = await display.run(readSeats);
        const speaker = seats.findIndex(seat => seat.details.includes('Speaker'));
        await waitForCues(seats[speaker].faction, seats[(speaker + 1) % seats.length].faction);
        assert.equal(await operator.run('document.querySelector("#custodians-removed").checked'), agenda);
        if (agenda) {
            await click('#show-laws');
            assert.equal((await operator.run(readLaws)).length, 1);
            assert.equal((await operator.run(readAgendas)).length, 4);
            await click('#laws-dialog button');
            await testPortableSave('Strategy');
            console.log('Enactment, repeal, agenda history and round-trip restore passed');
        }
        console.log('Status checklist and ' + (agenda ? 'Agenda' : 'direct Strategy') + ' transition passed');
    }

    async function testPortableSave(phase = 'Action') {
        const directory = await mkdtemp(join(tmpdir(), 'extracomputer-save-'));
        const fresh = await browser.send('Target.createBrowserContext');
        let laptop;
        let tv;
        try {
            await browser.send('Browser.setDownloadBehavior', {
                browserContextId, behavior: 'allow', downloadPath: directory,
            });
            if (phase === 'Action') {
                await waitFor(() => display.run('document.querySelector("#turn-clock").textContent !== "00:00:00"'),
                    'elapsed turn time to export');
            }
            if (await operator.run('document.querySelector("#clocks-paused").hidden')) await click('#toggle-clocks');
            await waitFor(() => display.run('!document.querySelector("#clocks-paused").hidden'), 'paused for export');
            const snapshot = `({
                laws: ${readLaws}, agendas: ${readAgendas},
                tally: ${readTally}, steps: ${readStatus}, totals: ${readTotals}, objectives: ${readObjectives}, history: ${readHistory},
                seats: ${readSeats}, cards: ${readCards}, cues: ${readCues}, turn: ${readTurn},
                heading: [...document.querySelectorAll('#round, #phase, #target, #clocks time')].map(el => el.textContent),
                map: [...document.querySelectorAll('#game-map .map-tile')].map(el => el.getAttribute('aria-label')),
            })`;
            const expected = await display.run(snapshot);
            await click('#download-save');
            const filename = await waitFor(async () => (await readdir(directory)).find(name => name.endsWith('.json')),
                'downloaded JSON save');
            const path = join(directory, filename);

            async function openFresh(url) {
                const {targetId} = await browser.send('Target.createTarget', {
                    browserContextId: fresh.browserContextId, url: 'about:blank',
                });
                const page = await connect((await targets()).find(target => target.id === targetId));
                await page.send('Runtime.enable');
                await page.send('Page.navigate', {url});
                return page;
            }
            laptop = await openFresh(appUrl);
            tv = await openFresh(displayUrl.href);
            await waitFor(() => laptop.run('document.querySelector("#setup")?.hidden === false'), 'fresh operator');
            await waitFor(() => tv.run('document.querySelector("#phase")?.textContent === "Setup"'), 'fresh TV');
            async function upload(file) {
                const {root} = await laptop.send('DOM.getDocument');
                const {nodeId} = await laptop.send('DOM.querySelector', {nodeId: root.nodeId, selector: '#save-file'});
                await laptop.send('DOM.setFileInputFiles', {nodeId, files: [file]});
            }
            await upload(path);
            const restoredPhase = 'document.querySelector("#phase")?.textContent === ' +
                JSON.stringify(phase + ' Phase');
            await waitFor(() => tv.run(restoredPhase), 'restored phase');
            for (const page of [laptop, tv]) {
                assert.deepEqual(await page.run(snapshot), expected);
                assert.equal(await page.run('document.querySelector("#clocks-paused").hidden'), false);
            }

            const original = JSON.parse(await readFile(path, 'utf8'));
            const invalid = structuredClone(original);
            if (phase === 'Strategy') invalid.game.agendas[1].ruling.enacted = 'yes';
            else if (phase === 'Agenda') invalid.game.agenda.ballots[0].votes = -1;
            else invalid.game.objectives = [];
            const damaged = structuredClone(original);
            if (phase === 'Strategy') damaged.game.agendas.at(-1).ruling.repeal = 1; // Mutiny was never enacted.
            else damaged.game.activeSeat = 99;
            for (const [contents, feedback] of [
                ['{', 'Cannot read'],
                [JSON.stringify(invalid), 'invalid game data'],
                [JSON.stringify({...original, version: 999}), 'Unsupported'],
                [JSON.stringify(damaged), 'invalid game data'],
            ]) {
                const badFile = join(directory, 'invalid.json');
                await writeFile(badFile, contents);
                await upload(badFile);
                await waitFor(() => laptop.run(`document.querySelector('#save-status').textContent.includes(${JSON.stringify(feedback)})`),
                    'feedback for ' + feedback);
                assert.deepEqual(await laptop.run(snapshot), expected);
                assert.deepEqual(await tv.run(snapshot), expected);
            }
            await laptop.send('Page.reload');
            await waitFor(() => laptop.run(restoredPhase), 'restored game persisted');
            assert.deepEqual(await laptop.run(snapshot), expected);
            if (phase === 'Strategy') {
                await tv.run('document.querySelector("#show-laws").click()');
                await tv.run('document.querySelector("#agenda-history summary").click()');
                assert.match(await tv.run('document.querySelector("#agenda-history details[open]").innerText'),
                    /Repealed Minister of War/);
                assert.deepEqual(laptop.errors, []);
                assert.deepEqual(tv.errors, []);
                return;
            }
            if (phase === 'Agenda') {
                await laptop.run('document.querySelector("#abstain").click()');
                await waitFor(async () => (await tv.run(readCues))[0] === expected.cues[1], 'continue restored vote');
                assert.equal(await laptop.run('document.querySelectorAll("#agenda-ballots button").length'), 4);
                assert.deepEqual(laptop.errors, []);
                assert.deepEqual(tv.errors, []);
                return;
            }
            if (phase === 'Status') {
                await laptop.run('document.querySelector("#status-draw").click()');
                await waitFor(async () => (await tv.run(readStatus))[3].current, 'continue restored Status');
                assert.deepEqual(laptop.errors, []);
                assert.deepEqual(tv.errors, []);
                return;
            }
            await laptop.run('document.querySelector("#undo-action").click()');
            await waitFor(async () => (await tv.run(readCues))[0] === expected.seats[0].faction, 'restored pass undo');
            await laptop.run('document.querySelector("#pass-action-turn").click()');
            await waitFor(async () => isDeepStrictEqual(await tv.run(readCues), expected.cues), 'replayed pass');
            assert.deepEqual(await tv.run(readSeats), expected.seats);
            await laptop.run('document.querySelector("#toggle-clocks").click()');
            await laptop.run('document.querySelector("#end-action-turn").click()');
            await waitFor(async () => (await tv.run(readCues))[0] === expected.cues[1], 'next turn after restoring save');
            assert.deepEqual(laptop.errors, []);
            assert.deepEqual(tv.errors, []);
            console.log('Portable save, invalid files, fresh browser restore and continued play passed');
        } finally {
            laptop?.close();
            tv?.close();
            await browser.send('Target.disposeBrowserContext', fresh);
            await browser.send('Browser.setDownloadBehavior', {browserContextId, behavior: 'default'});
            await rm(directory, {recursive: true, force: true});
        }
    }

    const resetGame = async () => {
        await operator.send('Page.enable');
        await operator.send('Page.bringToFront');
        const dialog = operator.nextEvent('Page.javascriptDialogOpening');
        const click = operator.run('document.querySelector("#new-game").click()');
        await Promise.race([
            dialog,
            delay(5000, undefined, {ref: false}).then(() => assert.fail('New game confirmation did not open')),
        ]);
        await operator.send('Page.handleJavaScriptDialog', {accept: true});
        await click;
        await waitFor(() => operator.run('document.querySelector("#setup").hidden === false'), 'new game setup');
        await waitFor(() => display.run('document.querySelector("#phase").textContent === "Setup"'), 'new Table Display setup');
    };

    for (const count of [4, 5, 6]) {
        const assignments = factions.slice(0, count);
        if (count === 6) assignments[4] = 'Naalu Collective';
        const readClockwiseCards = `${JSON.stringify(assignments)}.map(faction => {
            const row = [...document.querySelectorAll('#seats li')].find(seat =>
                seat.querySelector('.faction-name').textContent === faction);
            return [...row.querySelectorAll('.seat-cards span')].map(card => card.textContent);
        })`;
        const targetVP = count === 4 ? 14 : 10;
        const expected = assignments.map((faction, index) => ({
            faction,
            details: colors[index] + (index === count - 1 ? ' · Speaker' : ''),
        }));
        assert.deepEqual(await operator.run(`[...document.querySelectorAll('#setup input[type=checkbox]:checked')]
            .map(input => input.labels[0].textContent.trim())`), ['Prophecy of Kings', 'Thunder’s Edge']);
        await operator.run(choose('#seat-count', String(count)));
        await waitFor(async () => (await display.run(readSeats)).length === count, count + ' seats on the TV');
        assert.equal(await operator.run('document.querySelectorAll("#seat-controls fieldset").length'), count);
        for (const [index, faction] of assignments.entries()) {
            await operator.run(choose('#faction-' + (index + 1), faction));
            await operator.run(choose('#color-' + (index + 1), colors[index]));
        }
        await operator.run(choose('#speaker', 'Seat ' + count + ' — ' + assignments.at(-1)));
        await operator.run(`{
            const target = document.querySelector('#vp-target');
            target.value = ${JSON.stringify(String(targetVP))};
            target.dispatchEvent(new Event('input', {bubbles: true}));
        }`);
        const setupSeats = expected.map(({faction, details}, index) => ({
            faction, details: 'Seat ' + (index + 1) + ' · ' + details,
        }));
        await waitFor(async () => isDeepStrictEqual(await display.run(readSeats), setupSeats),
            'clockwise faction, color, and Speaker assignments on the TV');

        if (count === 4) {
            await operator.run(choose('#faction-1', 'Federation of Sol'));
            await waitFor(() => display.run('document.querySelector("#seats .faction-name").textContent === "Federation of Sol"'),
                'an edited faction on the TV');
            assert.equal(await operator.run('document.querySelector("#faction-1").selectedOptions[0].textContent'),
                'Federation of Sol');
            // Duplicate factions must be corrected before the game can start.
            await operator.run('document.querySelector("#start-game").click()');
            assert.equal(await operator.run('document.querySelector("#setup").hidden'), false);
            await operator.run(choose('#faction-1', 'Arborec'));
        }

        if (count === 4) {
            await revealObjective('Expand Borders');
            await revealObjective('Amass Wealth');
            assert.deepEqual(await display.run(readObjectives), ['1 VP Expand Borders', '1 VP Amass Wealth']);
        }
        assert.match(await display.run('document.querySelector("#game").innerText'), new RegExp(targetVP + ' VP target'));
        await operator.run('document.querySelector("#start-game").click()');
        if (count === 6) await reopenDisplay();
        for (const page of [operator, display]) {
            await waitFor(() => page.run('document.querySelector("#phase")?.textContent === "Strategy Phase"'), 'Strategy Phase');
            assert.match(await page.run('document.querySelector("#game").innerText'), /Round 1/);
            assert.deepEqual(await page.run(readSeats), expected);
            await waitFor(() => page.run(`[...document.querySelectorAll('#seats img')]
                .every(icon => icon.naturalWidth > 0)`), 'visible faction symbols');
            assert.deepEqual(page.errors, []);
        }
        assert.ok(await display.run('document.querySelector("#seats").getBoundingClientRect().bottom <= innerHeight'),
            'all seats fit on a 1080p Table Display');
        console.log('Manual setup and live Table Display passed for ' + count + ' seats');

        if (count === 5) {
            await operator.run(choose('#phase-speaker', assignments[1]));
            await waitFor(async () => (await display.run(readSeats))[1].details.includes('Speaker'), 'changed Speaker on the TV');
        }
        const first = count === 5 ? 1 : count - 1;
        const order = Array.from({length: count === 4 ? 8 : count}, (_, index) => (first + index) % count);
        const cards = count === 6 ? [8, 5, 3, 7, 4, 6] : [8, 5, 3, 7, 4, 2, 6, 1].slice(0, order.length);
        const handSizes = Array(count).fill(0);
        for (const [index, seat] of order.entries()) {
            const cues = [assignments[seat], assignments[order[index + 1]] ?? null];
            await waitFor(async () => isDeepStrictEqual(await display.run(readCues), cues), 'clockwise picking cue ' + (index + 1));
            assert.deepEqual(await operator.run(readCues), cues);
            assert.equal(await operator.run('document.querySelector("#initiative-controls").hidden'), true);
            await operator.run(`document.querySelectorAll('#strategy-picker button')[${cards[index] - 1}].click()`);
            assert.equal(await operator.run('document.querySelector("#politics-speaker").open'), cards[index] === 3);
            if (cards[index] === 3) {
                assert.equal(await display.run('document.querySelector("#politics-speaker").open'), false);
                assert.equal(await operator.run('document.querySelectorAll("#speaker-choices button").length'), count);
                if (count === 6) {
                    await click('#politics-speaker form button');
                    assert.match((await display.run(readSeats))[first].details, /Speaker/);
                } else {
                    await click('#speaker-choices button');
                    await waitFor(async () => (await display.run(readSeats))[0].details.includes('Speaker'),
                        'Speaker assigned by Politics on the TV');
                    if (count === 4) {
                        await click('#strategy-corrections summary');
                        await click('#undo-strategy-pick');
                        await waitFor(async () => (await display.run(readSeats))[1].details.includes('Speaker'),
                            'undo Politics restores the previous Speaker');
                        await click('#strategy-corrections summary');
                        await click('#strategy-picker button:nth-child(3)');
                        await click('#speaker-choices button');
                    }
                }
                assert.equal(await operator.run('document.querySelector("#politics-speaker").open'), false);
            }
            handSizes[seat]++;
            await waitFor(async () => isDeepStrictEqual((await display.run(readClockwiseCards)).map(hand => hand.length), handSizes),
                'the assigned card on the TV');
            if (count === 4 && index === 0) {
                await operator.run(choose('#phase-speaker', assignments[1]));
                await waitFor(async () => (await display.run(readSeats))[1].details.includes('Speaker'), 'Speaker change during Strategy');
                assert.equal((await operator.run(readCues))[0], assignments[0]);
            }
            if (count === 5 && index === 0) {
                await operator.run('document.querySelector("#strategy-corrections summary").click()');
                await operator.run('document.querySelector("#undo-strategy-pick").click()');
                assert.deepEqual(await operator.run(readCues), cues);
                assert.deepEqual((await operator.run(readCards)).map(hand => hand.length), Array(count).fill(0));
                await operator.run(`document.querySelectorAll('#strategy-picker button')[${cards[index] - 1}].click()`);
                await operator.run('document.querySelector("#strategy-corrections summary").click()');
            }
            if (count === 6 && index === 2) {
                await operator.send('Page.reload');
                await waitFor(async () => isDeepStrictEqual(await operator.run(readCues),
                    [assignments[order[index + 1]], assignments[order[index + 2]]]), 'picking order restored after a reload');
                assert.deepEqual((await operator.run(readCards)).map(hand => hand.length), handSizes);
            }
        }
        assert.equal(await operator.run('document.querySelector("#strategy-complete").hidden'), false);
        assert.equal(await display.run('document.querySelector("#phase-speaker-control").hidden'), true);
        assert.equal(await display.run('document.querySelector("#initiative-controls").hidden'), true);
        assert.equal(await display.run('getComputedStyle(document.querySelector("#current-cue")).display'), 'none');
        assert.equal(await display.run('getComputedStyle(document.querySelector("#next-cue")).display'), 'none');
        let initiative;
        if (count === 4) {
            await operator.run('document.querySelector("#strategy-corrections summary").click()');
            await operator.run(choose('#strategy-pick-1', '1 Leadership — ' + assignments[2]));
            const hands = [
                ['2 Diplomacy', '5 Trade'], ['3 Politics', '6 Warfare'],
                ['7 Technology', '8 Imperial'], ['1 Leadership', '4 Construction'],
            ];
            await waitFor(async () => isDeepStrictEqual(await display.run(readClockwiseCards), hands), 'the corrected card swap on the TV');
            assert.deepEqual(await operator.run(readInitiative), [3, 0, 1, 2].map(seat => assignments[seat]));
            await operator.run('document.querySelector(\'[aria-label="Move up Arborec"]\').click()');
            await operator.run('document.querySelector("#reset-initiative").click()');
            assert.deepEqual(await operator.run(readInitiative), [3, 0, 1, 2].map(seat => assignments[seat]));
            await operator.run('document.querySelector(\'[aria-label="Move up Arborec"]\').click()');
            initiative = [0, 3, 1, 2];
        } else if (count === 5) {
            await operator.run('document.querySelector("#strategy-corrections summary").click()');
            await operator.run(choose('#strategy-pick-3', '6 Warfare'));
            await waitFor(async () => (await display.run(readSeats)).find(seat =>
                seat.faction === assignments[1]).details.includes('Speaker'), 'removing Politics restores Speaker');
            initiative = [0, 2, 3, 4, 1];
        } else {
            initiative = [4, 1, 3, 0, 2, 5];
            assert.match(await operator.run('document.querySelector("#initiative-order li").textContent'), /Initiative 0/);
        }
        const expectedOrder = initiative.map(seat => assignments[seat]);
        await waitFor(async () => isDeepStrictEqual((await display.run(readSeats)).map(seat => seat.faction), expectedOrder),
            'initiative review on the TV');
        assert.deepEqual(await operator.run(readInitiative), expectedOrder);
        assert.ok(await display.run('document.querySelector("#seats").getBoundingClientRect().bottom <= innerHeight'),
            'the review and assigned cards fit on a 1080p Table Display');
        const reviewedCards = await operator.run(readCards);
        await operator.run('document.querySelector("#start-action").click()');
        if (count === 4) await reopenDisplay();
        for (const page of [operator, display]) {
            await waitFor(() => page.run('document.querySelector("#phase")?.textContent === "Action Phase"'), 'Action Phase');
            assert.deepEqual(await page.run(readCues), expectedOrder.slice(0, 2));
            assert.deepEqual((await page.run(readSeats)).map(seat => seat.faction), expectedOrder);
            assert.deepEqual(await page.run(readCards), initiative.map(seat => reviewedCards[seat]));
            assert.deepEqual(page.errors, []);
        }
        if (count === 4) {
            await operator.run(choose('#phase-speaker', assignments[2]));
            await waitFor(async () => (await display.run(readSeats)).find(seat =>
                seat.faction === assignments[2]).details.includes('Speaker'), 'Speaker change during Action');
            assert.deepEqual(await display.run(readCues), expectedOrder.slice(0, 2));
        }
        console.log('Strategy picks, initiative review, and Action start passed for ' + count + ' seats');

        if (count === 6) {
            for (const [width, height] of [[1920, 1080], [1280, 720]]) {
                await displaySize(width, height);
                assert.deepEqual(await display.run(readWideLayout), {
                    layout: 'council', fullWidth: true, fits: true, iconVisible: true, mapAlongside: false,
                });
            }
            await displaySize(1920, 1080);
        }

        if (count === 5) {
            await click('#action-corrections summary');
            for (const seat of initiative.slice(1)) await click('#action-passed-' + seat);
            await waitForCues(expectedOrder[0], null);
            await click('#action-passed-' + initiative[0]);
            await waitFor(() => display.run('document.querySelector("#phase").textContent === "Status Phase"'),
                'final pass by correction opens Status');
            await click('#undo-action');
            await waitForCues(expectedOrder[0], null);
            assert.deepEqual((await display.run(readSeats)).map(seat => seat.details.includes('Passed')),
                [false, true, true, true, true]);
            assert.equal(await display.run(readTurn), 'Turn 1');
            await click('#custodians-removed');
            await click('#pass-action-turn');
            await finishStatus(true);
        }

        if (count === 4) {
            await testScoring();
            const [arborec, sol, argent, bastion] = assignments;
            const actionPanel = '#action-panel';
            const endTurn = '#end-action-turn';
            const pass = '#pass-action-turn';
            const undo = '#undo-action';
            assert.equal(await display.run(`document.querySelector('${actionPanel}').hidden`), true);
            await click('#action-card-2');
            await click('#action-card-5');
            await waitFor(async () => isDeepStrictEqual((await display.run(readCards))[0],
                ['2 Diplomacy · Played', '5 Trade · Played']), 'both four-player strategy cards marked played');
            assert.deepEqual(await display.run(readCues), [arborec, bastion]);
            await click(undo);
            await waitFor(async () => isDeepStrictEqual((await display.run(readCards))[0],
                ['2 Diplomacy · Played', '5 Trade']), 'undo corrected only the most recent card');
            await click('#action-card-5');

            const readClocks = `[...document.querySelectorAll('#clocks time')].map(clock =>
                clock.textContent.split(':').reduce((seconds, unit) => seconds * 60 + Number(unit), 0))`;
            const isPaused = 'document.querySelector("#clocks-paused")?.hidden === false';
            assert.equal(await display.run('document.querySelector("#toggle-clocks").hidden'), true);
            await waitFor(async () => (await display.run(readClocks))[0] >= 1, 'running Turn Clock');
            await click('#toggle-clocks');
            await waitFor(() => display.run(isPaused), 'Pause on the TV');
            const frozen = await display.run(readClocks);
            assert.ok(frozen[1] >= frozen[0]);
            await delay(1200);
            assert.deepEqual(await display.run(readClocks), frozen);
            await click('#toggle-clocks');
            await waitFor(async () => (await display.run(readClocks)).every((time, i) => time > frozen[i]),
                'both clocks resumed');
            const beforeEnd = await display.run(readClocks);
            await click(endTurn);
            await waitForCues(bastion, sol);
            const afterEnd = await display.run(readClocks);
            assert.equal(afterEnd[0], 0);
            assert.ok(afterEnd[1] >= beforeEnd[1]);
            await click(pass);
            await waitForCues(sol, argent);
            assert.deepEqual((await display.run(readCards))[1], ['1 Leadership', '4 Construction']);
            assert.match((await display.run(readSeats))[1].details, /Passed/);
            await operator.run(choose('#phase-speaker', sol));
            await click(undo);
            await waitForCues(bastion, sol);
            assert.match((await display.run(readSeats)).find(seat => seat.faction === sol).details, /Speaker/);
            assert.doesNotMatch((await display.run(readSeats))[1].details, /Passed/);
            await click(pass);
            await waitForCues(sol, argent);

            const beforeReload = await display.run(readClocks);
            const savedHistory = await display.run(readHistory);
            const savedTotals = await display.run(readTotals);
            const savedSeats = await display.run(readSeats);
            const savedCards = await display.run(readCards);
            const savedTurn = await display.run(readTurn);
            const offline = await operator.run('location.protocol === "file:" || isSecureContext');
            const setOffline = async enabled => {
                for (const page of [operator, display]) {
                    await page.send('Network.enable');
                    const result = await page.send('Network.emulateNetworkConditions', {
                        offline: enabled, latency: 0, downloadThroughput: -1, uploadThroughput: -1,
                    });
                    assert.deepEqual(result, {});
                    await waitFor(async () => (await page.run('navigator.onLine')) === !enabled, 'network emulation');
                }
            };
            if (offline) await setOffline(true);
            await operator.send('Page.navigate', {url: 'about:blank'});
            await waitFor(() => display.run(isPaused), 'closing the operator pauses the Table Display');
            const atClose = await display.run(readClocks);
            assert.ok(atClose.every((time, i) => time >= beforeReload[i]));
            await delay(1300);
            await operator.send('Page.navigate', {url: appUrl});
            await reopenDisplay();
            for (const page of [operator, display]) {
                await waitFor(() => page.run(isPaused), 'recovered game paused');
                assert.deepEqual(await page.run(readSeats), savedSeats);
                assert.deepEqual(await page.run(readCards), savedCards);
                assert.equal(await page.run(readTurn), savedTurn);
                assert.deepEqual(await page.run(readCues), [sol, argent]);
                assert.deepEqual(await page.run(readClocks), atClose);
                assert.deepEqual(await page.run(readHistory), savedHistory);
                assert.deepEqual(await page.run(readTotals), savedTotals);
                assert.equal(await page.run('document.querySelector("#round").textContent'), 'Round 1');
                assert.equal(await page.run('document.querySelector("#phase").textContent'), 'Action Phase');
                assert.equal(await page.run('document.querySelector("#target").textContent'), targetVP + ' VP target');
            }
            await click('#toggle-clocks');
            await waitFor(async () => (await display.run(readClocks)).every((time, i) => time > atClose[i]),
                'resumed clocks after recovery');
            await click(endTurn);
            await waitForCues(argent, arborec);
            await click(undo);
            await waitForCues(sol, argent);
            assert.ok((await display.run(readClocks))[0] > atClose[0]);
            if (offline) await setOffline(false);
            console.log('Clock pause, resume and ' + (offline ? 'offline ' : '') + 'Action recovery passed');

            await click('#action-corrections summary');
            const turnBeforeCorrection = await display.run(readTurn);
            await click('#action-played-4');
            await waitFor(async () => isDeepStrictEqual((await display.run(readCards))[1],
                ['1 Leadership', '4 Construction · Played']), 'correct a passed faction’s second strategy card');
            assert.deepEqual(await display.run(readCues), [sol, argent]);
            assert.equal(await display.run(readTurn), turnBeforeCorrection);
            assert.match((await display.run(readSeats))[1].details, /Passed/);
            await click(undo);
            await waitFor(async () => isDeepStrictEqual((await display.run(readCards))[1],
                ['1 Leadership', '4 Construction']), 'undo only the strategy card correction');
            await waitForCues(sol, argent);
            await operator.run(choose('#action-active-seat', arborec));
            await waitForCues(arborec, sol);
            await click('#action-passed-3');
            await waitForCues(arborec, bastion);
            await click('#action-passed-3');
            await waitForCues(arborec, sol);
            await click('[aria-label="Move up Argent Flight"]');
            await click('[aria-label="Move up Argent Flight"]');
            await waitForCues(arborec, argent);
            assert.deepEqual((await display.run(readSeats)).map(seat => seat.faction), [arborec, argent, bastion, sol]);
            await operator.run(choose('#action-active-seat', argent));
            await waitForCues(argent, sol);
            await click(endTurn);
            await waitForCues(sol, arborec);
            await click(endTurn);
            await waitForCues(arborec, argent);
            await click(endTurn);
            await waitForCues(argent, sol);

            await click(pass);
            await waitForCues(sol, arborec);
            await click(pass);
            await waitForCues(arborec, null);
            assert.equal(await display.run('getComputedStyle(document.querySelector("#next-cue")).display'), 'none');
            const priorTurn = await display.run(readTurn);
            await click(endTurn);
            await waitFor(async () => (await display.run(readTurn)) !== priorTurn, 'the last eligible faction started another turn');
            assert.deepEqual(await display.run(readCues), [arborec, null]);
            const prePass = {
                seats: await display.run(readSeats), cards: await display.run(readCards), turn: await display.run(readTurn),
            };
            await click(pass);
            await waitFor(() => display.run('document.querySelector("#phase")?.textContent === "Status Phase"'), 'Status after the final pass');
            assert.deepEqual(await display.run(readCues), [null, null]);
            assert.ok((await display.run(readSeats)).every(seat => seat.details.includes('Passed')));
            assert.equal(await operator.run('document.querySelector("#action-controls").hidden'), true);
            await operator.send('Page.reload');
            await reopenDisplay();
            await waitFor(() => operator.run('document.querySelector("#undo-action")?.textContent === "Undo pass"'), 'final pass undo after reload');
            await waitFor(() => display.run('document.querySelector("#phase")?.textContent === "Status Phase"'), 'Status on a reopened Table Display');
            await click(undo);
            await waitFor(() => display.run('document.querySelector("#phase")?.textContent === "Action Phase"'), 'Action after undoing the final pass');
            await waitForCues(arborec, null);
            assert.deepEqual(await display.run(readSeats), prePass.seats);
            assert.deepEqual(await display.run(readCards), prePass.cards);
            assert.equal(await display.run(readTurn), prePass.turn);
            assert.deepEqual(operator.errors, []);
            assert.deepEqual(display.errors, []);
            console.log('Action turns, corrections, and final-pass undo passed');
            await click(pass);
            await finishStatus(false);
        }

        await resetGame();
    }

    const importLink = async (slug, message) => {
        await operator.run(enter('#draft-link', 'https://tidraft.com/draft/' + slug + '?shared=1'));
        await operator.run('document.querySelector("#import-draft").click()');
        await waitFor(async () => {
            const status = await operator.run('document.querySelector("#draft-status").textContent');
            return message.test(status);
        }, 'draft status matching ' + message);
    };

    if (liveTIdraft) {
        await importLink('tactics-offense-fight', /Review the assignments/);
        assert.equal(await operator.run('document.querySelector("#name-1").value'), 'Juuso');
        assert.equal(await operator.run('document.querySelector("#faction-2").selectedOptions[0].textContent'), 'Nekro Virus');
        assert.equal(await operator.run('document.querySelector("#speaker").selectedOptions[0].textContent'), 'Seat 1 — Juuso');
        assert.equal(await operator.run('document.querySelector("#preview-map input").value'), '18');
        assert.equal(await operator.run('document.querySelector("#preview-map").querySelectorAll(".map-tile").length'), 37);
        assert.equal(await operator.run('document.querySelector("#preview-map .map-system-name").textContent'), 'Mecatol Rex');
        assert.ok(await operator.run('document.querySelector(\'#preview-map [data-kind="center"] .map-planet\').getBoundingClientRect().width > 0'));
        await operator.send('Emulation.setDeviceMetricsOverride', {
            width: 390, height: 844, deviceScaleFactor: 1, mobile: false,
        });
        assert.ok(await operator.run('document.querySelector("#preview-map .map-tiles").getBoundingClientRect().right <= innerWidth'));
        assert.ok(await operator.run(`[...document.querySelectorAll('#preview-map .map-world:nth-child(3) .map-value-pair')]
            .some(values => {
                const bounds = values.getBoundingClientRect();
                const hex = values.closest('.map-tile').getBoundingClientRect();
                return bounds.width > 0 && bounds.left > hex.left && bounds.right < hex.right;
            })`));
        await operator.send('Emulation.clearDeviceMetricsOverride');
        const liveColors = await operator.run(`[...document.querySelectorAll('#seat-controls select[id^=color]')]
            .map(select => select.value)`);
        assert.equal(new Set(liveColors).size, 6);
        assert.ok(liveColors.every(Boolean));
        await operator.run('document.querySelector("#discard-draft").click()');
        console.log('Live completed TIdraft import passed');
    }

    const fixtures = Object.fromEntries([4, 5, 6].map(count => [
        'fixture-' + count, completedDraft(count),
    ]));
    fixtures.incomplete = completedDraft(4);
    fixtures.incomplete.selections.pop();
    fixtures.unsupported = {...completedDraft(4), settings: {type: 'milty7p'}};
    await operator.run(`{
        const fixtures = ${JSON.stringify(fixtures)};
        const fetchFromNetwork = window.fetch;
        window.fetch = (url, options) => {
            const match = /^https:\\/\\/tidraft\\.com\\/draft\\/([a-z0-9-]+)\\/raw$/.exec(url);
            if (!match) return fetchFromNetwork(url, options);
            const fixture = fixtures[match[1]];
            return Promise.resolve(fixture ? Response.json(fixture) : new Response(null, {status: 404}));
        };
    }`);

    await operator.run(choose('#faction-1', 'Arborec'));
    for (const [slug, status] of [['incomplete', /incomplete/], ['missing', /unavailable/], ['unsupported', /unsupported/]]) {
        await importLink(slug, status);
        assert.equal(await operator.run('document.querySelector("#setup-heading").textContent'), 'Game setup');
        assert.equal(await operator.run('document.querySelector("#faction-1").selectedOptions[0].textContent'), 'Arborec');
    }
    await importLink('fixture-4', /Review the assignments/);
    await operator.run('document.querySelector("#discard-draft").click()');
    assert.equal(await operator.run('document.querySelector("#faction-1").selectedOptions[0].textContent'), 'Arborec');
    assert.equal(await operator.run('document.querySelector("#draft-status").textContent'), '');

    for (const count of [4, 5, 6]) {
        const previousDisplay = await display.run(readSeats);
        const assignments = factions.slice(0, count);
        if (count >= 5) assignments[4] = 'Deepwrought Scholarate';
        const names = assignments.map((_, index) => 'Player ' + (index + 1));
        let speakerSeat = count === 5 ? 2 : 0;
        await importLink('fixture-' + count, /Review the assignments/);
        assert.equal(await operator.run('document.querySelector("#setup-heading").textContent'), 'Review Draft Result');
        assert.deepEqual(await operator.run(`[...document.querySelectorAll('#seat-controls input')].map(input => input.value)`), names);
        assert.deepEqual(await operator.run(`[...document.querySelectorAll('#seat-controls select[id^=faction]')].map(select =>
            select.selectedOptions[0].textContent)`), assignments);
        assert.equal(await operator.run('document.querySelector("#speaker").selectedOptions[0].textContent'),
            'Seat ' + (speakerSeat + 1) + ' — ' + names[speakerSeat]);
        const previewTile = (x, y) => `#preview-map .map-tile[aria-label$="Map position ${x}, ${y}"]`;
        const inspectTile = selector => operator.run(`document.querySelector(${JSON.stringify(selector)}).click()`);
        const selectedTile = '#preview-map .map-editor input';
        const sliceTile = count === 4 ? previewTile(2, 1) : previewTile(1, -3);
        await inspectTile(sliceTile);
        assert.equal(await operator.run(`document.querySelector('${selectedTile}').value`), '20');
        assert.equal(await operator.run('document.querySelector("#preview-map .map-system-name").textContent'), 'Vefut II');
        const tileValues = `[...document.querySelectorAll(${JSON.stringify(sliceTile + ' .map-value-pair span')})]
            .map(value => value.textContent)`;
        assert.deepEqual(await operator.run(tileValues), ['2', '2']);
        assert.ok(await operator.run(`Boolean(document.querySelector('#preview-map [data-kind="home"][aria-label^="Last Bastion"] .map-station'))`));
        assert.equal(await operator.run('document.querySelectorAll(\'#preview-map [data-kind="home"] img\').length'), count);
        if (count === 4) {
            await operator.run(`{
                const center = document.querySelector('#preview-map [aria-pressed="true"]');
                center.focus();
                center.dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowLeft', bubbles: true}));
            }`);
            assert.match(await operator.run('document.activeElement.getAttribute("aria-label")'), /Map position 1, 1$/);
            const hyperlane = previewTile(0, -3);
            await inspectTile(hyperlane);
            assert.equal(await operator.run(`document.querySelector('${selectedTile}').value`), '85A@180');
            assert.equal(await operator.run('document.querySelector("#preview-map .map-system-detail").textContent'), 'Tile 85A · 180°');
            assert.ok(await operator.run(`document.querySelector(${JSON.stringify(hyperlane)}).querySelector('.map-lanes span').style.transform`));
        }
        const assignedColors = {
            4: ['Green', 'Blue', 'Orange', 'Black'],
            // Black is already drafted. Giving Argent yellow leaves orange for Bastion.
            5: ['Green', 'Black', 'Yellow', 'Orange', 'Blue'],
            6: colors.slice(),
        }[count];
        assert.deepEqual(await operator.run(`[...document.querySelectorAll('#seat-controls select[id^=color]')].map(select =>
            select.selectedOptions[0].textContent)`), assignedColors);
        if (count === 4) {
            await operator.run(choose('#color-1', 'Purple'));
            assignedColors[0] = 'Purple';
        }
        await operator.run(enter('#name-1', 'Reviewed name'));
        names[0] = 'Reviewed name';
        await operator.run(choose('#faction-1', 'Clan of Saar'));
        assignments[0] = 'Clan of Saar';
        await inspectTile(sliceTile);
        if (count === 4) {
            await operator.run(enter(selectedTile, '109'));
            assert.equal(await operator.run(`document.querySelector(${JSON.stringify(sliceTile + ' .map-station')})?.parentElement.title`),
                'Tsion Station (space station), resources 1, influence 1');
            assert.deepEqual(await operator.run(tileValues), ['1', '1', '1', '2']);
            assert.match(await operator.run('document.querySelector("#preview-map .map-world-list").innerText'), /Tsion Station · Space station/);
            await operator.run(enter(selectedTile, '82b'));
            assert.deepEqual(await operator.run(`[...document.querySelectorAll(${JSON.stringify(sliceTile + ' .map-wormhole')})]
                .map(portal => portal.textContent)`), ['α', 'β', 'γ']);
            await operator.run(enter(selectedTile, '39'));
            assert.equal(await operator.run(`document.querySelector(${JSON.stringify(sliceTile + '.map-portal-only .map-wormhole')}).textContent`), 'α');
        }
        await operator.run(enter(selectedTile, '65'));
        assert.equal(await operator.run('document.querySelector("#preview-map .map-system-name").textContent'), 'Primor');
        if (count === 4) {
            const tooltip = '#preview-map .map-legendary-tooltip';
            const point = await operator.run(`{
                const hex = document.querySelector(${JSON.stringify(sliceTile)});
                hex.scrollIntoView({block: 'center'});
                const bounds = hex.getBoundingClientRect();
                ({x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2});
            }`);
            await operator.send('Input.dispatchMouseEvent', {type: 'mouseMoved', ...point});
            await waitFor(() => operator.run(`!document.querySelector('${tooltip}').hidden`), 'legendary planet tooltip on hover');
            assert.match(await operator.run(`document.querySelector('${tooltip}').innerText`), /Resources 2 · Influence 1/);
            assert.match(await operator.run(`document.querySelector('${tooltip}').innerText`), /The Atrament/);
            await operator.send('Input.dispatchKeyEvent', {type: 'keyDown', key: 'Escape', code: 'Escape'});
            assert.equal(await operator.run(`document.querySelector('${tooltip}').hidden`), true);
            await operator.send('Input.dispatchMouseEvent', {type: 'mouseMoved', x: 2, y: 2});
            await operator.run('document.querySelector("#preview-map summary").focus()');
            await operator.send('Input.dispatchKeyEvent', {type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9});
            await waitFor(() => operator.run(`!document.querySelector('${tooltip}').hidden`), 'legendary planet tooltip on focus');
            assert.equal(await operator.run(`document.activeElement === document.querySelector(${JSON.stringify(sliceTile)})`), true);
        }
        await operator.run('document.querySelector(\'.seat-order [aria-label="Move later for seat 1"]\').click()');
        for (const values of [names, assignments, assignedColors]) {
            [values[0], values[1]] = [values[1], values[0]];
        }
        if (speakerSeat === 0) speakerSeat = 1;
        const expected = assignments.map((faction, index) => ({
            faction,
            details: names[index] + ' · ' + assignedColors[index] +
                (speakerSeat === index ? ' · Speaker' : ''),
        }));
        assert.deepEqual(await display.run(readSeats), previousDisplay);
        assert.equal(await display.run('document.querySelector("#game-map").hidden'), true);
        await operator.run('document.querySelector("#start-game").click()');
        if (count === 6) await reopenDisplay();
        await waitFor(async () => isDeepStrictEqual(await display.run(readSeats), expected), 'reviewed draft on the Table Display');
        assert.equal(await display.run('document.querySelector("#phase").textContent'), 'Strategy Phase');
        if (count === 6) {
            assert.equal(await display.run('document.querySelector("#game-map").open'), false);
            assert.equal((await display.run(readWideLayout)).layout, 'council');
            await display.run('document.querySelector("#game-map summary").click()');
            for (const [width, height] of [[1920, 1080], [1280, 720]]) {
                await displaySize(width, height);
                assert.deepEqual(await display.run(readWideLayout), {
                    layout: 'row', fullWidth: true, fits: true, iconVisible: true, mapAlongside: true,
                });
            }
            await display.run('document.querySelector("#game-map summary").click()');
            assert.deepEqual(await display.run(readWideLayout), {
                layout: 'council', fullWidth: true, fits: true, iconVisible: true, mapAlongside: false,
            });
            await displaySize(390, 844);
            assert.ok(await display.run('document.documentElement.scrollWidth <= innerWidth'));
            assert.equal((await display.run(readWideLayout)).layout, 'stacked');
            await displaySize(1920, 1080);
            assert.equal((await display.run(readWideLayout)).layout, 'council');
        }
        await display.run(`document.querySelector('#game-map').open = true`);
        await display.run(`document.querySelector('#game-map .map-tile[aria-label^="Primor, Legendary planet, Tile 65"]').click()`);
        assert.equal(await display.run('document.querySelector("#game-map .map-system-name").textContent'), 'Primor');
        assert.deepEqual(await display.run(`[...document.querySelectorAll('#game-map [aria-pressed="true"] .map-value-pair span')]
            .map(value => value.textContent)`), ['2', '1']);
        assert.match(await display.run('document.querySelector("#game-map .map-legendary-detail").innerText'), /The Atrament/);
        assert.equal(await display.run('document.querySelector("#game-map .map-editor").hidden'), true);
        if (count === 6) {
            for (let index = 0; index < count; index++) {
                await operator.run(`document.querySelectorAll('#strategy-picker button')[${index}].click()`);
                if (index === 2) await click('#politics-speaker form button');
            }
            await click('#start-action');
            await waitFor(() => display.run('document.querySelector("#phase")?.textContent === "Action Phase"'), 'Action with an imported map');
            await revealObjective('Become a Legend');
            await click('#record-score');
            await click('#save-score');
            await waitFor(async () => (await display.run(readTotals))[0] === '2 VP', 'Stage II VP before export');
            await click('#action-card-1');
            await click('#pass-action-turn');
            await waitFor(async () => (await display.run(readSeats)).some(seat => seat.details.includes('Passed')),
                'a pass on the widescreen display with a map');
            await displaySize(1280, 720);
            assert.deepEqual(await display.run(readWideLayout), {
                layout: 'row', fullWidth: true, fits: true, iconVisible: true, mapAlongside: true,
            });
            assert.equal(await display.run('document.querySelector("#game-map .map-system-name").textContent'), 'Primor');
            await testPortableSave();
            for (let i = 1; i < count; i++) await click('#pass-action-turn');
            await waitForPhase('Status');
            await waitFor(async () => (await display.run(readStatus))[0]?.current, 'Status scoring with the map open');
            assert.ok(await display.run('document.querySelector("#status-guide").getBoundingClientRect().bottom <= innerHeight'));
            await click('#custodians-removed');
            await waitFor(() => display.run('document.querySelector("#status-next").textContent.includes("Agenda")'),
                'Custodians removal recorded during Status');
            await displaySize(1920, 1080);
        }
        assert.deepEqual(operator.errors, []);
        assert.deepEqual(display.errors, []);
        await resetGame();
        console.log('Reviewed TIdraft import passed for ' + count + ' seats');
    }
} finally {
    operator?.close();
    display?.close();
    await browser.send('Target.disposeBrowserContext', {browserContextId});
    browser.close();
}
