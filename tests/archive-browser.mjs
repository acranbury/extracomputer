// Use a disposable server. This test adds a six-player game to its archive.
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {connect, waitFor} from './browser-helpers.mjs';

const [port, origin] = process.argv.slice(2);
assert.ok(process.env.OPERATOR_KEY && origin && port);
const cdp = 'http://127.0.0.1:' + port + '/json/';
const browser = await connect(await (await fetch(cdp + 'version')).json());
const contexts = [];
async function open(url, context) {
    if (!context) {
        context = (await browser.send('Target.createBrowserContext')).browserContextId;
        contexts.push(context);
    }
    const {targetId} = await browser.send('Target.createTarget', {url: 'about:blank', browserContextId: context});
    const page = await connect((await (await fetch(cdp + 'list')).json()).find(t => t.id === targetId));
    await page.send('Runtime.enable');
    await page.send('Page.navigate', {url});
    await waitFor(() => page.run('typeof createResults === "function"'), 'rebuild scripts');
    return page;
}
const wait = (page, expr) => waitFor(() => page.run(expr), expr);
const click = (page, selector) => page.run('document.querySelector(' + JSON.stringify(selector) + ').click()');
const archived = 'document.querySelector("#archive-status").textContent==="Archived"';
async function login(page) {
    await click(page, '#show-archive');
    await page.run('document.querySelector("#archive-login input").value=' + JSON.stringify(process.env.OPERATOR_KEY));
    await click(page, '#archive-login button');
    await wait(page, 'document.querySelector("#archive-login").hidden');
}
try {
    const url = origin + '/rebuild.html';
    const host = await open(url);
    const tv = await open(url + '?view=table', contexts[0]);
    await login(host);
    await host.run('document.querySelector("#archive").close()');
    const {root} = await host.send('DOM.getDocument');
    const {nodeId} = await host.send('DOM.querySelector', {nodeId: root.nodeId, selector: '#save-file'});
    await host.send('DOM.setFileInputFiles', {nodeId, files: [fileURLToPath(new URL('../recap-demo.json', import.meta.url))]});
    await wait(host, '!document.querySelector("#confirm-game-result").hidden');
    const network = offline => host.send('Network.emulateNetworkConditions', {
        offline, latency: 0, downloadThroughput: -1, uploadThroughput: -1,
    });
    await host.send('Network.enable');
    await network(true);
    await click(host, '#confirm-game-result');
    await click(host, '#winner-form button[type=submit]');
    await wait(host, 'document.querySelector("#archive-status").textContent.includes("unavailable")');
    await network(false);
    await wait(host, archived);
    const link = await host.run('document.querySelector("#archive-link").href');
    assert.ok(link.startsWith(origin + '/games/'));
    assert.equal((await fetch(origin + '/api/archive')).status, 401);
    assert.equal((await fetch(origin + '/api/archive/export')).status, 401);
    const shared = await (await fetch(link + '/result')).json();
    assert.equal(shared.game.id, undefined);
    assert.equal(shared.game.map, undefined);
    await click(host, '#archive-qr');
    await wait(tv, 'document.querySelector(".recap-qr[open] img")?.naturalWidth > 0');
    await click(host, '.recap-qr button');
    const guest = await open(link);
    await wait(guest, 'document.querySelector("#winner-title").textContent.includes("Sol")');
    assert.equal(await guest.run('document.querySelector("#correct-saved-result, #operator-header")'), null);
    assert.equal(await guest.run('document.querySelector("#recap-pages select").length'), 28);
    for (let i = 1; i < 28; i++) {
        await click(guest, '#recap-next');
        assert.equal(await guest.run('document.querySelector("#recap-pages select").selectedIndex'), i);
        assert.ok(await guest.run('document.querySelector("#recap-plot").childElementCount'));
    }
    assert.equal(await host.run('document.querySelector("#recap-pages select").selectedIndex'), 0);
    assert.equal(await guest.run('localStorage.length'), 0);
    await click(host, '#correct-saved-result');
    await host.run('document.querySelector("#correct-winner").value="1"');
    await click(host, '#correct-result-form button[type=submit]');
    await wait(host, archived);
    assert.equal(await host.run('document.querySelector("#archive-link").href'), link);
    assert.equal((await (await fetch(link + '/result')).json()).winner, 1);
    const fresh = await open(url);
    await login(fresh);
    await wait(fresh, 'document.querySelector("#archive-list button")?.textContent.includes("Hacan")');
    await click(fresh, '#archive-list button');
    await wait(fresh, archived);
    assert.equal(await fresh.run('document.querySelector("#archive-link").href'), link);
    for (const page of [host, tv, guest, fresh]) assert.deepEqual(page.errors, []);
    console.log('Offline upload, QR, public recap, correction and fresh browser archive passed');
} finally {
    for (const browserContextId of contexts) await browser.send('Target.disposeBrowserContext', {browserContextId});
    browser.close();
}
