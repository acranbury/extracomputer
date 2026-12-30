'use strict';

const controls = document.querySelector('#controls');
const message = document.querySelector('#status');
const alerts = document.querySelector('#alerts');
const feedback = document.querySelector('#feedback');
const join = document.querySelector('#join');
const roomCode = value => value.trim().toLowerCase().replace(/^#/, '').replace(/\s*-\s*|\s+/g, '-');
const roomId = roomCode(location.hash.slice(1) || localStorage.playerRoom || '');
const adminLink = document.querySelector('#admin-link');
const adminURL = code => '/rebuild.html?admin=1#' + code;
if (roomId) {
    adminLink.querySelector('a').href = adminURL(roomId);
    adminLink.hidden = false;
}
const identity = localStorage.playerIdentity ??= Array.from(crypto.getRandomValues(new Uint8Array(24)),
    byte => byte.toString(16).padStart(2, '0')).join('');
let socket, lastRender;

function send(data) {
    feedback.textContent = '';
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(data));
}

function element(tag, text, parent = controls) {
    const node = document.createElement(tag);
    node.textContent = text;
    parent.append(node);
    return node;
}

function button(text, click, icon) {
    const node = element('button', text);
    if (icon) {
        const image = new Image();
        image.alt = '';
        image.src = icon;
        node.prepend(image);
    }
    node.onclick = click;
    return node;
}

function choice(form, label, options) {
    const select = element('select', '', element('label', label, form));
    select.append(new Option('Choose…', ''), ...options.map((name, i) => new Option(name, i)));
    select.required = true;
    return select;
}

function showTurn({phase, cards, ballot, seats, revision}) {
    const move = (type, extra = {}) => send({move: {type, ...extra}, revision});
    element('h2', phase === 'Agenda' ? 'Your vote' : phase === 'Strategy' ? 'Your pick' : 'Your turn');
    if (ballot) {
        const form = element('form', '');
        const option = choice(form, 'Outcome', ballot.outcomes);
        const votes = element('input', '', element('label', 'Votes', form));
        Object.assign(votes, {type: 'number', min: 1, max: Number.MAX_SAFE_INTEGER, required: true});
        element('button', 'Cast vote', form);
        form.onsubmit = event => {
            event.preventDefault();
            move('vote', {outcome: ballot.outcomes[option.value], votes: votes.valueAsNumber});
        };
        button('Abstain', () => move('abstain'));
    }
    for (const {name, number: card} of cards) {
        if (phase === 'Strategy') button(name, () => move('pick', {card}));
        else if (card === 3) {
            const form = element('form', '');
            const speaker = choice(form, 'New Speaker', seats.map(s => s.name));
            element('button', 'Mark ' + name + ' played', form);
            form.onsubmit = event => {
                event.preventDefault();
                move('play', {card, speaker: Number(speaker.value)});
            };
        } else button('Mark ' + name + ' played', () => move('play', {card}));
    }
    if (phase === 'Action') {
        button('End turn', () => move('end'));
        button('Pass', () => { if (confirm('Pass for the rest of this Action Phase?')) move('pass'); });
    }
}

function showScoring({options, revision}) {
    const form = element('form', '');
    form.id = 'score';
    form.dataset.revision = revision;
    const select = choice(form, 'Scoring option', []);
    let section;
    options.forEach(({group, label}, index) => {
        if (section?.label !== group) {
            section = element('optgroup', '', select);
            section.label = group;
        }
        section.append(new Option(label, index));
    });
    element('button', 'Score VP', form);
    form.onsubmit = event => {
        event.preventDefault();
        const index = Number(select.value);
        const {secret, label} = options[index];
        if (secret && !confirm('Has the table seen this secret objective? ' + label)) return;
        send({move: {type: 'score', index}, revision});
    };
}

function showExpedition({slices, revision}) {
    const form = element('form', '');
    form.id = 'expedition';
    const select = choice(form, 'Expedition', slices.map(slice => slice.cost));
    element('button', 'Claim expedition slice', form);
    form.onsubmit = event => {
        event.preventDefault();
        send({move: {type: 'expedition', index: slices[select.value].index}, revision});
    };
}

