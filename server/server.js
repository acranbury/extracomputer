import {installArchive} from './archive.js';
import express from 'express';
import {randomBytes} from 'node:crypto';
import {existsSync, readFileSync, writeFileSync} from 'node:fs';
import {WebSocketServer, WebSocket} from 'ws';
import QRCode from 'qrcode';
import {generateVAPIDKeys, setVapidDetails, sendNotification} from 'web-push';

const {OPERATOR_KEY, PUSH_CONTACT} = process.env;
if (!OPERATOR_KEY || OPERATOR_KEY.length < 16) throw Error('Set OPERATOR_KEY to at least 16 characters');
const token = () => randomBytes(24).toString('hex');
let publicKey;
if (PUSH_CONTACT) {
    const path = '/data/vapid.json';
    if (!existsSync(path)) writeFileSync(path, JSON.stringify(generateVAPIDKeys()), {mode: 0o600});
    const keys = JSON.parse(readFileSync(path));
    setVapidDetails(PUSH_CONTACT, keys.publicKey, keys.privateKey);
    publicKey = keys.publicKey;
}

// A subscription contains a destination supplied by a phone. Only contact known push services.
function subscriptionFor(value) {
    const url = new URL(value.endpoint);
    const hosts = ['fcm.googleapis.com', 'web.push.apple.com', 'updates.push.services.mozilla.com'];
    if (!publicKey || url.protocol !== 'https:' || url.port || url.username || url.password ||
        !(hosts.includes(url.hostname) || url.hostname.endsWith('.push.apple.com') ||
          url.hostname.endsWith('.notify.windows.com'))) throw Error('Unsupported push service');
    return {endpoint: url.href, keys: {auth: value.keys.auth, p256dh: value.keys.p256dh}};
}

async function notify(room) {
    const {active, phase, turn, paused} = room.view;
    if (paused || room.lastTurn === turn) return;
    room.lastTurn = turn;
    const claim = room.claims.get(active);
    if (!claim?.subscription || !['Agenda', 'Action'].includes(phase)) return;
    const subscription = claim.subscription;
    try {
        await sendNotification(subscription, JSON.stringify({phase}), {TTL: 60, timeout: 8000});
    } catch (error) {
        console.warn('Turn notification failed', error.statusCode ?? error.name);
        if ([404, 410].includes(error.statusCode) && claim.subscription === subscription) {
            delete claim.subscription;
            broadcast(room);
        }
    }
}

const app = express();
const template = readFileSync('public/rebuild.html', 'utf8');
const archive = installArchive(app, {template, operatorKey: OPERATOR_KEY,
    database: process.env.ARCHIVE_DB ?? '/data/games.sqlite'});
const page = template.replace('</head>',
    '<script src="room.js"></script><script src="archive-client.js"></script></head>');
app.get('/', (_, res) => res.redirect('/rebuild.html'));
app.get('/rebuild.html', (_, res) => res.send(page));
app.use(express.static('public'));
const sockets = new WebSocketServer({server: app.listen(3000), path: '/room', maxPayload: 65536,
    verifyClient: ({origin, req}) => {
        try {
            const url = new URL(origin);
            return ['http:', 'https:'].includes(url.protocol) && url.host === req.headers.host;
        } catch { return false; }
    }});

let current;
function send(ws, data) {
    if (ws?.readyState !== WebSocket.OPEN) return;
    if (ws.bufferedAmount > 1024 * 1024) return ws.terminate();
    ws.send(JSON.stringify(data));
}

// Replies belong to a particular play. The operator owns the clocks and turn transition.
function updateSecondaries(room, view) {
    const sameTurn = view.phase === 'Action' && room.secondaryTurn === view.turn;
    const played = view.played ?? [];
    room.secondaries = played.flatMap(card => {
        if (!sameTurn) return [];
        const existing = room.secondaries.find(item => item.card === card.number);
        if (existing) return [existing];
        if (room.played.includes(card.number)) return [];
        return [{id: token(), card: card.number, name: card.name, replies: new Map()}];
    });
    room.secondaryTurn = view.turn;
    room.played = played.map(card => card.number);
}

function secondarySummary(room, taken) {
    return room.secondaries.map(({id, name, replies}) => {
        const groups = {Waiting: [], Follow: [], Decline: []};
        for (const seat of taken) {
            if (seat === room.view.active || !room.view.seats[seat]) continue;
            groups[replies.get(seat) ?? 'Waiting'].push(room.view.seats[seat].name);
        }
        const lines = Object.entries(groups).filter(([, names]) => names.length)
            .map(([label, names]) => label + ' · ' + names.join(', '));
        if (!lines.length) lines.push('No other seats claimed');
        else if (!groups.Waiting.length) lines.unshift('All claimed seats responded');
        return {id, name, lines};
    });
}

