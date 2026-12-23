'use strict';

// Archive sessions are independent of the live room. Closing a room at victory
// must not sign the operator out before the result reaches the archive.
function createArchive({tableDisplay, read, save, viewing, openResult}) {
    const byId = id => document.getElementById(id);
    const qr = document.createElement('dialog');
    qr.className = 'score-dialog recap-qr';
    qr.innerHTML = `<h2>Scan for the game recap</h2><img alt="Game recap QR code">
        <a target="_blank" rel="noopener"></a><form method="dialog"><button>Done</button></form>`;
    document.body.append(qr);
    const channel = new BroadcastChannel('extracomputer.recap-qr');
    function showQR({image, url}) {
        qr.querySelector('img').src = image;
        const link = qr.querySelector('a');
        link.textContent = link.href = url;
        qr.showModal();
    }
    if (tableDisplay) {
        channel.onmessage = ({data}) => {
            if (data && viewing()?.game.id === data.id) showQR(data);
            else qr.close();
        };
        return {render: () => qr.close()};
    }
    qr.onclose = () => channel.postMessage(null);
    window.addEventListener('pagehide', () => channel.postMessage(null));

    const archive = document.createElement('dialog');
    archive.id = 'archive';
    archive.className = 'score-dialog';
    archive.innerHTML = `<h2>Game Archive</h2>
        <form id="archive-login">
            <label>Operator key <input type="password" required autocomplete="off"></label>
            <button type="submit">Sign in</button>
        </form>
        <p id="archive-message" role="status"></p>
        <section hidden>
            <button id="archive-retry">Sync now</button>
            <button id="archive-export">Download archive</button>
            <button id="archive-logout">Sign out</button>
            <ul id="archive-list"></ul>
        </section>
        <form method="dialog"><button>Close</button></form>`;
    document.body.append(archive);
    const message = byId('archive-message');
    const login = byId('archive-login');
    const list = byId('archive-list');
    const menu = document.createElement('button');
    menu.id = 'show-archive';
    menu.textContent = 'Game Archive';
    byId('show-game-history').after(menu);
    const tools = document.createElement('div');
    tools.className = 'score-tools';
    tools.innerHTML = `<button id="archive-save">Save to archive</button>
        <button id="archive-share">Share recap</button>
        <button id="archive-qr">QR code</button>
        <a id="archive-link" target="_blank" rel="noopener">Open recap</a>
        <span role="status" id="archive-status"></span>`;
    byId('result-stats').before(tools);
    const status = byId('archive-status');
    const link = byId('archive-link');
    const sessionKey = 'extracomputer.archive.session';
    let session = sessionStorage.getItem(sessionKey);
    let busy = false, retry, failure = '';
    const pending = () => read().filter(record => record.archive?.pending);
    const url = slug => location.origin + '/games/' + slug;

    function render(result) {
        const meta = result?.archive;
        const shared = Boolean(meta?.slug);
        for (const control of [link, byId('archive-share'), byId('archive-qr')]) control.hidden = !shared;
        if (shared) link.href = url(meta.slug);
        const button = byId('archive-save');
        button.hidden = shared && !meta.pending;
        button.disabled = busy;
        button.textContent = !session ? 'Sign in to archive' : meta?.pending ? 'Sync now' : 'Save to archive';
        status.textContent = meta?.pending ? (busy ? 'Saving…' : failure ||
            (session ? 'Saved locally. Waiting to sync.' : 'Saved locally. Sign in to sync.')) :
            shared ? 'Archived' : 'Only saved in this browser';
        menu.textContent = pending().length ? 'Game Archive · pending' : 'Game Archive';
        login.hidden = Boolean(session);
        archive.querySelector('section').hidden = !session;
    }

    function setSession(value) {
        session = value;
        if (value) sessionStorage.setItem(sessionKey, value);
        else sessionStorage.removeItem(sessionKey);
        list.replaceChildren();
        failure = '';
        render(viewing());
    }

    async function request(path, body) {
        const headers = {};
        if (session) headers.Authorization = 'Bearer ' + session;
        if (body) headers['Content-Type'] = 'application/json';
        const response = await fetch('/api/archive' + path, {
            method: body ? 'POST' : 'GET', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(15000),
        }).catch(() => { throw new Error('Archive unavailable. Check your connection.'); });
        if (response.status === 401) {
            setSession(null);
            throw new Error('Sign in with the operator key.');
        }
        if (response.status === 409) throw new Error('Another version is archived. Open it in Game Archive to review.');
        if (!response.ok) throw new Error('Archive request failed (' + response.status + ').');
        return response.json();
    }

    async function browse() {
        if (!archive.open || !session) return;
        try {
            const entries = await request('');
            if (!session) return;
            list.replaceChildren(...entries.map(({slug, date, winner}) => {
                const item = document.createElement('li');
                const button = document.createElement('button');
                button.textContent = new Date(date).toLocaleString() + ' · ' + winner + ' wins';
                button.onclick = async () => {
                    try {
                        const {result, revision} = await request('/' + slug);
                        const history = read();
                        const local = history.find(r => r.game.id === result.game.id);
                        if (local?.archive?.pending && !confirm('Replace your unsynced local result with the archived version?')) return;
                        if (!local && result.game.id === JSON.parse(localStorage.getItem('extracomputer.rebuild.game'))?.id) {
                            message.textContent = 'This game is still active on the laptop. Use View recap instead.';
                            return;
                        }
                        result.archive = {slug, revision};
                        if (save([result, ...history.filter(r => r !== local)].sort((a, b) => b.date - a.date))) {
                            archive.close();
                            openResult(result);
                        }
                    } catch (error) { message.textContent = error.message; }
                };
                const view = document.createElement('a');
                view.href = url(slug);
                view.textContent = 'View recap';
                view.target = '_blank';
                view.rel = 'noopener';
                item.append(button, view);
                return item;
            }));
            message.textContent = failure || (entries.length ? 'Choose a result to open it in Game History.' : 'No archived games yet.');
        } catch (error) { message.textContent = error.message; }
    }

    async function sync() {
        if (busy || !session) return;
        clearTimeout(retry);
        busy = true;
        failure = '';
        render(viewing());
        const attempted = new Set();
        try {
            while (session) {
                const record = pending().find(r => !attempted.has(r.game.id));
                if (!record) break;
                const {archive: meta, ...result} = record;
                try {
                    const saved = await request('', {result, revision: meta.revision ?? 0});
                    const history = read();
                    const latest = history.find(r => r.game.id === result.game.id);
                    if (!latest?.archive?.pending || latest.archive.revision > saved.revision) continue;
                    // A correction can arrive while the first upload is still in flight.
                    const changed = latest.winner !== result.winner || JSON.stringify(latest.vp) !== JSON.stringify(result.vp);
                    latest.archive = {...saved, pending: changed};
                    if (!save(history)) throw new Error('Could not update Game History.');
                } catch (error) {
                    attempted.add(record.game.id);
                    failure = error.message;
                }
            }
        } finally {
            busy = false;
            render(viewing());
            if (session && pending().length) retry = setTimeout(sync, 60000);
            await browse();
        }
    }

    window.archiveSignIn = value => {
        setSession(value);
        sync();
    };
    login.onsubmit = async event => {
        event.preventDefault();
        const input = login.querySelector('input');
        const key = input.value;
        input.value = '';
        try {
            const auth = await request('/session', {key});
            window.archiveSignIn(auth.session);
        } catch (error) { message.textContent = error.message; }
    };
    menu.onclick = () => {
        archive.showModal();
        render(viewing());
        message.textContent = session ? 'Loading…' : 'Sign in to view the archive and sync pending games.';
        browse();
    };
    byId('archive-retry').onclick = sync;
    byId('archive-logout').onclick = () => {
        setSession(null);
        message.textContent = 'Signed out of the archive in this tab.';
    };
    byId('archive-export').onclick = async () => {
        try { downloadResultJSON('extracomputer-archive', await request('/export')); }
        catch (error) { message.textContent = error.message; }
    };
    byId('archive-save').onclick = () => {
        const history = read();
        const record = history.find(r => r.game.id === viewing().game.id);
        if (!record.archive) {
            record.archive = {pending: true};
            if (!save(history)) return;
        }
        if (!session) menu.click();
        else sync();
    };
    byId('archive-share').onclick = async () => {
        try {
            await navigator.clipboard.writeText(link.href);
            status.textContent = 'Link copied';
        } catch {
            status.textContent = link.href;
        }
    };
    byId('archive-qr').onclick = async () => {
        if (!session) return menu.click();
        const {game, archive: meta} = viewing();
        try {
            const {qr: image} = await request('/' + meta.slug + '/qr', {});
            if (viewing()?.game.id !== game.id) return;
            const data = {image, url: url(meta.slug), id: game.id};
            showQR(data);
            channel.postMessage(data);
        } catch (error) { status.textContent = error.message; }
    };
    window.addEventListener('online', sync);
    queueMicrotask(() => {
        render(viewing());
        if (pending().length) sync();
    });
    return {render, sync};
}