function renderSecondaries(items) {
    const panel = controls.querySelector('#secondaries');
    if (!panel) return;
    const key = JSON.stringify(items);
    if (panel.dataset.content === key) return;
    panel.dataset.content = key;
    panel.hidden = !items.length;
    panel.replaceChildren();
    for (const {id, name, lines, reply} of items) {
        const section = element('section', '', panel);
        element('h2', name + ' secondary', section);
        if (lines) {
            for (const line of lines) element('p', line, section);
            continue;
        }
        const buttons = element('div', '', section);
        for (const option of ['Follow', 'Decline']) {
            const button = element('button', option, buttons);
            button.setAttribute('aria-pressed', option === reply);
            button.onclick = () => send({secondary: id, reply: option});
        }
        element('p', reply ? 'You chose ' + reply : 'Choose whether to follow', section);
    }
}

const alertSettings = document.querySelector('#alert-settings');
const alertState = document.querySelector('#alert-state');
const alertHelp = document.querySelector('#alert-help');
let alertSeat, alertKey, subscribed, pendingAlerts;

function showAlerts() {
    alertSettings.hidden = alertSeat === undefined;
    if (alertSettings.hidden) return;
    const supported = window.isSecureContext && 'Notification' in window &&
        'serviceWorker' in navigator && 'PushManager' in window;
    const allowed = supported && Notification.permission === 'granted';
    const enabled = Boolean(alertKey && subscribed && allowed);
    let reason;
    if (!alertKey) reason = 'Turn alerts aren’t configured for this room.';
    else if (!supported) reason = 'Use HTTPS and a browser with notifications. On iPhone, open from the Home Screen.';
    else if (Notification.permission === 'denied') reason = 'Allow notifications for this site in your browser settings.';

    alertState.dataset.enabled = String(enabled);
    alertState.textContent = enabled ? 'Turn alerts enabled' : 'Turn alerts disabled';
    alertHelp.textContent = reason || 'Up next and your turn in Action and Agenda.';
    alerts.hidden = Boolean(reason);
    alerts.disabled = Boolean(pendingAlerts);
    alerts.textContent = pendingAlerts ? 'Updating…' : enabled ? 'Disable' : 'Enable';
    alerts.onclick = () => changeAlerts(enabled);
}

async function changeAlerts(enabled) {
    const request = pendingAlerts = {seat: alertSeat, target: !enabled};
    showAlerts();
    try {
        let subscription = null;
        if (!enabled) {
            if (await Notification.requestPermission() !== 'granted') throw Error();
            const registration = await navigator.serviceWorker.register('/player-worker.js', {scope: '/player.html'});
            await navigator.serviceWorker.ready;
            subscription = await registration.pushManager.subscribe({userVisibleOnly: true, applicationServerKey: alertKey});
        }
        if (pendingAlerts !== request || alertSeat !== request.seat) return;
        request.sent = true;
        send({subscription});
    } catch {
        if (pendingAlerts === request) {
            pendingAlerts = null;
            showAlerts();
            feedback.textContent = 'Could not enable turn alerts. Check notification permissions and try again.';
        }
    }
}

document.addEventListener('visibilitychange', () => {
    if (!document.hidden) showAlerts();
});

