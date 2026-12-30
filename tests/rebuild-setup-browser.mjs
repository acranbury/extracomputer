// Run with Node 22+ and Chromium using a disposable profile and --remote-debugging-port=9222.
// Usage: node tests/rebuild-setup-browser.mjs [debugger port] [rebuild page URL] [--live-tidraft]
import {waitFor, connect, choose, enter} from './browser-helpers.mjs';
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
    const readClocks = `['#turn-clock', '#game-clock'].map(id => document.querySelector(id)).map(clock =>
        clock.textContent.split(':').reduce((seconds, unit) => seconds * 60 + Number(unit), 0))`;
    const readSeats = `[...document.querySelectorAll('#seats li')].map(seat => ({
        faction: seat.querySelector('.faction-name').textContent,
        details: seat.querySelector('.seat-details').textContent.replace(/ · [0-9]+:[0-9]+:[0-9]+$/, '')
            .replace(' · Speaker', '') + (seat.querySelector('.speaker') ? ' · Speaker' : ''),
    }))`;
    const readCards = `[...document.querySelectorAll('#seats li')].map(seat =>
        [...seat.querySelectorAll('.seat-cards span')].map(card => card.textContent))`;
    const readInitiative = `[...document.querySelectorAll('#initiative-order li > span:first-child')]
        .map(seat => seat.textContent.split(' · ')[0])`;
    const readCues = `['current', 'next'].map(cue =>
        document.querySelector('#' + cue + '-cue')?.hidden === false ?
            document.querySelector('#' + cue + '-faction').textContent : null)`;
    const readTurn = 'document.querySelector("#action-turn-number").textContent';
    const tvSizes = [[3840, 2160], [1920, 1080], [1280, 720]];
    const displaySize = (width, height) => display.send('Emulation.setDeviceMetricsOverride', {
        width, height, deviceScaleFactor: 1, mobile: false,
    });
    const splitFactionWords = `(() => {
        const split = [];
        const range = document.createRange();
        for (const label of document.querySelectorAll('.faction-name, #current-faction, #next-faction, #strategy-board span')) {
            const nodes = document.createTreeWalker(label, NodeFilter.SHOW_TEXT);
            while (nodes.nextNode()) {
                const node = nodes.currentNode;
                for (const match of node.data.matchAll(/Ral Nel|[^ ]+/g)) {
                    range.setStart(node, match.index);
                    range.setEnd(node, match.index + match[0].length);
                    if (new Set([...range.getClientRects()].map(rect => rect.top)).size > 1) split.push(match[0]);
                }
            }
        }
        return split;
    })()`;
    const readEqualSeatSizes = `(() => {
        const seats = [...document.querySelectorAll('#seats li')].map(seat => seat.getBoundingClientRect());
        return seats.every(seat => Math.abs(seat.width - seats[0].width) < 1 &&
            Math.abs(seat.height - seats[0].height) < 1);
    })()`;
    const readGoods = `[...document.querySelectorAll('#strategy-board li')].map(node => node.querySelector('b')?.textContent ?? '')`;
    const readWideLayout = `(() => {
        const bounds = selector => document.querySelector(selector).getBoundingClientRect();
        const board = document.querySelector('#strategy-board').hidden ? '#seats' : '#strategy-board';
        const seats = [...document.querySelectorAll(board + (board === '#seats' ? ' li' : ' li > div'))].map(seat => seat.getBoundingClientRect());
        const game = bounds('#game');
        const current = bounds('#current-cue');
        return {
            layout: board === '#strategy-board' && seats[0].top > seats[3].bottom && seats[7].top > seats[4].bottom &&
                seats.every((seat, i) => !i || seat.left > seats[i - 1].left) ? 'arc' :
                seats.every(seat => Math.abs(seat.top - seats[0].top) < 1) ? 'row' :
                seats.every((seat, i) => i < Math.ceil(seats.length / 2) ? seat.right <= current.left : seat.left >= current.right)
                    ? 'council' : 'stacked',
            fullWidth: Math.abs(bounds(board).width - game.width) < 1,
            fits: document.documentElement.scrollWidth <= innerWidth && bounds(board).bottom <= innerHeight &&
                bounds('#scoring').bottom <= innerHeight,
            iconVisible: bounds('#current-cue .cue-emblem').width > 0,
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
    const alignedScoreMarks = `[...document.querySelectorAll('.score-marks:not(:empty)')].every(group => {
        const icons = [...group.querySelectorAll('span > :is(b, img)')].map(icon => icon.getBoundingClientRect());
        const size = icons[0].width;
        return size > 0 && icons.every(icon => Math.abs(icon.width - size) < .1 && Math.abs(icon.height - size) < .1 &&
            icons.every(other => Math.abs(icon.top - other.top) < .1 || Math.abs(icon.top - other.top) >= size));
    })`;
    const hasHero = 'document.querySelector("#seats .hero-unlocked").checkVisibility()';
    const readTotals = `[...document.querySelectorAll('#seats .seat-vp')].map(node => node.textContent)`;
    const readHistory = `[...document.querySelectorAll('#score-history span')].map(node => node.textContent)`;
    const readObjectives = `[...document.querySelectorAll('#public-objectives li')].map(node =>
        node.firstElementChild.textContent)`;
    async function revealObjective(name) {
        if (!await operator.run('document.querySelector("#objective-dialog").open')) await click('#reveal-objective');
        assert.equal(await operator.run(`[...document.querySelector('#objective-catalog').options]
            .find(option => option.value === ${JSON.stringify(name)})?.label`), name);
        await operator.run(enter('#objective-name', name));
        await click('#objective-form button[type=submit]');
        await waitFor(async () => (await display.run(readObjectives)).some(text => text.includes(name)), 'revealed ' + name);
    }

    async function testScoring() {
        assert.deepEqual(await display.run(readTotals), Array(4).fill('0 VP'));
        await click('#record-score');
        await click('#save-score');
        await waitFor(async () => (await display.run(readTotals))[0] === '1 VP', 'public objective score');
        for (const page of [operator, display]) {
            assert.equal(await page.run(`document.querySelector('#public-objectives img').src ===
                document.querySelector('#seats .faction-icon').src`), true);
        }
        await click('#record-score');
        const options = `[...document.querySelector('#score-option').options].map(option => option.value)`;
        assert.deepEqual(await operator.run(options), ['Amass Wealth']);
        await operator.run(choose('#score-faction', 'Federation of Sol'));
        assert.deepEqual(await operator.run(options), ['Expand Borders', 'Amass Wealth']);
        await operator.run(choose('#score-faction', (await display.run(readSeats))[0].faction));
        await operator.run(choose('#score-kind', 'Scored and revealed secret'));
        assert.ok(!(await operator.run(options)).includes('Dictate Policy'));
        await operator.run(choose('#score-option', 'Become a Martyr'));
        await click('#save-score');
        assert.equal(await operator.run('document.querySelector("#score-dialog").open'), true);
        assert.equal((await display.run(readHistory)).length, 1);
        assert.equal((await operator.run(readHistory)).length, 1);
        await click('#score-revealed');
        await click('#save-score');
        await waitFor(async () => (await display.run(readTotals))[0] === '2 VP', 'revealed secret scored');
        await click('#record-score');
        await operator.run(choose('#score-kind', 'Other VP'));
        assert.ok((await operator.run(options)).includes('Imperial — Mecatol Rex'));
        await operator.run(choose('#score-option', 'Enter another name…'));
        await operator.run(enter('#score-source', 'Custodians token'));
        await operator.run(enter('#score-points', '2'));
        await click('#save-score');
        await waitFor(async () => (await display.run(readTotals))[0] === '4 VP', 'other award');
        assert.deepEqual(await display.run(`[...document.querySelectorAll('.score-marks span')]
            .map(mark => [mark.dataset.category, mark.childElementCount])`),
            [['first', 1], ['secret', 1], ['custodians', 2]]);
        await click('#show-history');
        assert.equal(await display.run('document.querySelector("#show-history").checkVisibility()'), false);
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
        for (const [type, category] of [['Agenda', 'agenda'], ['Relic', 'relic'], ['Custodians token', 'custodians']]) {
            await click('#record-score');
            await operator.run(choose('#score-kind', type));
            const name = {agenda: 'Holy Planet of Ixth', relic: 'Book of Latvinia', custodians: 'Custodians token'}[category];
            assert.ok(!(await operator.run(options)).includes('Mutiny'));
            await operator.run(choose('#score-option', name));
            await click('#save-score');
            await waitFor(() => display.run(`document.querySelector('.score-marks [data-category="${category}"]') !== null`),
                type + ' score marker');
            await click('#show-history');
            await click('#score-history button');
            assert.equal(await operator.run('document.querySelector("#score-kind").value'), category);
            assert.equal(await operator.run('document.querySelector("#score-option").value'), name);
            await click('#remove-score');
            await click('#history-dialog form button');
            await waitFor(async () => (await display.run(readHistory)).length === 2, 'remove ' + type);
        }
        const [holder, giver, second] = (await operator.run(readSeats)).map(seat => seat.faction);
        const supportOptions = `[...document.querySelector('#support-from').options].map(option => option.textContent)`;
        const supportIcons = `[...document.querySelectorAll('.score-marks [data-category="support"] img')].map(img => img.src)`;
        const logos = await display.run(`[...document.querySelectorAll('#seats .faction-icon')].map(img => img.src)`);
        for (const from of [giver, second]) {
            await click('#record-score');
            await operator.run(choose('#score-faction', holder));
            await operator.run(choose('#score-kind', 'Other VP'));
            await operator.run(choose('#score-option', 'Support for the Throne'));
            assert.equal(await operator.run('document.querySelector("#score-points").disabled'), true);
            assert.ok(!(await operator.run(supportOptions)).includes(holder));
            if (from === second) assert.ok(!(await operator.run(supportOptions)).includes(giver));
            await click('#save-score');
            assert.ok(await operator.run('document.querySelector("#score-dialog").open'));
            await operator.run(choose('#support-from', from));
            await click('#save-score');
        }
        await waitFor(async () => (await display.run(readTotals))[0] === '4 VP', 'two supports');
        assert.equal(await operator.run(hasHero), false, 'Support VP do not unlock a hero');
        for (const page of [operator, display]) {
            assert.deepEqual(await page.run(supportIcons), logos.slice(1, 3));
            assert.ok(await page.run(alignedScoreMarks), 'Support and objective icons line up');
        }
        await click('#show-history');
        await click('#score-history button');
        assert.equal(await operator.run('document.querySelector("#support-from").selectedOptions[0].textContent'), second);
        await click('#save-score');
        await click('.return-support');
        await waitFor(async () => (await display.run(readTotals))[0] === '3 VP', 'return only one support');
        assert.deepEqual(await display.run(supportIcons), [logos[1]]);
        await click('.return-support');
        await click('#history-dialog form button');
        await waitFor(async () => (await display.run(readTotals))[0] === '2 VP', 'return remaining support');
        assert.deepEqual(await display.run(supportIcons), []);
        console.log('Support for the Throne icons and individual returns passed');
        await click('#record-score');
        await click('#save-score');
        await waitFor(async () => (await display.run(readTotals))[0] === '3 VP', 'third objective on TV');
        assert.equal(await display.run(hasHero), false, 'Hero stays on the operator screen');
        assert.equal(await operator.run(hasHero), true);
        await click('#show-history');
        await click('#score-history button');
        await click('#remove-score');
        await click('#history-dialog form button');
        await waitFor(async () => (await display.run(readTotals))[0] === '2 VP', 'third objective corrected on TV');
        assert.equal(await operator.run(hasHero), false);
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
        const shouldEnact = expected => operator.run('document.querySelector("#enact-law").checked')
            .then(actual => assert.equal(actual, expected));
        assert.equal(await operator.run(`document.querySelector('#agenda-catalog option[value="Mutiny"]')?.label`), 'Mutiny');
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
        await shouldEnact(false);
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
        await shouldEnact(true);
        await click('#confirm-outcome');
        await waitFor(async () => await display.run('document.querySelector("#agenda-result").textContent') ===
            'Confirmed · ' + order[2], 'table-confirmed outcome overrides the lead');
        for (const page of [operator, display]) {
            assert.equal(await page.run('document.querySelector("#law-summary li").innerText'), 'Minister of War · ' + order[2]);
        }
        const minister = 'Minister of War · ' + order[2] + ' · Round 1';
        assert.equal(await display.run('document.querySelector("#show-laws").checkVisibility()'), false);
        await click('#show-laws');
        assert.deepEqual(await display.run(readLaws), [minister]);
        await operator.run('document.querySelector("#active-laws button").click()');
        const opened = '#agenda-history details[open]';
        assert.match(await operator.run(`document.querySelector('${opened}').innerText`), /Enacted · Active law/);
        assert.equal(await operator.run(`document.querySelectorAll('${opened} li').length`), order.length);
        assert.equal(await operator.run(`document.querySelectorAll('${opened} strong').length`), 0,
            'votes for the unconfirmed leader earn no Agenda Win');
        await operator.run('document.querySelector("#agenda-history details:last-child summary").click()');
        const mutiny = await operator.run('document.querySelector("#agenda-history details:last-child").innerText');
        assert.ok(mutiny.includes('Speaker tie-break by ' + order.at(-1)));
        assert.ok(mutiny.includes(order[0] + ' · For · 4'));
        assert.ok(mutiny.includes(order[1] + ' · Abstained'));
        assert.ok(mutiny.includes(order[2] + ' · Against · 4 · Agenda Win'));
        await click('#laws-dialog button');
        await operator.run(enter('#agenda-name', 'Custom test agenda'));
        await operator.run(choose('#agenda-mode', 'Custom outcomes'));
        await operator.run(enter('#agenda-options', 'Primor\nprimor'));
        await click('#start-vote');
        assert.equal(await operator.run('document.querySelector("#agenda-options").validity.valid'), false);
        await operator.run(enter('#agenda-name', 'Demilitarized Zone'));
        assert.equal(await operator.run('document.querySelector("#agenda-mode").disabled'), true);
        assert.equal(await operator.run('document.querySelector("#agenda-options").disabled'), true);
        await click('#start-vote');
        await waitForCues(order[0], order[1]);
        const planets = await operator.run(`[...document.querySelector('#ballot-outcome').options].map(option => option.value)`);
        assert.ok(planets.includes('Primor') && planets.includes('Quann'));
        assert.ok(!planets.includes("Hope's End") && !planets.includes('Mecatol Rex'));
        await cast('Primor', 3);
        for (let i = 1; i < order.length; i++) await click('#abstain');
        await tally('Primor 3');
        await click('#agenda-ballots button');
        await cast('Quann', 2);
        await tally('Quann 2');
        assert.equal(await operator.run('document.querySelector("#agenda-winner").value'), 'Quann');
        await shouldEnact(true);
        await click('#confirm-outcome');
        const research = 'Demilitarized Zone · Quann · Round 1';
        await waitFor(async () => isDeepStrictEqual(await display.run(readLaws), [minister, research]), 'two active laws');
        await operator.run(enter('#agenda-name', 'Fleet Regulations'));
        await click('#start-vote');
        await cast('For', 5);
        for (let i = 1; i < order.length; i++) await click('#abstain');
        await shouldEnact(true);
        await operator.run(choose('#agenda-winner', 'Against'));
        await shouldEnact(false);
        await operator.run(choose('#agenda-winner', 'For'));
        await shouldEnact(true);
        await click('#enact-law');
        await click('#confirm-outcome');
        await waitFor(async () => (await display.run(readAgendas)).length === 4, 'manual enactment override');
        assert.deepEqual(await display.run(readLaws), [minister, research]);
        await operator.run(enter('#agenda-name', 'Judicial Abolishment'));
        await click('#start-vote');
        await waitForCues(order[0], order[1]);
        await cast('Minister of War', 6);
        for (let i = 1; i < order.length; i++) await click('#abstain');
        await operator.run(choose('#repeal-law', minister));
        await click('#confirm-outcome');
        await waitFor(async () => isDeepStrictEqual(await display.run(readLaws), [research]), 'live repeal on TV');
        assert.equal(await display.run('document.querySelectorAll("#law-summary li").length'), 1);
        assert.equal(await display.run('document.querySelector("#laws-dialog").open'), false);
        const records = await display.run(readAgendas);
        assert.equal(records.length, 5);
        assert.match(records[0], /Repealed Minister of War/);
        assert.match(records[3], /Enacted · Repealed by Judicial Abolishment in round 1/);
        assert.deepEqual(await operator.run(readAgendas), records);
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
            await operator.run(choose('#score-option', 'Enter another name…'));
            await operator.run(enter('#score-source', 'Table award'));
        } else {
            await operator.run(choose('#score-option', 'Amass Wealth · 1 VP'));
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
            assert.equal((await operator.run(readAgendas)).length, 5);
            await click('#laws-dialog button');
            await testPortableSave('Strategy');
            console.log('Enactment, repeal, agenda history and round-trip restore passed');
        }
        const balances = Array(8).fill('');
        if (agenda) {
            for (const number of [1, 2, 3]) balances[number - 1] = '1 TG';
            await click('#strategy-picker button');
            await waitFor(async () => (await display.run(readGoods))[0] === '+1 TG', 'Leadership pays its picker');
            await click('#undo-strategy-pick');
        }
        await waitFor(async () => isDeepStrictEqual(await display.run(readGoods), balances), 'unpicked card balances');
        console.log('Status checklist and ' + (agenda ? 'Agenda' : 'direct Strategy') + ' transition passed');
    }

    async function testExpedition() {
        assert.equal(await display.run('document.querySelector("#galactic-event-display").textContent'), 'Galactic Event · Total War');
        const fracture = 'document.querySelector("#fracture-status").textContent';
        async function claim(index, faction) {
            await click('#expedition-claims button:nth-child(' + (index + 1) + ')');
            await operator.run(choose('#expedition-owner', faction));
        }
        await click('#show-expedition');
        await display.run('document.querySelector("#show-expedition").click()');
        await claim(0, 'Arborec');
        await waitFor(() => display.run(fracture + '.includes("A 1 or 10")'), 'first Fracture roll');
        assert.match(await display.run('document.querySelector("#expedition-claims button").title'), /Spend 5 resources · Arborec/);
        assert.ok(await operator.run('document.querySelector("#seats .breakthrough").checkVisibility()'));
        assert.equal(await display.run('document.querySelector("#seats .breakthrough").checkVisibility()'), false);
        await claim(1, 'Arborec');
        await claim(2, 'Argent Flight');
        assert.match(await operator.run(fracture), /Arborec gained a Breakthrough/);
        await click('#fracture-miss');
        assert.match(await operator.run(fracture), /Argent Flight gained a Breakthrough/);
        await click('#fracture-miss');
        assert.match(await operator.run(fracture), /is out/);
        await operator.run(choose('#unlock-breakthrough', 'Federation of Sol'));
        await click('#breakthrough-form button');
        assert.match(await operator.run(fracture), /Federation of Sol gained a Breakthrough/);
        await click('#fracture-enters');
        for (const [offset, faction] of ['Last Bastion', 'The Nomad', 'Federation of Sol'].entries()) {
            await claim(offset + 3, faction);
        }
        const claims = `[...document.querySelectorAll('#expedition-claims button')].map(row => row.title)`;
        const costs = ['Spend 5 resources', 'Discard 2 action cards', 'Spend 5 influence',
            'Discard 1 unscored secret objective', 'Exhaust 1 technology specialty planet', 'Spend 3 trade goods'];
        const expected = ['Arborec', 'Arborec', 'Argent Flight', 'Last Bastion', 'The Nomad', 'Federation of Sol']
            .map((faction, index) => costs[index] + ' · ' + faction);
        await waitFor(async () => isDeepStrictEqual(await display.run(claims), expected), 'all six claims on the TV');
        await waitFor(() => display.run(fracture + ' === "The Fracture is in play."'), 'Fracture remains in play');
        assert.equal(await operator.run('document.querySelector("#fracture-controls").hidden'), true);
        await click('#expedition-dialog form[method=dialog] button');
        await display.run('document.querySelector("#expedition-dialog form[method=dialog] button").click()');
        console.log('Galactic Event, Expedition Slices, Breakthroughs and Fracture rolls passed');
    }

    async function testGameResult([winner, speaker, firstVoter, abstainer, tieWinner], operator, display, browserContextId) {
        const click = selector => operator.run(`document.querySelector(${JSON.stringify(selector)}).click()`);
        const prompt = 'document.querySelector("#winner-target-status").textContent';
        assert.equal(await operator.run(prompt), '');
        await click('#record-score');
        await operator.run(choose('#score-faction', winner));
        await operator.run(choose('#score-kind', 'Other VP'));
        await operator.run(choose('#score-option', 'Enter another name…'));
        await operator.run(enter('#score-source', 'Final award'));
        await operator.run(enter('#score-points', '10'));
        await click('#save-score');
        assert.equal(await display.run('document.querySelector("#winner-splash").hidden'), true);
        assert.equal(await operator.run(prompt), '10 VP target reached.');
        assert.equal(await display.run(prompt), '');
        await click('#confirm-game-result');
        await click('#winner-form .cancel-score');
        assert.equal(await operator.run('document.querySelector("#winner-dialog").open'), false);
        assert.equal(await display.run('document.querySelector("#winner-splash").hidden'), true);
        await click('#show-game-history');
        assert.equal(await operator.run('document.querySelector("#empty-game-history").hidden'), false);
        await click('#game-history form button');
        assert.equal(await operator.run(prompt), '10 VP target reached.');
        await click('#confirm-game-result');
        await click('#winner-form button[type=submit]');
        const title = 'document.querySelector("#winner-title")?.textContent';
        const duration = 'document.querySelector("#winner-time").textContent';
        await waitFor(() => display.run(title + ' === ' + JSON.stringify(winner + ' wins')), 'confirmed winner on TV');
        assert.equal(await display.run('document.querySelector("#game").getClientRects().length'), 0,
            'finished game no longer occupies the Table Display');
        const portraitLoaded = file => `(() => {
            const image = document.querySelector('#winner-portrait');
            return image.currentSrc.endsWith('/' + ${JSON.stringify(file)}) && image.naturalWidth > 0;
        })()`;
        await waitFor(() => display.run(portraitLoaded('sheets/Arborec.webp')), 'winner portrait on TV');
        const page = 'document.querySelector("#recap-pages select")';
        await click('#recap-next');
        await waitFor(() => display.run(page + '.selectedIndex === 1'), 'shared race chart');
        assert.ok(await display.run('document.querySelectorAll(".recap-race polyline").length >= 4'));
        await display.run('document.body.dispatchEvent(new KeyboardEvent("keydown", {key:"ArrowRight", bubbles:true}))');
        await waitFor(() => operator.run(page + '.selectedIndex === 2'), 'TV navigation reflected on laptop');
        const count = await display.run(page + '.length');
        assert.ok(count >= 8);
        for (let i = 2; i < count; i++) {
            assert.ok(await display.run('document.querySelector("#recap-plot").childElementCount > 0'));
            assert.ok(await display.run('document.querySelector("#winner-splash").getBoundingClientRect().bottom <= innerHeight'),
                'TV page fits ' + await display.run(page + '.selectedOptions[0].text'));
            await click('#recap-next');
            await waitFor(() => display.run(page + '.selectedIndex === ' + ((i + 1) % count)), 'advance recap');
        }
        const time = await display.run(duration);
        assert.match(time, /^2 rounds · \d{2}:\d{2}:\d{2} play time$/);
        assert.ok(!time.includes('00:00:00'));
        await operator.send('Page.reload');
        await waitFor(() => operator.run(title + ' === ' + JSON.stringify(winner + ' wins')), 'saved Game Result after reload');
        assert.equal(await operator.run(duration), time);
        await waitFor(() => operator.run(portraitLoaded('sheets/Arborec.webp')), 'saved winner portrait');
        await click('#show-game-history');
        await click('#game-history-list button');
        await click('#result-stats summary');
        const stats = await operator.run('[...document.querySelectorAll("#result-faction-stats section")].map(row => row.innerText)');
        assert.match(stats[0], /Final award · 10 VP/);
        assert.match(stats[0], /Action turns · 1 · Total ((?!00:00:00)\d{2}:\d{2}:\d{2}) · Average \1/);
        assert.match(stats.find(row => row.startsWith(speaker + ' · ')), /Rounds as Speaker · 2/);
        const statsFor = faction => stats.find(row => row.startsWith(faction + ' · '));
        assert.match(statsFor(firstVoter), /Ballots cast · 5 · Votes cast · 22 · Agenda Wins · 3/);
        assert.match(statsFor(abstainer), /Ballots cast · 0 · Votes cast · 0 · Agenda Wins · 0/);
        assert.match(statsFor(tieWinner), /Ballots cast · 1 · Votes cast · 4 · Agenda Wins · 1/);

        await click('#correct-saved-result');
        await operator.run(choose('#correct-winner', speaker));
        await operator.run(enter('#correct-vp input[name="vp-0"]', '9'));
        await operator.run(enter('#correct-vp input[name="vp-1"]', '10'));
        await click('#correct-result-form button[type=submit]');
        await waitFor(() => display.run(title + ' === ' + JSON.stringify(speaker + ' wins')), 'corrected result on TV');
        await waitFor(() => display.run(portraitLoaded('sheets/Sol.webp')), 'corrected winner portrait');
        await click('#show-game-history');
        await click('#game-history-list button');
        const directory = await mkdtemp(join(tmpdir(), 'extracomputer-winner-'));
        try {
            await browser.send('Browser.setDownloadBehavior', {browserContextId, behavior: 'allow', downloadPath: directory});
            await operator.run(`{
                window.imageText = [];
                const fill = CanvasRenderingContext2D.prototype.fillText;
                CanvasRenderingContext2D.prototype.fillText = function (text, ...coordinates) {
                    window.imageText.push(text);
                    return fill.call(this, text, ...coordinates);
                };
            }`);
            await click('#download-winner-image');
            const filename = await waitFor(async () => (await readdir(directory)).find(name => name.endsWith('.png')), 'winner PNG');
            const png = await readFile(join(directory, filename));
            assert.equal(png.subarray(1, 4).toString(), 'PNG');
            assert.deepEqual(await operator.run('window.imageText'), await operator.run(`[
                ${title}, ${duration},
                ...[...document.querySelectorAll('#final-standings li')].flatMap(row =>
                    [row.querySelector('span').textContent, row.querySelector('strong').textContent]),
            ]`));
        } finally {
            await browser.send('Browser.setDownloadBehavior', {browserContextId, behavior: 'default'});
            await rm(directory, {recursive: true, force: true});
        }
        console.log('Winner confirmation, Game History, statistics, correction and PNG download passed');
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
                heading: ['#round', '#phase', '#target', '#turn-clock', '#game-clock'].map(id => document.querySelector(id)).map(el => el.textContent),
                expedition: [...document.querySelectorAll('#expedition-claims button')].map(row => row.title),
                fracture: document.querySelector('#fracture-status').textContent,
                event: document.querySelector('#galactic-event-display').textContent,
                scorers: [...document.querySelectorAll('#public-objectives img')].map(el => el.alt),
            })`;
            const expected = await display.run(snapshot);
            const mapTiles = `[...document.querySelectorAll('#game-map .map-tile')].map(el => el.getAttribute('aria-label'))`;
            const expectedMap = await operator.run(mapTiles);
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

            assert.deepEqual(await laptop.run(mapTiles), expectedMap);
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
                await laptop.run('document.querySelector("#show-laws").click()');
                await laptop.run('document.querySelector("#agenda-history summary").click()');
                assert.match(await laptop.run('document.querySelector("#agenda-history details[open]").innerText'),
                    /Repealed Minister of War/);
                await laptop.run('document.querySelector("#laws-dialog button").click()');
                await testGameResult(factions.slice(0, 5), laptop, tv, fresh.browserContextId);
                assert.equal(await tv.run('document.querySelector("dialog[open]") === null'), true);
                await resetGame(laptop, tv);
                await laptop.run('document.querySelector("#show-game-history").click()');
                await laptop.run('document.querySelector("#game-history-list button").click()');
                assert.equal(await laptop.run('document.querySelector("#winner-splash").hidden'), false);
                await upload(path);
                await waitFor(() => laptop.run('!document.querySelector("#game").hidden'), 'restore exits Game History');
                assert.deepEqual(await laptop.run(snapshot), expected);
                await waitFor(async () => isDeepStrictEqual(await tv.run(readGoods), await display.run(readGoods)),
                    'trade goods restored on the Table Display');
                await laptop.run(`{
                    const buttons = document.querySelectorAll('#strategy-picker button');
                    for (const number of [1, 4, 5, 6, 7]) buttons[number - 1].click();
                    document.querySelector('#start-action').click();
                }`);
                assert.deepEqual(await laptop.run("JSON.parse(localStorage.getItem('extracomputer.rebuild.game')).strategyTradeGoods"),
                    [0, 2, 2, 0, 0, 0, 0, 1], 'claimed goods clear and unpicked cards accumulate');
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
            assert.equal(await laptop.run('document.querySelector("#convert-firmament").textContent'), 'Undo conversion');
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
            await laptop.run(`{
                const key = 'extracomputer.rebuild.game';
                const game = JSON.parse(localStorage.getItem(key));
                game.speaker = game.passedSeats[0];
                game.scores = [1, 1, 1, 2].map((points, index) => ({
                    seat: game.speaker, kind: 'public', source: 'Objective ' + index, points,
                }));
                localStorage.setItem(key, JSON.stringify(game));
            }`);
            await waitFor(() => tv.run(`document.querySelectorAll('.display-seat:has(.speaker):has(.seat-passed) .score-marks b').length === 4`),
                'passed Speaker with three Stage I and one Stage II objectives');
            for (const [width, height] of tvSizes) {
                await tv.send('Emulation.setDeviceMetricsOverride', {width, height, deviceScaleFactor: 1, mobile: false});
                assert.ok(await tv.run(`(() => {
                    const seat = document.querySelector('.display-seat:has(.speaker)');
                    const passed = seat.querySelector('.seat-passed');
                    const text = document.createRange();
                    text.selectNodeContents(passed);
                    const speaker = seat.querySelector('.speaker').getBoundingClientRect();
                    const name = seat.querySelector('.faction-name').getBoundingClientRect();
                    const clock = seat.querySelector('.action-total').getBoundingClientRect();
                    return speaker.height > 0 && speaker.top >= seat.getBoundingClientRect().top &&
                        speaker.bottom <= name.top && name.bottom <= clock.top &&
                        text.getClientRects().length === 1 &&
                        passed.getBoundingClientRect().right <= seat.querySelector('.score-marks').getBoundingClientRect().left;
                })()`), 'Speaker above the faction, clock and Passed beside the score marks at ' + width);
            }
            // Stress the shared display with a full public deck and six scorers per objective.
            await laptop.run(`{
                const key = 'extracomputer.rebuild.game';
                const game = JSON.parse(localStorage.getItem(key));
                game.objectives = [1, 2].flatMap(points => publicObjectiveCatalog
                    .filter(card => card.stage === points).slice(0, 5).map(({name}) => ({name, points})));
                game.scores = game.seats.flatMap((_, seat) => game.objectives.map(({name, points}) =>
                    ({seat, round: 1, phase: 'Action', kind: 'public', source: name, points})));
                for (const category of ['agenda', 'relic', 'custodians', 'other']) {
                    game.scores.push({seat: 0, round: 1, phase: 'Action', kind: 'other', category, source: category, points: 1});
                }
                for (const source of ['A', 'B', 'C']) {
                    game.scores.push({seat: 0, round: 1, phase: 'Action', kind: 'secret', source, points: 1});
                }
                localStorage.setItem(key, JSON.stringify(game));
            }`);
            await waitFor(() => tv.run('document.querySelectorAll("#public-objectives img").length === 60'), 'ten full objectives');
            for (const [width, height] of tvSizes) {
                await tv.send('Emulation.setDeviceMetricsOverride', {width, height, deviceScaleFactor: 1, mobile: false});
                assert.ok((await tv.run(readWideLayout)).fits, 'ten objectives at ' + width);
                assert.ok(await tv.run(alignedScoreMarks), 'mixed score icons line up at ' + width);
                assert.ok(await tv.run(`[...document.querySelectorAll('#public-objectives li')].every(li => {
                    const box = li.getBoundingClientRect();
                    return [...li.querySelectorAll('img')].every(icon => {
                        const rect = icon.getBoundingClientRect();
                        return rect.left >= box.left && rect.right <= box.right && rect.bottom <= box.bottom;
                    });
                })`));
            }
            const readLawSummary = `[...document.querySelectorAll('#law-summary li')].map(row =>
                [row.textContent.trim(), row.querySelector('img')?.alt ?? null])`;
            await laptop.run(`{
                const key = 'extracomputer.rebuild.game';
                const game = JSON.parse(localStorage.getItem(key));
                const record = (name, mode, outcomes) => ({
                    name, mode, outcomes, round: game.round, speaker: game.speaker,
                    ballots: game.seats.map((_, index) => index === 0 ? {outcome: outcomes[0], votes: 1} : null),
                    ruling: {outcome: outcomes[0], tieBreak: false, enacted: true},
                });
                const names = [...document.querySelectorAll('#seats .faction-name')].map(row => row.textContent);
                game.agendas = [record('Fleet Regulations', 'ForAgainst', ['For', 'Against']),
                    record('Minister of War', 'ElectPlayer', names)];
                localStorage.setItem(key, JSON.stringify(game));
                window.dispatchEvent(new StorageEvent('storage', {key, storageArea: localStorage}));
            }`);
            const minister = expected.seats[0].faction;
            const fullSummary = [['Fleet Regulations · For', null], ['Minister of War · ' + minister, null]];
            assert.deepEqual(await laptop.run(readLawSummary), fullSummary);
            await waitFor(async () => isDeepStrictEqual(await tv.run(readLawSummary),
                [['Fleet Regulations', null], ['Minister of War', minister]]), 'TV Action Phase law summary');
            await laptop.run(`{
                const key = 'extracomputer.rebuild.game';
                const game = JSON.parse(localStorage.getItem(key));
                game.phase = 'Status';
                localStorage.setItem(key, JSON.stringify(game));
            }`);
            await waitFor(async () => isDeepStrictEqual(await tv.run(readLawSummary),
                [['Fleet Regulations', null], ['Minister of War · ' + minister, null]]), 'TV Status Phase law summary');
            console.log('Portable save, invalid files, fresh browser restore and continued play passed');
        } finally {
            laptop?.close();
            tv?.close();
            await browser.send('Target.disposeBrowserContext', fresh);
            await browser.send('Browser.setDownloadBehavior', {browserContextId, behavior: 'default'});
            await rm(directory, {recursive: true, force: true});
        }
    }

    const resetGame = async (operator, display) => {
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
        const assignments = count === 6 ? ['The Ral Nel Consortium', 'Deepwrought Scholarate',
            'Universities of Jol-Nar', 'Mahact Gene-Sorcerers', 'Naalu Collective', 'Naaz-Rokha Alliance']
            : factions.slice(0, count);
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

        await click('#start-game');
        assert.equal(await operator.run('document.querySelector("#objective-dialog").open'), true);
        assert.equal(await operator.run('document.querySelector("#objective-stage").disabled'), true);
        await operator.run(enter('#objective-name', 'Become a Legend'));
        assert.equal(await operator.run('document.querySelector("#objective-form").checkValidity()'), false);
        await revealObjective('Expand Borders');
        assert.equal(await operator.run('document.querySelector("#objective-title").textContent'), 'Reveal Stage I objective 2 of 2');
        await operator.run(enter('#objective-name', ' expand  borders '));
        assert.equal(await operator.run('document.querySelector("#objective-form").checkValidity()'), false);
        await click('#objective-form .cancel-score');
        await click('#start-game');
        await revealObjective('Amass Wealth');
        assert.deepEqual(await display.run(readObjectives), ['1 VP Expand Borders', '1 VP Amass Wealth']);
        if (count === 5) await operator.run(enter('#galactic-event', 'Total War'));
        assert.match(await display.run('document.querySelector("#game").innerText'), new RegExp(targetVP + ' VP target'));
        await operator.run('document.querySelector("#start-game").click()');
        if (count === 6) await reopenDisplay();
        for (const page of [operator, display]) {
            await waitFor(() => page.run('document.querySelector("#phase")?.textContent === "Strategy Phase"'), 'Strategy Phase');
            assert.match(await page.run('document.querySelector("#game").innerText'), /Round 1/);
            assert.deepEqual(await page.run(readSeats), expected);
            assert.equal(await page.run('document.querySelector("#galactic-event-display").hidden'), count !== 5);
            await waitFor(() => page.run(`[...document.querySelectorAll('#seats img')]
                .every(icon => icon.naturalWidth > 0)`), 'visible faction symbols');
            assert.deepEqual(page.errors, []);
        }
        assert.ok(await display.run('document.querySelector("#strategy-board").checkVisibility() && document.querySelector("#seats").hidden'));
        assert.deepEqual(await display.run(readGoods), Array(8).fill(''));
        assert.deepEqual(await display.run(`[...document.querySelectorAll('#strategy-board strong')].map(node => node.textContent)`),
            await operator.run(`[...document.querySelectorAll('#strategy-picker button')].map(node => node.textContent)`));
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
            assert.equal(await operator.run('document.querySelector("#politics-speaker").open'), false,
                'Strategy picks never prompt for Speaker');
            if (cards[index] === 3) {
                const speaker = count === 4 ? 1 : first;
                assert.match((await display.run(readSeats))[speaker].details, /Speaker/);
                if (count === 4) {
                    await click('#strategy-corrections summary');
                    await click('#undo-strategy-pick');
                    await click('#strategy-corrections summary');
                    await click('#strategy-picker button:nth-child(3)');
                    assert.equal(await operator.run('document.querySelector("#politics-speaker").open'), false);
                }
            }
            handSizes[seat]++;
            await waitFor(async () => isDeepStrictEqual((await display.run(readClockwiseCards)).map(hand => hand.length), handSizes),
                'the assigned card on the TV');
            assert.equal(await display.run(`document.querySelector('#strategy-board li:nth-child(${cards[index]}) span').textContent`), assignments[seat]);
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
                await operator.run(`{
                    const key = 'extracomputer.rebuild.game';
                    const saved = JSON.parse(localStorage.getItem(key));
                    saved.speakerBeforePolitics = saved.speaker;
                    saved.speaker = 0;
                    localStorage.setItem(key, JSON.stringify(saved));
                }`);
                await operator.send('Page.reload');
                await waitFor(async () => isDeepStrictEqual(await operator.run(readCues),
                    [assignments[order[index + 1]], assignments[order[index + 2]]]), 'picking order restored after a reload');
                assert.deepEqual((await operator.run(readCards)).map(hand => hand.length), handSizes);
                assert.match((await operator.run(readSeats))[first].details, /Speaker/,
                    'loading an old Strategy save restores the Speaker before Politics');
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
                seat.faction === assignments[1]).details.includes('Speaker'), 'removing Politics leaves Speaker in place');
            await operator.run(choose('#strategy-pick-3', '3 Politics'));
            assert.equal(await operator.run('document.querySelector("#politics-speaker").open'), false);
            await operator.run(choose('#strategy-pick-3', '6 Warfare'));
            initiative = [0, 2, 3, 4, 1];
        } else {
            initiative = [4, 1, 3, 0, 2, 5];
            assert.match(await operator.run('document.querySelector("#initiative-order li").textContent'), /Initiative 0/);
        }
        const expectedOrder = initiative.map(seat => assignments[seat]);
        await waitFor(async () => isDeepStrictEqual(await display.run(`[...document.querySelectorAll('#strategy-initiative li')].map(node => node.textContent)`), expectedOrder),
            'initiative review on the TV');
        assert.deepEqual(await operator.run(readInitiative), expectedOrder);
        assert.ok(await display.run('document.querySelector("#strategy-board").getBoundingClientRect().bottom <= innerHeight'),
            'the review and assigned cards fit on a 1080p Table Display');
        assert.deepEqual(await display.run(splitFactionWords), [], 'whole words on the strategy board');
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

        for (const [width, height] of tvSizes) {
            await displaySize(width, height);
            assert.ok(await display.run(readEqualSeatSizes), 'equal faction panels in Action for ' + count + ' seats at ' + width);
        }
        await displaySize(1920, 1080);

        if (count === 6) {
            for (const page of [operator, display]) {
                await page.run(`document.querySelectorAll('.seat-vp').forEach(el => el.textContent = '10 VP')`);
                for (const width of [280, 320, 390, 580, 960, 1280, 1920]) {
                    await page.send('Emulation.setDeviceMetricsOverride', {width, height: 900, deviceScaleFactor: 1, mobile: false});
                    assert.deepEqual(await page.run(splitFactionWords), [], 'whole faction words at ' + width);
                    assert.ok(await page.run(`[...document.querySelectorAll('.seat-heading')].every(el =>
                        el.scrollWidth <= el.clientWidth + 1)`), 'names and VP fit at ' + width);
                }
                await page.run(`document.querySelectorAll('.seat-vp').forEach(el => el.textContent = '0 VP')`);
            }
            await operator.send('Emulation.clearDeviceMetricsOverride');
            for (const [width, height] of tvSizes) {
                await displaySize(width, height);
                if (width === 3840) {
                    await waitFor(() => display.run(`(() => {
                        const icon = document.querySelector('#current-cue .cue-emblem');
                        const size = icon.getBoundingClientRect().width;
                        return icon.complete && icon.naturalWidth >= 400 && size >= 500 &&
                            size <= Math.round(icon.naturalWidth * 1.35);
                    })()`), 'high-resolution active faction emblem at 4K');
                }
                assert.deepEqual(await display.run(readWideLayout), {
                    layout: 'council', fullWidth: true, fits: true, iconVisible: true,
                });
            }
            await displaySize(1920, 1080);
        }

        if (count === 5) {
            await testExpedition();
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
            await waitFor(() => display.run('document.querySelector("#turn-clock").textContent !== "00:00:00"'),
                'a timed Action turn');
            await click('#pass-action-turn');
            await finishStatus(true);
            await testGameResult(assignments, operator, display, browserContextId);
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

            await click('#action-card-3');
            assert.equal(await operator.run('document.querySelector("#politics-speaker").open'), true);
            assert.equal(await display.run('document.querySelector("#politics-speaker").open'), false);
            await click('#politics-speaker form button');
            assert.equal(await operator.run('document.querySelector("#action-card-3").getAttribute("aria-pressed")'), 'false');
            await click('#action-card-3');
            await click('#speaker-choices button');
            await waitFor(async () => {
                const seats = await display.run(readSeats);
                const cards = await display.run(readCards);
                return seats[0].details.includes('Speaker') && cards[2].includes('3 Politics · Played');
            }, 'playing Politics updates Speaker and the played card on the TV');
            await click(undo);
            await waitFor(async () => {
                const seats = await display.run(readSeats);
                const cards = await display.run(readCards);
                return seats[2].details.includes('Speaker') && cards[2].includes('3 Politics');
            }, 'undo restores the Speaker and unplays Politics');

            await click('#action-corrections summary');
            await click('#action-played-3');
            assert.equal(await operator.run('document.querySelector("#politics-speaker").open'), true);
            await click('#politics-speaker form button');
            assert.equal(await operator.run('document.querySelector("#action-played-3").checked'), false);
            await click('#action-played-3');
            await click('#speaker-choices button');
            assert.equal(await operator.run('document.querySelector("#action-played-3").checked'), true);
            await click('#action-played-3');
            assert.match((await operator.run(readSeats))[2].details, /Speaker/, 'unmarking Politics restores Speaker');
            assert.equal(await operator.run('document.querySelector("#action-played-3").checked'), false);
            await click('#action-corrections summary');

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
            await waitFor(async () => (await display.run(readClocks))[0] >= 1, 'elapsed solo turn');
            const soloTotal = (await display.run(readClocks))[0];
            const priorTurn = await display.run(readTurn);
            await click(endTurn);
            await waitFor(async () => (await display.run(readTurn)) !== priorTurn, 'the last eligible faction started another turn');
            assert.deepEqual(await display.run(readCues), [arborec, null]);
            assert.ok((await display.run(readClocks))[0] >= soloTotal, 'solo turns keep accumulated time');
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

        await resetGame(operator, display);
        if (count === 5) {
            await click('#show-game-history');
            await click('#game-history-list button');
            assert.match(await operator.run('document.querySelector("#winner-title").textContent'), /Federation of Sol wins/);
            assert.equal(await display.run('document.querySelector("#winner-splash").hidden'), true);
            const shared = 'localStorage.getItem("extracomputer.rebuild.recap")';
            const before = await operator.run(shared);
            await click('#recap-next');
            assert.equal(await operator.run(shared), before, 'browsing Game History stays local');
            await click('#back-to-game');
            assert.equal(await operator.run('document.querySelector("#setup").hidden'), false);
        }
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
        assignments[0] = count === 6 ? 'The Firmament' : 'Clan of Saar';
        await operator.run(choose('#faction-1', assignments[0]));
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
        await click('#reveal-objective');
        for (const name of ['Expand Borders', 'Amass Wealth']) {
            await operator.run(enter('#objective-name', name));
            await click('#objective-form button[type=submit]');
        }
        assert.equal(await display.run('!document.querySelector("#game-map")'), true);
        await operator.run('document.querySelector("#start-game").click()');
        if (count === 6) await reopenDisplay();
        await waitFor(async () => isDeepStrictEqual(await display.run(readSeats), expected), 'reviewed draft on the Table Display');
        assert.equal(await display.run('document.querySelector("#phase").textContent'), 'Strategy Phase');
        if (count === 6) {
            for (const [width, height] of tvSizes) {
                await displaySize(width, height);
                assert.deepEqual(await display.run(readWideLayout), {
                    layout: 'arc', fullWidth: true, fits: true, iconVisible: true,
                });
            }
            await displaySize(390, 844);
            assert.ok(await display.run('document.documentElement.scrollWidth <= innerWidth'));
            assert.equal((await display.run(readWideLayout)).layout, 'stacked');
            await displaySize(1920, 1080);
            assert.equal((await display.run(readWideLayout)).layout, 'arc');
        }
        assert.equal(await display.run('document.querySelector("#game-map")'), null);
        assert.ok(await operator.run('document.querySelectorAll("#game-map .map-tile").length'));
        if (count === 6) {
            for (let index = 0; index < count; index++) {
                await operator.run(`document.querySelectorAll('#strategy-picker button')[${index}].click()`);
            }
            await click('#start-action');
            await waitFor(() => display.run('document.querySelector("#phase")?.textContent === "Action Phase"'), 'Action with an imported map');
            const borders = await display.run(`[...document.querySelectorAll('#seats li')].map(row => {
                const style = getComputedStyle(row);
                return {
                    nameVisible: row.querySelector('.player-name').checkVisibility(),
                    width: parseFloat(style.borderWidth),
                    color: style.borderColor,
                };
            })`);
            assert.ok(borders.every(border => !border.nameVisible && border.width >= 2));
            assert.equal(new Set(borders.map(border => border.color)).size, count);
            await operator.send('Emulation.setDeviceMetricsOverride', {
                width: 1366, height: 768, deviceScaleFactor: 1, mobile: false,
            });
            await operator.run('window.scrollTo(0, 0)');
            assert.ok(await operator.run(`['#current-cue .cue-emblem', '#next-faction', '#turn-clock', '#end-action-turn']
                .every(selector => {
                    const node = document.querySelector(selector);
                    const box = node.getBoundingClientRect();
                    return node.checkVisibility() && box.top >= 0 && box.bottom <= innerHeight;
                })`));
            assert.deepEqual(await display.run(`[...document.querySelectorAll('#seats .seat-rank')]
                .filter(node => node.checkVisibility()).map(node => node.textContent)`), ['1', '2', '3', '4', '5', '6']);
            await click('#game-menu summary');
            assert.equal(await operator.run('document.querySelector("#download-save").checkVisibility()'), true);
            await operator.send('Input.dispatchKeyEvent', {type: 'keyDown', key: 'Escape', code: 'Escape'});
            assert.equal(await operator.run('document.querySelector("#game-menu").open'), false);
            await revealObjective('Become a Legend');
            await click('#public-objectives li:last-child details summary');
            const confirmation = operator.nextEvent('Page.javascriptDialogOpening');
            const remove = click('#public-objectives li:last-child details button');
            assert.match((await confirmation).message, /Become a Legend/);
            await operator.send('Page.handleJavaScriptDialog', {accept: false});
            await remove;
            assert.deepEqual(await operator.run(readObjectives), ['1 VP Expand Borders', '1 VP Amass Wealth', '2 VP Become a Legend']);
            await click('#record-score');
            await operator.run(choose('#score-option', 'Become a Legend · 2 VP'));
            await click('#save-score');
            await waitFor(async () => (await display.run(readTotals))[0] === '2 VP', 'Stage II VP before export');
            await click('#record-score');
            await operator.run(choose('#score-kind', 'Scored and revealed secret'));
            await operator.run(choose('#score-option', 'Become a Martyr'));
            await click('#score-revealed');
            await click('#save-score');
            await waitFor(async () => (await display.run(readTotals))[0] === '3 VP', 'Stage II and a secret');
            assert.equal(await operator.run(hasHero), false, 'Stage II counts as one objective');
            await click('#show-history');
            await click('#score-history button');
            await click('#remove-score');
            await click('#history-dialog form button');
            await click('#convert-firmament');
            await waitFor(() => display.run('document.querySelector("#current-faction").textContent === "The Obsidian"'),
                'offline conversion on the Table Display');
            assert.ok(await operator.run(`document.querySelector('#game-map img[src$="obsidian.png"]') !== null`));
            await click('#action-card-1');
            assert.equal(await operator.run('document.querySelectorAll("#secondary-summary > div").length'), 5);
            await click('#wait-all-1');
            await click('#secondary-1-0-Follow');
            await click('#secondary-1-0-Decline');
            await click('#pass-action-turn');
            await waitFor(() => display.run('document.querySelectorAll(".action-total.deciding").length === 4'),
                'unanswered seats timed without player devices');
            const activeTotal = await display.run(readClocks);
            await waitFor(() => display.run('document.querySelector(".deciding").textContent !== "00:00:00"'),
                'live secondary time');
            assert.equal((await display.run(readClocks))[0], activeTotal[0]);
            for (const seat of [2, 3, 4, 5]) await click('#secondary-1-' + seat + '-Follow');
            assert.equal(await operator.run('document.querySelector("#secondary-summary").hidden'), true);
            assert.ok((await operator.run(readClocks))[0] >= 1, 'next player starts with their secondary time');
            await waitFor(async () => (await display.run(readSeats)).some(seat => seat.details.includes('Passed')),
                'a pass on the widescreen display after draft import');
            for (const [width, height] of tvSizes) {
                await displaySize(width, height);
                assert.deepEqual(await display.run(readWideLayout), {
                    layout: 'council', fullWidth: true, fits: true, iconVisible: true,
                });
            }
            await testPortableSave();
            await operator.send("Page.navigate", {url: "about:blank"});
            await waitFor(() => operator.run("location.href === 'about:blank'"), "operator closed");
            await operator.send("Page.navigate", {url: appUrl});
            await waitFor(() => operator.run('!!document.querySelector("#action-card-2")'), "next card after reload");
            await click('#action-card-2');
            assert.equal(await operator.run('document.querySelector("#wait-all-2").checked'), true);
            await click('#wait-all-2');
            await click('#action-card-2');
            for (let i = 1; i < count; i++) await click('#pass-action-turn');
            await waitForPhase('Status');
            await waitFor(async () => (await display.run(readStatus))[0]?.current, 'Status scoring after draft import');
            for (const [width, height] of tvSizes) {
                await displaySize(width, height);
                assert.ok(await display.run('document.querySelector("#status-guide").getBoundingClientRect().bottom <= innerHeight'));
                assert.ok((await display.run(readWideLayout)).fits);
            }
            await click('#custodians-removed');
            await waitFor(() => display.run('document.querySelector("#status-next").textContent.includes("Agenda")'),
                'Custodians removal recorded during Status');
            await displaySize(1920, 1080);
        }
        assert.deepEqual(operator.errors, []);
        assert.deepEqual(display.errors, []);
        await resetGame(operator, display);
        console.log('Reviewed TIdraft import passed for ' + count + ' seats');
    }
} finally {
    operator?.close();
    display?.close();
    await browser.send('Target.disposeBrowserContext', {browserContextId});
    browser.close();
}