function broadcast(room) {
    const taken = [...room.claims.keys()];
    const summary = room.host && room.view ? secondarySummary(room, taken) : [];
    const pending = room.secondaries?.map(({card, replies}) => ({
        card, replies: [...replies], seats: taken.filter(seat => seat !== room.view?.active && !replies.has(seat)),
    }));
    send(room.host, {taken, secondaries: summary, pending, revision: room.view?.revision});
    for (const ws of room.players) {
        const seat = taken.find(i => room.claims.get(i).token === ws.identity);
        send(ws, {view: room.host ? room.view : null, taken, seat, publicKey,
            secondaries: seat === undefined ? [] : summary.map(({id, name, lines}, index) =>
                seat === room.view.active ? {id, name, lines} : {id, name, reply: room.secondaries[index].replies.get(seat)}),
            scoring: room.host && room.scoring?.[seat],
            alerts: Boolean(room.claims.get(seat)?.subscription)});
    }
}

function closeRoom(room) {
    for (const player of room.players) player.close(4001);
    room.host?.close(4001);
    current = undefined;
}

sockets.on('connection', (ws, req) => {
    let room;
    const loginTimeout = setTimeout(() => { if (!room) ws.terminate(); }, 10000);
    let second, messages;
    ws.alive = true;
    ws.on('pong', () => ws.alive = true);
    ws.on('error', () => ws.terminate());
    ws.on('close', () => {
        clearTimeout(loginTimeout);
        if (!room || room !== current) return;
        room.players.delete(ws);
        if (room.host === ws) {
            room.host = null;
            room.disconnected = Date.now();
            broadcast(room);
        }
    });
    ws.on('message', raw => {
        try {
            const now = Math.floor(Date.now() / 1000);
            if (second !== now) {
                second = now;
                messages = 0;
            }
            if (++messages > 30) return ws.terminate();
            const msg = JSON.parse(raw);
            if (!room) {
                if (msg.key === OPERATOR_KEY || (current && msg.resume === current.resume)) {
                    if (msg.key === OPERATOR_KEY) {
                        if (current) closeRoom(current);
                        current = {id: token(), resume: token(), claims: new Map(), players: new Set()};
                    }
                    room = current;
                    room.host?.close(4001);
                    room.host = ws;
                    room.view = null;
                    const link = req.headers.origin + '/player.html#' + room.id;
                    send(ws, {resume: room.resume, link, archiveSession: archive.signIn()});
                    QRCode.toDataURL(link, {width: 256}).then(qr => send(ws, {qr})).catch(() => {});
                } else if (current && msg.join === current.id && /^[a-f0-9]{48}$/.test(msg.identity)
                    && typeof msg.identity === 'string' && current.players.size < 48) {
                    room = current;
                    ws.identity = msg.identity;
                    room.players.add(ws);
                } else return ws.close(4001);
            } else if (room !== current) return ws.close(4001);
            else if (ws === room.host) {
                if (msg.stop) return closeRoom(room);
                if (msg.view) {
                    updateSecondaries(room, msg.view);
                    room.view = msg.view;
                    room.scoring = msg.scoring;
                    void notify(room);
                }
                if (Number.isInteger(msg.release)) {
                    room.claims.delete(msg.release);
                    for (const item of room.secondaries ?? []) item.replies.delete(msg.release);
                }
            } else if (room.players.has(ws) && room.host && room.view) {
                const seat = [...room.claims.keys()].find(i => room.claims.get(i).token === ws.identity);
                if (seat === undefined && Number.isInteger(msg.claim) && room.view.seats[msg.claim]
                    && !room.claims.has(msg.claim)) {
                    room.claims.set(msg.claim, {token: ws.identity});
                } else if (seat !== undefined && 'subscription' in msg) {
                    room.claims.get(seat).subscription = msg.subscription ? subscriptionFor(msg.subscription) : null;
                } else if (seat !== undefined && msg.secondary && !room.view.paused) {
                    const item = room.secondaries.find(item => item.id === msg.secondary);
                    if (!item || seat === room.view.active || !['Follow', 'Decline'].includes(msg.reply)) {
                        return send(ws, {error: 'Check the current strategy card and your seat.'});
                    }
                    item.replies.set(seat, msg.reply);
                } else if (seat !== undefined && msg.move && !room.view.paused) {
                    const expected = msg.move.type === 'score' ? room.scoring?.[seat]?.revision :
                        room.view.active === seat ? room.view.revision : null;
                    if (!expected || msg.revision !== expected) return send(ws, {error: 'Game changed. Check your seat and turn.'});
                    return send(room.host, {seat, move: msg.move, revision: msg.revision});
                } else return send(ws, {error: 'Game changed. Check your seat and turn.'});
            }
            broadcast(room);
        } catch {
            send(ws, {error: 'Request failed. Check your browser and try again.'});
        }
    });
});

setInterval(() => {
    for (const ws of sockets.clients) {
        if (!ws.alive) ws.terminate();
        else {
            ws.alive = false;
            ws.ping();
        }
    }
    if (current && !current.host && Date.now() - current.disconnected > 3600000) closeRoom(current);
}, 25000);