function render({view, taken, seat, scoring, secondaries = [], publicKey, alerts: enabled}) {
    const currentSeat = view ? seat : undefined;
    if (currentSeat !== alertSeat || enabled !== subscribed || publicKey !== alertKey ||
        (pendingAlerts?.sent && enabled === pendingAlerts.target)) {
        pendingAlerts = null;
        alertSeat = currentSeat;
        alertKey = publicKey;
        subscribed = enabled;
        showAlerts();
    }
    // Another phone joining must not clear a ballot or Speaker selection in progress.
    const key = JSON.stringify([view?.revision, seat, seat === undefined ? taken : null, enabled]);
    if (key === lastRender) return renderSecondaries(secondaries);
    lastRender = key;
    feedback.textContent = '';
    // Scores and expedition claims can arrive while another player is filling in a turn form.
    const sameTurn = view && view.active === seat && seat !== undefined && controls.dataset.turn === view.turn;
    const previous = sameTurn ? [...controls.querySelectorAll('form:not([id]) :is(select,input)')].map(el => el.value) : [];
    const score = controls.querySelector('#score');
    const selection = score && score.dataset.revision === scoring?.revision ? score.querySelector('select').value : '';
    controls.dataset.turn = view?.turn ?? '';
    controls.replaceChildren();
    if (!view) {
        message.textContent = 'Waiting for the Table Operator to reconnect…';
        return;
    }
    localStorage.playerRoom = roomId;
    const {round, phase, active, seats, ballot} = view;
    message.textContent = 'Round ' + round + ' · ' + phase + ' Phase';
    if (seat === undefined) {
        element('h2', 'Choose your seat');
        seats.forEach(({name, icon}, i) => {
            button(name + (taken.includes(i) ? ' · Taken' : ''), () => send({claim: i}), icon).disabled = taken.includes(i);
        });
        return;
    }
    const identityLine = element('p', seats[seat].name + ' · ' + seats[seat].points + ' VP');
    const icon = new Image(32, 32);
    icon.src = seats[seat].icon;
    icon.alt = '';
    identityLine.prepend(icon, ' ');
    if (!view.paused && view.next === seat) {
        element('strong', phase === 'Agenda' ? 'You’re next to vote' : 'You’re up next').id = 'up-next';
    }
    if (!view.paused && phase === 'Action') {
        const panel = element('div', '');
        panel.id = 'secondaries';
        panel.setAttribute('aria-live', 'polite');
        renderSecondaries(secondaries);
    }
    if (ballot) element('h2', ballot.name);
    if (view.paused) element('h2', 'Game paused');
    else if (view.waiting) {
        if (active === seat) element('h2', 'Turn done · Waiting for secondaries');
        else if (view.waiting.includes(seat)) element('h2', 'Your decision time is running');
        else element('h2', 'Waiting for secondaries');
    } else if (active === seat) {
        showTurn(view);
        controls.querySelectorAll('select,input').forEach((el, i) => {
            if (previous[i] !== undefined) el.value = previous[i];
        });
        if (view.slices.length) showExpedition(view);
    } else if (active !== undefined) element('h2', 'Up now · ' + seats[active].name);
    else if (phase === 'Status' && scoring?.options.length) element('h2', 'Score in initiative order');
    else if (!scoring?.options.length) element('h2', 'Waiting for the Table Operator');
    if (ballot) for (const [name, total] of ballot.totals) element('p', name + ' · ' + total);
    if (!view.paused && scoring?.options.length) {
        showScoring(scoring);
        controls.querySelector('#score select').value = selection;
    }
    if (!view.paused && seats[seat].canConvert) {
        button('Convert to The Obsidian', () => {
            if (confirm('Convert The Firmament to The Obsidian?')) {
                send({move: {type: 'convert'}, revision: view.revision});
            }
        }).id = 'convert-firmament';
    }
}

function connect() {
    socket = new WebSocket('/room');
    socket.onopen = () => send({join: roomId, identity});
    socket.onmessage = event => {
        const msg = JSON.parse(event.data);
        if (msg.error) {
            pendingAlerts = null;
            showAlerts();
            feedback.textContent = msg.error;
        } else render(msg);
    };
    socket.onclose = event => {
        lastRender = null;
        controls.replaceChildren();
        pendingAlerts = null;
        alertSeat = undefined;
        showAlerts();
        if (event.code === 4001 || event.code === 4002) {
            adminLink.hidden = true;
            message.textContent = event.code === 4002
                ? 'Too many incorrect room codes. Try again in one minute.'
                : 'Room unavailable. Check the room code or ask the Table Operator for a new link.';
            join.hidden = false;
        } else {
            message.textContent = 'Disconnected. Reconnecting…';
            setTimeout(connect, 2000);
        }
    };
}

join.onsubmit = event => {
    event.preventDefault();
    const input = join.querySelector('input');
    const url = URL.canParse(input.value) ? new URL(input.value) : null;
    const code = roomCode(url ? url.hash : input.value);
    if (!/^(?:[a-z]+-[a-z]+-[a-z]+|[a-f0-9]{48})$/.test(code)) {
        feedback.textContent = 'Enter the three words shown by the Table Operator or paste the player link.';
        input.focus();
        return;
    }
    if (event.submitter?.value === 'admin') {
        location.href = adminURL(code);
        return;
    }
    location.hash = code;
    location.reload();
};
if (roomId) connect();
else {
    message.textContent = 'Join your table';
    join.hidden = false;
}
