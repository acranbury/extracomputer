// Run only against a disposable Docker instance. Opening a room replaces the current room.
import assert from 'node:assert/strict';
import {waitFor, connect, choose, enter} from './browser-helpers.mjs';

const [port, origin] = process.argv.slice(2);
assert.ok(process.env.OPERATOR_KEY && origin && port);
const cdp = 'http://127.0.0.1:' + port + '/json/';
const browser = await connect(await (await fetch(cdp + 'version')).json());
const contexts = [];
async function page(url) {
    const {browserContextId} = await browser.send('Target.createBrowserContext');
    contexts.push(browserContextId);
    const {targetId} = await browser.send('Target.createTarget', {url: 'about:blank', browserContextId});
    const targets = await (await fetch(cdp + 'list')).json();
    const tab = await connect(targets.find(t => t.id === targetId));
    await tab.send('Runtime.enable');
    await tab.send('Page.navigate', {url});
    return tab;
}
try {
    const host = await page(origin + '/rebuild.html');
    const click = (tab, selector) => tab.run('document.querySelector(' + JSON.stringify(selector) + ').click()');
    const wait = (tab, expression) => waitFor(() => tab.run(expression), expression);
    await wait(host, 'document.querySelector("#setup")?.hidden === false');
    await host.run(choose('#seat-count', '5'));
    for (const [i, name] of ['Arborec', 'Federation of Sol', 'Argent Flight', 'Last Bastion', 'The Nomad'].entries()) {
        await host.run(choose('#faction-' + (i + 1), name));
        await host.run(choose('#color-' + (i + 1), ['Red', 'Blue', 'Green', 'Purple', 'Yellow'][i]));
    }
    await host.run(choose('#speaker', 'Seat 1 — Arborec'));
    await click(host, '#reveal-objective');
    for (const name of ['Expand Borders', 'Amass Wealth']) {
        await host.run(enter('#objective-name', name));
        await click(host, '#objective-form button[type=submit]');
    }
    await click(host, '#start-game');
    await click(host, '.save-controls button:last-child');
    await host.run(enter('dialog[open] input[type=password]', process.env.OPERATOR_KEY));
    await click(host, 'dialog[open] form button');
    const link = await wait(host, 'document.querySelector("dialog[open] a")?.href');
    await wait(host, 'document.querySelector("dialog[open] img").naturalWidth > 0');
    await click(host, 'dialog[open] form[method=dialog] button');
    const phone = await page(link);
    await phone.send('Emulation.setDeviceMetricsOverride', {width: 390, height: 844, deviceScaleFactor: 1, mobile: true});
    const has = text => wait(phone, 'document.body?.innerText.includes(' + JSON.stringify(text) + ')');
    await has('Choose your seat');
    await click(phone, '#controls button');
    const state = 'JSON.parse(localStorage["extracomputer.rebuild.game"])';
    await has('Your pick');
    assert.equal(await phone.run('document.querySelector("#score, #expedition")'), null);
    const second = await page(link);
    await wait(second, 'document.querySelector("#controls button")?.disabled');
    await click(phone, '#controls button');
    await has('Up now');
    for (let i = 2; i <= 5; i++) await click(host, '#strategy-picker button:nth-child(' + i + ')');
    await click(host, '#start-action');
    await has('Your turn');
    const options = 'document.querySelector("#score select")?.textContent';
    assert.ok(await phone.run(options + '.includes("Become a Martyr")'));
    assert.ok(!await phone.run(options + '.includes("Dictate Policy")'));
    await phone.run(choose('#expedition select', 'Spend 5 influence'));
    await click(phone, '#expedition button');
    await wait(phone, '!document.querySelector("#expedition select").textContent.includes("Spend 5 influence")');
    assert.deepEqual(await host.run(state + '.expedition'), {
        claims: [null, null, 0, null, null, null], unlocked: [0], pendingRolls: [0], fracture: false,
    });
    await phone.run(choose('#score select', 'Custodians token · 1 VP'));
    await click(phone, '#score button');
    await wait(phone, '!' + options + '.includes("Custodians token")');
    assert.deepEqual(await host.run(state + '.scores[0]'), {
        kind: 'other', source: 'Custodians token', category: 'custodians', seat: 0, phase: 'Action', round: 1, points: 1,
    });
    assert.equal(await phone.run('document.documentElement.scrollWidth'), 390);
    await click(second, '#controls button:nth-of-type(2)');
    await wait(second, 'document.body.innerText.includes("Up now")');
    await click(phone, '#controls button');
    await wait(host, 'document.querySelector("#action-card-1").ariaPressed === "true"');
    await has('Leadership secondary');
    await has('Waiting · Federation of Sol');
    const secondary = 'document.querySelector("#secondaries")';
    await wait(second, secondary + '?.innerText.includes("Follow")');
    assert.equal(await phone.run('document.querySelector("#secondaries button")'), null);
    await click(second, '#secondaries button');
    await has('Follow · Federation of Sol');
    await wait(host, 'document.querySelector("#secondary-summary").innerText.includes("Follow")');
    const third = await page(link);
    await wait(third, 'document.querySelector("#controls button")?.disabled');
    await click(third, '#controls button:nth-of-type(3)');
    await has('Waiting · Argent Flight');
    await wait(third, secondary + '?.innerText.includes("Follow")');
    await Promise.all([click(third, '#secondaries button'), click(second, '#secondaries button:last-child')]);
    await has('Follow · Argent Flight');
    await has('Decline · Federation of Sol');
    await has('All claimed seats responded');
    // Replay with two outstanding decisions. Advance the operator clock deterministically.
    await click(host, '#undo-action');
    await wait(second, secondary + '?.hidden');
    await click(host, '#action-card-1');
    await has('Waiting · Federation of Sol, Argent Flight');
    await host.run('window.testNow = Date.now(); Date.now = () => window.testNow; true');
    await click(phone, '#controls button');
    await has('Turn done');
    await wait(second, 'document.body.innerText.includes("Your decision time is running")');
    const frozen = await host.run(state + '.clock.turnMs');
    assert.deepEqual(await host.run(state + '.secondaryWait.pending'), [1, 2]);
    assert.equal(await host.run(state + '.activeSeat'), 0);
    assert.equal(await host.run(state + '.actionTurnNumber'), 1);
    await host.run('window.testNow += 3000');
    await click(second, '#secondaries button');
    await wait(host, state + '.secondaryWait?.pending.length === 1');
    assert.equal(await host.run(state + '.clock.turnMs'), frozen);
    assert.equal(await host.run(state + '.activeSeat'), 0);
    await host.run('window.testNow += 2000');
    await click(host, '#toggle-clocks');
    await has('Game paused');
    await host.run('window.testNow += 60000');
    await click(host, '#toggle-clocks');
    await wait(third, 'document.body.innerText.includes("Your decision time is running")');
    await host.run('window.testNow += 4000');
    await click(third, '#secondaries button:last-child');
    await wait(second, 'document.body.innerText.includes("Your turn")');
    assert.equal(await host.run(state + '.activeSeat'), 1);
    assert.equal(await host.run(state + '.actionTurnNumber'), 2);
    assert.deepEqual(await host.run(state + '.actionTiming.slice(0,3)'), [
        {turns: 1, ms: frozen}, {turns: 0, ms: 3000}, {turns: 0, ms: 9000},
    ]);
    assert.equal(await host.run(state + '.clock.turnMs'), 0);
    await click(host, '#undo-action');
    await has('Your turn');
    await click(host, '#action-card-1');
    await wait(second, secondary + '?.hidden');
    await click(host, '#action-card-1');
    await has('Waiting · Federation of Sol, Argent Flight');
    await click(host, '#end-action-turn');
    await has('Turn done');
    await click(host, '#undo-action');
    await has('Your turn');
    await click(second, '#secondaries button');
    await has('Waiting · Argent Flight');
    await click(host, '#end-action-turn');
    await has('Turn done');
    await click(host, '.save-controls button:last-child');
    await click(host, 'dialog[open] section div button:last-child');
    await wait(third, 'document.body.innerText.includes("Choose your seat")');
    await wait(second, 'document.body.innerText.includes("Your turn")');
    assert.equal(await host.run(state + '.actionTurnNumber'), 2);
    await click(host, 'dialog[open] form[method=dialog] button');
    await click(host, '#undo-action');
    await has('Your turn');
    await click(host, '#action-card-1');
    await wait(second, secondary + '?.hidden');
    await click(host, '#action-card-1');
    await has('Waiting · Federation of Sol');
    await wait(second, secondary + '?.innerText.includes("Follow")');
    await click(second, '#secondaries button');
    await has('Follow · Federation of Sol');
    await phone.run('location.reload()');
    await has('End turn');
    await host.run('location.reload()');
    await has('Game paused');
    assert.equal(await phone.run('document.querySelector("#score, #expedition")'), null);
    await click(host, '#toggle-clocks');
    await has('End turn');
    await has('Follow · Federation of Sol');
    await phone.run('for(let i=0;i<2;i++) document.querySelector("#controls button").click()');
    await has('Up now');
    assert.equal(await host.run(state + '.actionTurnNumber'), 2);
    await wait(second, secondary + '?.hidden');
    await click(host, '#undo-action');
    await has('Your turn');
    const patch = changes => host.run(`{
        const game = ${state};
        Object.assign(game, ${JSON.stringify(changes)});
        localStorage["extracomputer.rebuild.game"] = JSON.stringify(game);
        dispatchEvent(new StorageEvent("storage", {storageArea:localStorage}));
    }`);
    await patch({phase: 'Status', objectives: [{name: 'First', points: 1}, {name: 'Second', points: 2},
        {name: 'New reveal', points: 2}], statusReveal: 'New reveal'});
    await has('Status Phase');
    assert.ok(!await phone.run(options + '.includes("New reveal")'));
    assert.ok(!await phone.run(options + '.includes("Become a Martyr")'));
    await wait(second, 'document.body.innerText.includes("Status Phase")');
    await second.run(choose('#score select', 'First · 1 VP'));
    const revision = await second.run('document.querySelector("#score").dataset.revision');
    await phone.run(choose('#score select', 'Second · 2 VP'));
    await click(phone, '#score button');
    await has('3 VP');
    assert.ok(!await phone.run(options + '.includes("First ·")'));
    assert.deepEqual(await host.run(state + '.scores[1]'), {
        kind: 'public', source: 'Second', seat: 0, phase: 'Status', round: 1, points: 2,
    });
    await wait(second, 'document.querySelector("#score").dataset.revision === ' + JSON.stringify(revision));
    await click(second, '#score button');
    await wait(host, state + '.scores[2]?.source === "First"');
    await patch({statusDone: ['score']});
    await wait(phone, '!document.querySelector("#score")');
    await host.run(`{
        const game = ${state};
        delete game.statusDone;
        delete game.statusReveal;
        game.custodiansRemoved = true;
        game.phase = "Agenda";
        game.speaker = 4;
        localStorage["extracomputer.rebuild.game"] = JSON.stringify(game);
        dispatchEvent(new StorageEvent("storage", {storageArea:localStorage}));
    }`);
    await host.run(enter('#agenda-name', 'Mutiny'));
    await click(host, '#start-vote');
    await has('Your vote');
    await phone.run(choose('#controls select', 'For'));
    await phone.run(enter('#controls input', '12'));
    await wait(second, 'document.body.innerText.includes("Up now")');
    const beforeScore = await phone.run('lastRender');
    await second.run(choose('#score select', 'Mutiny · 1 VP'));
    await click(second, '#score button');
    await wait(phone, 'lastRender !== ' + JSON.stringify(beforeScore) + ' && document.querySelector("#controls input")?.value === "12" && document.querySelector("#controls select").value !== ""');
    await wait(host, state + '.scores[3]?.seat === 1');
    await click(phone, '#controls form button');
    await has('Up now');
    assert.deepEqual(await host.run(state + '.agenda.ballots'), [{outcome:'For', votes:12}]);
    assert.equal(await phone.run('document.documentElement.scrollWidth'), 390);
    await click(host, '.save-controls button:last-child');
    await click(host, 'dialog[open] section div button');
    await has('Choose your seat');
    await click(host, 'dialog[open] section > button');
    await has('Room unavailable');
    for (const tab of [host, phone, second, third]) assert.deepEqual(tab.errors, []);
    console.log('Room, claims, strategy, expeditions, scoring, card play, secondary timing, reconnect, double tap, undo, vote and release passed');
} finally {
    for (const browserContextId of contexts) await browser.send('Target.disposeBrowserContext', {browserContextId});
    browser.close();
}
