// Run against a disposable server.
import assert from 'node:assert/strict';
import {waitFor, connect, choose, enter} from './browser-helpers.mjs';

const [port, origin] = process.argv.slice(2);
assert.ok(origin && port);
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
    for (const [i, name] of ['The Firmament', 'Federation of Sol', 'Argent Flight', 'Last Bastion', 'The Nomad'].entries()) {
        await host.run(choose('#faction-' + (i + 1), name));
        await host.run(choose('#color-' + (i + 1), ['Red', 'Blue', 'Green', 'Purple', 'Yellow'][i]));
    }
    await host.run(choose('#speaker', 'Seat 1 — The Firmament'));
    assert.equal(await host.run('document.querySelector("#faction-1 option[value=Obsidian]")'), null);
    await click(host, '#reveal-objective');
    for (const name of ['Expand Borders', 'Amass Wealth']) {
        await host.run(enter('#objective-name', name));
        await click(host, '#objective-form button[type=submit]');
    }
    await click(host, '#start-game');
    await click(host, '.save-controls button:last-child');
    await click(host, 'dialog[open] form button');
    const link = await wait(host, 'document.querySelector("#player-link")?.href');
    assert.match(link, /\/player\.html#[a-z]+-[a-z]+-[a-z]+$/);
    const roomCode = new URL(link).hash.slice(1);
    const adminKey = await host.run('document.querySelector("#room-admin-key").value');
    assert.match(adminKey, /^[a-f0-9]{48}$/);
    assert.equal(await host.run('document.querySelector("#player-code").textContent'), roomCode);
    await wait(host, 'document.querySelector("dialog[open] img").naturalWidth > 0');
    await click(host, 'dialog[open] form[method=dialog] button');
    await host.run('sessionStorage.clear()');
    await host.send('Page.reload');
    await wait(host, 'document.querySelector("#player-link")?.href === ' + JSON.stringify(link));
    assert.equal(await host.run('document.querySelector("#room-admin-key").value'), adminKey);
    await wait(host, 'document.querySelector("#toggle-clocks")?.textContent === "Resume"');
    await click(host, '#toggle-clocks');
    const tvLink = await host.run('document.querySelector("#tv-link").href');
    assert.match(tvLink, /\/tv#[0-9]{4}$/);
    const otherHost = await page(origin + '/player.html');
    await wait(otherHost, 'typeof render === "function"');
    await otherHost.run(`{
        const ws = window.otherRoomSocket = new WebSocket('/room');
        ws.onopen = () => ws.send(JSON.stringify({create: true}));
        ws.onmessage = event => {
            const reply = JSON.parse(event.data);
            if (reply.resume) {
                window.otherRoom = reply;
                const seat = {name: "Separate table"};
                ws.send(JSON.stringify({view: {round: 1, phase: "Strategy", seats: [seat], cards: []}}));
            }
        };
    }`);
    const otherRoom = await wait(otherHost, 'window.otherRoom');
    assert.notEqual(otherRoom.link, link);
    assert.notEqual(otherRoom.tvLink, tvLink);
    assert.notEqual(otherRoom.adminKey, adminKey);
    assert.equal(otherRoom.archiveSession, undefined);
    for (const body of [{}, {key: adminKey}]) {
        const response = await fetch(origin + '/api/archive/session', {
            method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body),
        });
        assert.equal(response.status, 401);
    }
    const otherPlayer = await page(otherRoom.link);
    await wait(otherPlayer, 'document.body?.innerText.includes("Separate table")');
    assert.equal(await host.run('document.querySelector("#tv-code").textContent'), tvLink.split('#')[1]);
    const tv = await page(tvLink);
    const tvHas = text => wait(tv, 'document.body?.innerText.includes(' + JSON.stringify(text) + ')');
    await tvHas('Strategy Phase');
    assert.equal(await tv.run('document.querySelector("#operator-header").hidden'), true);
    assert.equal(await tv.run('localStorage.length'), 0);
    // A display connection receives only the display state and cannot claim a seat.
    const probe = await tv.send('Runtime.evaluate', {awaitPromise: true, expression: `new Promise(resolve => {
        const ws = new WebSocket('/room');
        ws.onopen = () => ws.send(JSON.stringify({watch: location.hash.slice(1)}));
        ws.onmessage = event => {
            const data = JSON.parse(event.data);
            if (Object.keys(data).join() !== 'display') return resolve(false);
            ws.send(JSON.stringify({claim: 0}));
        };
        ws.onclose = event => resolve(event.code === 4001);
    })`});
    assert.equal(probe.result.value, true);
    const phone = await page(link);
    await phone.send('Emulation.setDeviceMetricsOverride', {width: 390, height: 844, deviceScaleFactor: 1, mobile: true});
    const has = text => wait(phone, 'document.body?.innerText.includes(' + JSON.stringify(text) + ')');
    await has('Choose your seat');
    assert.equal(await phone.run('document.querySelector("#alert-settings").hidden'), true);
    await click(phone, '#controls button');
    const state = 'JSON.parse(localStorage["extracomputer.rebuild.game"])';
    await has('Your pick');
    await has('Turn alerts disabled');
    assert.equal(await phone.run('document.querySelector("#score, #expedition")'), null);
    const second = await page(origin + '/player.html');
    await wait(second, 'document.querySelector("#join")?.hidden === false');
    await second.run(enter('#join input', roomCode.toUpperCase().replaceAll('-', ' ')));
    await click(second, '#join button');
    await wait(second, 'document.querySelector("#controls button")?.disabled');
    await click(phone, '#controls button');
    await has('Up now');
    const admin = await page(link);
    await wait(admin, 'document.querySelector("#admin-link a")?.href');
    await click(admin, '#admin-link a');
    await wait(admin, 'location.search === "?admin=1" && document.querySelector("main input[type=password]")');
    await admin.run(enter('main input[type=password]', otherRoom.adminKey));
    await click(admin, 'main form:has(input[type=password]) button');
    await wait(admin, 'document.querySelector("main > p[role=status]").textContent.includes("Check the room admin key")');
    await admin.run(enter('main input[type=password]', adminKey));
    await click(admin, 'main form:has(input[type=password]) button');
    await wait(admin, '!document.querySelector("#game").hidden && !document.querySelector("#game").inert');
    await click(admin, '#strategy-picker button:nth-child(2)');
    await wait(host, state + '.strategyPicks.length === 2');
    await admin.run(`{
        const ws = new WebSocket('/room');
        let stale;
        ws.onopen = () => ws.send(JSON.stringify({adminJoin: ${JSON.stringify(roomCode)},
            adminKey: ${JSON.stringify(adminKey)}}));
        ws.onmessage = event => {
            const {adminState, adminReply} = JSON.parse(event.data);
            if (adminState && !stale) {
                stale = adminState;
                window.staleProbeReady = true;
            } else if (adminState && adminState.version !== stale.version && !window.staleProbeSent) {
                window.staleProbeSent = true;
                ws.send(JSON.stringify({adminEdit: {version: stale.version, game: stale.game}}));
            }
            if (typeof adminReply === 'boolean') {
                window.staleProbeReply = adminReply;
                ws.close();
            }
        };
    }`);
    await wait(admin, 'window.staleProbeReady');
    await click(host, '#strategy-picker button:nth-child(3)');
    await wait(admin, 'document.querySelector("#strategy-picker button:nth-child(3)").disabled');
    await wait(admin, 'window.staleProbeReply === false');
    assert.equal(await host.run(state + '.strategyPicks.length'), 3);
    for (let i = 4; i <= 5; i++) await click(host, '#strategy-picker button:nth-child(' + i + ')');
    await click(host, '#start-action');
    await tvHas('Action Phase');
    await wait(tv, 'document.querySelectorAll(".action-total").length === 5');
    assert.ok(await tv.run(`(() => {
        const seat = document.querySelector('.display-seat:has(.speaker)');
        const bounds = selector => seat.querySelector(selector).getBoundingClientRect();
        return bounds('.speaker').bottom <= bounds('.faction-name').top &&
            bounds('.faction-name').bottom <= bounds('.action-total').top;
    })()`));
    assert.ok(await host.run('!!document.querySelector(".seat-details .speaker")'));
    await has('Your turn');
    const options = 'document.querySelector("#score select")?.textContent';
    assert.ok(await phone.run(options + '.includes("Become a Martyr")'));
    assert.ok(!await phone.run(options + '.includes("Dictate Policy")'));
    await phone.run(choose('#expedition select', 'Spend 5 influence'));
    await click(phone, '#expedition button');
    await wait(phone, '!document.querySelector("#expedition select").textContent.includes("Spend 5 influence")');
    assert.deepEqual(await host.run(state + '.expedition'), {
        claimOrder: [2], claims: [null, null, 0, null, null, null], unlocked: [0], pendingRolls: [0], fracture: false,
    });
    await phone.run(choose('#score select', 'Custodians token · 1 VP'));
    await click(phone, '#score button');
    await wait(phone, '!' + options + '.includes("Custodians token")');
    assert.ok(await host.run('Number.isSafeInteger(' + state + '.scores[0].at)'));
    assert.deepEqual(await host.run('(({at, ...score}) => score)(' + state + '.scores[0])'), {
        kind: 'other', source: 'Custodians token', category: 'custodians', seat: 0, phase: 'Action', round: 1, points: 1,
    });
    assert.equal(await phone.run('document.documentElement.scrollWidth'), 390);
    await click(second, '#controls button:nth-of-type(2)');
    await wait(second, 'document.body.innerText.includes("Up now")');
    await wait(second, 'document.querySelector("#up-next")?.textContent === "You’re up next"');
    assert.equal(await phone.run('document.querySelector("#up-next")'), null);
    assert.equal(await second.run('document.querySelector("#convert-firmament")'), null);
    assert.equal(await tv.run('document.querySelector("#convert-firmament")'), null);
    const cue = 'document.querySelector("#current-faction").textContent';
    const emblem = 'document.querySelector("#current-cue .cue-emblem")';
    assert.equal(await tv.run(cue), 'The Firmament');
    assert.ok(await tv.run(emblem + '.src.endsWith("/firmament.png")'));
    const beforeConversion = await host.run(state);
    await phone.send('Page.enable');
    const prompt = phone.nextEvent('Page.javascriptDialogOpening');
    const convert = click(phone, '#convert-firmament');
    await prompt;
    await phone.send('Page.handleJavaScriptDialog', {accept: true});
    await convert;
    await wait(tv, cue + ' === "The Obsidian"');
    await wait(tv, emblem + '.src.endsWith("/obsidian.png") && ' + emblem + '.naturalWidth > 0');
    await has('The Obsidian');
    assert.equal(await host.run(cue), 'The Obsidian');
    beforeConversion.seats[0].faction = 'Obsidian';
    assert.deepEqual(await host.run(state), beforeConversion);
    await click(host, '#convert-firmament');
    await has('The Firmament');
    assert.equal(await host.run(cue), 'The Firmament');
    await click(host, '#convert-firmament');
    await has('The Obsidian');
    await click(phone, '#controls button');
    await wait(host, 'document.querySelector("#action-card-1").ariaPressed === "true"');
    await has('Leadership secondary');
    await has('Waiting · Federation of Sol');
    const secondary = 'document.querySelector("#secondaries")';
    await wait(second, secondary + '?.innerText.includes("Follow")');
    assert.equal(await phone.run('document.querySelector("#secondaries button")'), null);
    await click(second, '#secondaries button');
    await has('Follow · Federation of Sol');
    await wait(host, 'document.querySelector("#secondary-1-1-Follow").ariaPressed === "true"');
    await click(host, '#secondary-1-1-Decline');
    await wait(second, secondary + '?.innerText.includes("You chose Decline")');
    await click(host, '#secondary-1-1-Follow');
    await has('Follow · Federation of Sol');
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
    await wait(tv, 'document.querySelectorAll(".action-total.deciding").length === 2');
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
    await wait(tv, '!document.querySelector("#clocks-paused").hidden');
    await host.run('window.testNow += 60000');
    await click(host, '#toggle-clocks');
    await wait(third, 'document.body.innerText.includes("Your decision time is running")');
    await host.run('window.testNow += 4000');
    await click(third, '#secondaries button:last-child');
    await wait(second, 'document.body.innerText.includes("Your turn")');
    assert.equal(await host.run(state + '.activeSeat'), 1);
    assert.equal(await host.run(state + '.actionTurnNumber'), 2);
    assert.equal(await host.run(state + '.recap[0].waitMs'), 9000);
    assert.deepEqual(await host.run(state + '.recap[0].plays[0].replies.map(r => [r.seat, r.follow])'), [[1, true], [2, false]]);
    assert.deepEqual(await host.run(state + '.recap[0].turns'), [{seat: 0, ms: frozen, solo: false}]);
    assert.deepEqual(await host.run(state + '.actionTiming.slice(0,3)'), [
        {turns: 1, ms: frozen}, {turns: 0, ms: 3000}, {turns: 0, ms: 9000},
    ]);
    assert.equal(await host.run(state + '.clock.turnMs'), 0);
    assert.equal(await host.run('document.querySelector("#turn-clock").textContent'), '00:00:03');
    await click(host, '#undo-action');
    assert.equal(await host.run(state + '.recap[0].turns.length'), 0);
    await has('Your turn');
    // The operator can also handle a mixed table and finish entering answers during a break.
    await click(host, '#wait-all-1');
    await click(host, '#secondary-1-3-Decline');
    await click(host, '#end-action-turn');
    assert.deepEqual(await host.run(state + '.secondaryWait.pending'), [4]);
    await click(host, '#toggle-clocks');
    await click(host, '#secondary-1-4-Follow');
    assert.deepEqual(await host.run(state + '.secondaryWait.pending'), []);
    await click(host, '#toggle-clocks');
    await wait(second, 'document.body.innerText.includes("Your turn")');
    await click(host, '#undo-action');
    await has('Your turn');
    await click(host, '#action-card-1');
    await wait(second, secondary + '?.hidden');
    await click(host, '#action-card-1');
    assert.equal(await host.run('document.querySelector("#wait-all-1").checked'), true);
    await click(host, '#wait-all-1');
    await has('Waiting · Federation of Sol, Argent Flight');
    await click(host, '#end-action-turn');
    await has('Turn done');
    await click(host, '#undo-action');
    assert.equal(await host.run(state + '.recap[0].turns.length'), 0);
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
    assert.equal(await host.run(state + '.recap[0].turns.length'), 0);
    await has('Your turn');
    await click(host, '#action-card-1');
    await wait(second, secondary + '?.hidden');
    await click(host, '#action-card-1');
    assert.equal(await host.run('document.querySelector("#wait-all-1").checked'), false);
    await has('Waiting · Federation of Sol');
    await wait(second, secondary + '?.innerText.includes("Follow")');
    await click(second, '#secondaries button');
    await has('Follow · Federation of Sol');
    await phone.run('location.reload()');
    await has('End turn');
    await host.run('location.reload()');
    await has('Game paused');
    await has('The Obsidian');
    await wait(tv, '!document.querySelector("#game").hidden && !document.querySelector("#clocks-paused").hidden');
    assert.equal(await phone.run('document.querySelector("#score, #expedition")'), null);
    await click(host, '#toggle-clocks');
    await has('End turn');
    await has('Follow · Federation of Sol');
    await phone.run('for(let i=0;i<2;i++) document.querySelector("#controls button").click()');
    await has('Up now');
    assert.equal(await host.run(state + '.actionTurnNumber'), 2);
    await wait(second, secondary + '?.hidden');
    await click(host, '#undo-action');
    assert.equal(await host.run(state + '.recap[0].turns.length'), 0);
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
    await tvHas('Status Phase');
    await tv.send('Page.reload');
    await tvHas('Status Phase');
    assert.ok(!await phone.run(options + '.includes("New reveal")'));
    assert.ok(!await phone.run(options + '.includes("Become a Martyr")'));
    await wait(second, 'document.body.innerText.includes("Status Phase")');
    await second.run(choose('#score select', 'First · 1 VP'));
    const revision = await second.run('document.querySelector("#score").dataset.revision');
    await phone.run(choose('#score select', 'Second · 2 VP'));
    await click(phone, '#score button');
    await has('3 VP');
    assert.ok(!await phone.run(options + '.includes("First ·")'));
    assert.ok(await host.run('Number.isSafeInteger(' + state + '.scores[1].at)'));
    assert.deepEqual(await host.run('(({at, ...score}) => score)(' + state + '.scores[1])'), {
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
    await wait(second, 'document.querySelector("#up-next")?.textContent === "You’re next to vote"');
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
    await wait(second, 'document.body.innerText.includes("Your vote") && !document.querySelector("#up-next")');
    assert.deepEqual(await host.run(state + '.agenda.ballots'), [{outcome:'For', votes:12}]);
    assert.equal(await phone.run('document.documentElement.scrollWidth'), 390);
    await click(host, '.save-controls button:last-child');
    await click(host, 'dialog[open] section div button');
    await has('Choose your seat');
    assert.equal(await phone.run('document.querySelector("#alert-settings").hidden'), true);
    await click(host, 'dialog[open] section > button');
    await has('Room unavailable');
    assert.equal(await otherPlayer.run('document.body.innerText.includes("Separate table")'), true);
    await otherHost.run('otherRoomSocket.send(JSON.stringify({stop: true}))');
    await wait(otherPlayer, 'document.body.innerText.includes("Room unavailable")');
    await wait(admin, 'document.querySelector("#game").inert');
    await tvHas('Table Display unavailable');
    assert.equal(await tv.run('document.querySelector("#game").hidden'), true);
    assert.equal(await tv.run('localStorage.length'), 0);
    // A fresh room invalidates the previous link. A TV can also enter the code manually.
    await click(host, 'dialog[open] form button');
    await wait(host, '!document.querySelector("dialog[open] section").hidden');
    const nextLink = await host.run('document.querySelector("#tv-link").href');
    const nextPlayerLink = await host.run('document.querySelector("#player-link").href');
    const nextAdminKey = await host.run('document.querySelector("#room-admin-key").value');
    assert.notEqual(nextLink, tvLink);
    await click(host, 'dialog[open] form[method=dialog] button');
    const nextTV = await page(origin + '/tv');
    await wait(nextTV, 'document.querySelector("main > form.draft-controls input") !== null');
    async function submitCode(text) {
        await nextTV.run('document.querySelector("main > form.draft-controls input").select()');
        await nextTV.send('Input.insertText', {text});
        await click(nextTV, 'main > form.draft-controls button');
    }
    for (const value of ['123', '12ab', '12345']) {
        await submitCode(value);
        assert.equal(await nextTV.run('document.querySelector("#sync-error").textContent'),
            'Enter the four digits shown next to the TV link.');
        assert.equal(await nextTV.run('location.hash'), '');
    }
    const wideCode = nextLink.split('#')[1].replace(/[0-9]/g, digit => String.fromCharCode(0xff10 + Number(digit)));
    await submitCode(' #' + wideCode + ' ');
    await wait(nextTV, 'document.body?.innerText.includes("Agenda Phase")');
    await admin.send('Page.navigate', {url: nextPlayerLink});
    await wait(admin, 'location.pathname === "/player.html" && document.querySelector("#admin-link a")?.href');
    await click(admin, '#admin-link a');
    await wait(admin, 'document.querySelector("main input[type=password]")');
    await admin.run(enter('main input[type=password]', nextAdminKey));
    await click(admin, 'main form:has(input[type=password]) button');
    await patch({vpTarget: 3});
    await wait(admin, '!document.querySelector("#confirm-game-result").hidden && !document.querySelector("#game").inert');
    await click(admin, '#confirm-game-result');
    await click(admin, '#winner-form button[type=submit]');
    await wait(nextTV, 'document.querySelector("#winner-title")?.textContent.includes("The Obsidian")');
    await wait(host, 'document.querySelector("#winner-title")?.textContent.includes("The Obsidian")');
    await wait(admin, 'document.querySelector("#winner-title")?.textContent.includes("The Obsidian")');
    assert.equal(await nextTV.run('localStorage.length'), 0);
    // Exercise the phone controls without requesting real permissions or sending push.
    const settings = await page(origin + '/player.html');
    await wait(settings, 'typeof render === "function"');
    await settings.run(`{
        Object.defineProperty(window, "Notification", {value: {
            permission: "default", async requestPermission() { return this.permission = "granted"; }
        }});
        Object.defineProperty(window, "PushManager", {value: class {}});
        Object.defineProperty(navigator, "serviceWorker", {value: {
            ready: Promise.resolve(),
            async register() { return {pushManager: {async subscribe() { return {endpoint: "mock"}; }}}; }
        }});
        const state = {view: {phase: "Status", round: 1, seats: [{name: "Sol", points: 0, icon: "/ti4/img/icon.png"}]},
            publicKey: "mock", seat: 0, alerts: false};
        socket = {readyState: WebSocket.OPEN, send(raw) {
            state.alerts = Boolean(JSON.parse(raw).subscription);
            render(state);
        }};
        render(state);
    }`);
    await click(settings, '#alerts');
    await wait(settings, 'document.body.innerText.includes("Turn alerts enabled") && alerts.textContent === "Disable"');
    await click(settings, '#alerts');
    await wait(settings, 'document.body.innerText.includes("Turn alerts disabled") && alerts.textContent === "Enable"');
    await settings.run('Notification.permission = "denied"; document.dispatchEvent(new Event("visibilitychange"))');
    await wait(settings, 'alerts.hidden && document.body.innerText.includes("browser settings")');
    for (const tab of [host, admin, phone, second, third, tv, nextTV, settings, otherHost, otherPlayer]) {
        assert.deepEqual(tab.errors, []);
    }
    console.log('Room, shared admin edits and conflicts, remote Table Display, claims, strategy, expeditions, scoring, card play, secondary timing, reconnect, double tap, undo, vote, release and alert settings passed');
} finally {
    for (const browserContextId of contexts) await browser.send('Target.disposeBrowserContext', {browserContextId});
    browser.close();
}
