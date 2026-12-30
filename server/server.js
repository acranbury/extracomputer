import {turnAlerts} from './turn-alerts.js';
import {newRoomCode} from './room-code.js';
import {installArchive} from './archive.js';
import express from 'express';
import {randomBytes, randomInt} from 'node:crypto';
import {existsSync, readFileSync, writeFileSync} from 'node:fs';
import {WebSocketServer, WebSocket} from 'ws';
import QRCode from 'qrcode';
import {generateVAPIDKeys, setVapidDetails, sendNotification} from 'web-push';

const {OPERATOR_KEY, PUSH_CONTACT} = process.env;
if (OPERATOR_KEY && OPERATOR_KEY.length < 16) throw Error('Set OPERATOR_KEY to at least 16 characters');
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

async function notify(room, {seat, phase, upNext}) {
    const claim = room.claims.get(seat);
    if (!claim?.subscription) return;
    const subscription = claim.subscription;
    try {
        await sendNotification(subscription, JSON.stringify({phase, upNext}), {TTL: 60, timeout: 8000});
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
installArchive(app, {template, operatorKey: OPERATOR_KEY,
    database: process.env.ARCHIVE_DB ?? '/data/games.sqlite'});
const page = template.replace('</head>',
    '<script src="room.js"></script>' + (OPERATOR_KEY ? '<script src="archive-client.js"></script>' : '') + '</head>');
app.get('/', (_, res) => res.redirect('/rebuild.html'));
app.get('/rebuild.html', (_, res) => res.send(page));
const tvPage = template.replace('</head>', '<script src="tv.js?v=code-entry-2"></script></head>');
app.get('/tv', (req, res) => req.path === '/tv' ? res.send(tvPage) : res.redirect('/tv'));
app.use(express.static('public'));
const sockets = new WebSocketServer({server: app.listen(3000), path: '/room', maxPayload: 512 * 1024,
    verifyClient: ({origin, req}) => {
        try {
            const url = new URL(origin);
            return ['http:', 'https:'].includes(url.protocol) && url.host === req.headers.host;
        } catch { return false; }
    }});

const rooms = new Map();
const roomIdleMs = 72 * 60 * 60 * 1000;
const maxRooms = 128;
let recentCreations = [], failedTVJoins = [], failedPlayerJoins = [];
let previousRoomCode;
let previousTVCode;

function createRoom() {
    do {
        previousRoomCode = newRoomCode(previousRoomCode);
    } while (rooms.has(previousRoomCode));
    const room = {id: previousRoomCode, resume: token(), adminKey: token(), lastActivity: Date.now(),
        claims: new Map(), players: new Set(), admins: new Map(), adminSessions: new Set(), failedAdminJoins: [],
        tv: newTVCode(), displays: new Set()};
    rooms.set(room.id, room);
    return room;
}

function newTVCode() {
    let code;
    do {
        code = String(randomInt(10000)).padStart(4, '0');
    } while (code === previousTVCode || [...rooms.values()].some(room => room.tv === code));
    previousTVCode = code;
    return code;
}

function send(ws, data) {
    if (ws?.readyState !== WebSocket.OPEN) return;
    if (ws.bufferedAmount > 1024 * 1024) return ws.terminate();
    ws.send(JSON.stringify(data));
}

function secondarySummary(room, taken) {
    return room.secondaries.map(({id, name, replies, waitForAll}) => {
        const groups = {Waiting: [], Follow: [], Decline: []};
        const seats = waitForAll ? room.view.seats.keys() : new Set([...taken, ...replies.keys()]);
        for (const seat of seats) {
            if (seat === room.view.active || !room.view.seats[seat]) continue;
            groups[replies.get(seat) ?? 'Waiting'].push(room.view.seats[seat].name);
        }
        const lines = Object.entries(groups).filter(([, names]) => names.length)
            .map(([label, names]) => label + ' · ' + names.join(', '));
        if (!lines.length) lines.push('No other seats claimed');
        else if (!groups.Waiting.length) lines.unshift(waitForAll ? 'All seats responded' : 'All claimed seats responded');
        return {id, name, lines};
    });
}

function broadcast(room) {
    const taken = [...room.claims.keys()];
    const summary = room.host && room.view ? secondarySummary(room, taken) : [];
    send(room.host, {taken, revision: room.view?.revision});
    for (const ws of room.players) {
        const seat = taken.find(i => room.claims.get(i).token === ws.identity);
        send(ws, {view: room.host ? room.view : null, taken, seat, publicKey,
            secondaries: seat === undefined ? [] : summary.map(({id, name, lines}, index) =>
                seat === room.view.active ? {id, name, lines} : {id, name, reply: room.secondaries[index].replies.get(seat)}),
            scoring: room.host && room.scoring?.[seat],
            alerts: Boolean(room.claims.get(seat)?.subscription)});
    }
}

function sendDisplay(room, display) {
    for (const tv of room.displays) send(tv, {display});
}

function closeRoom(room) {
    rooms.delete(room.id);
    for (const tv of room.displays) tv.close(4001);
    for (const player of room.players) player.close(4001);
    for (const admin of room.admins.values()) admin.close(4001);
    room.host?.close(4001);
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
        if (!room || rooms.get(room.id) !== room) return;
        if (room.displays.delete(ws)) {
            if (!room.displays.size) send(room.host, {watching: false});
            return;
        }
        room.players.delete(ws);
        if (ws.admin && room.admins.get(ws.admin) === ws) {
            room.admins.delete(ws.admin);
            send(room.host, {adminCount: room.admins.size});
        }
        if (room.host === ws) {
            room.host = null;
            sendDisplay(room, null);
            for (const admin of room.admins.values()) send(admin, {adminOffline: true});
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
            // A completed game can include a large recap. Keep the smaller limit for guests.
            if (raw.length > 65536 && ws !== room?.host && !ws.admin) return ws.close(1009);
            const msg = JSON.parse(raw);
            if (!room) {
                if (msg.create === true || typeof msg.resume === 'string') {
                    if (msg.create === true) {
                        recentCreations = recentCreations.filter(time => now - time < 60);
                        if (rooms.size >= maxRooms || recentCreations.length >= 12) return ws.close(4003);
                        recentCreations.push(now);
                        room = createRoom();
                    } else {
                        room = [...rooms.values()].find(candidate => candidate.resume === msg.resume);
                        if (!room) return ws.close(4001);
                    }
                    room.host?.close(4004);
                    room.host = ws;
                    room.lastActivity = Date.now();
                    room.view = null;
                    const link = req.headers.origin + '/player.html#' + room.id;
                    const tvLink = req.headers.origin + '/tv#' + room.tv;
                    send(ws, {resume: room.resume, adminKey: room.adminKey, link, tvLink,
                        watching: room.displays.size > 0, adminCount: room.admins.size});
                    QRCode.toDataURL(link, {width: 256}).then(qr => send(ws, {qr})).catch(() => {});
                } else if (typeof msg.adminJoin === 'string') {
                    const target = rooms.get(msg.adminJoin);
                    if (!target || target.admins.size >= 8) return ws.close(4001);
                    target.failedAdminJoins = target.failedAdminJoins.filter(time => now - time < 60);
                    if (target.failedAdminJoins.length >= 10) return ws.close(4002);
                    const resume = target.adminSessions.has(msg.adminResume);
                    if (!resume && msg.adminKey !== target.adminKey) {
                        target.failedAdminJoins.push(now);
                        return ws.close(4001);
                    }
                    room = target;
                    ws.admin = resume ? msg.adminResume : token();
                    room.adminSessions.delete(ws.admin);
                    room.adminSessions.add(ws.admin);
                    if (room.adminSessions.size > 32) room.adminSessions.delete(room.adminSessions.values().next().value);
                    room.admins.get(ws.admin)?.close(4001);
                    room.admins.set(ws.admin, ws);
                    send(ws, {adminResume: ws.admin});
                    send(room.host, {adminCount: room.admins.size});
                    if (!room.host) send(ws, {adminOffline: true});
                    return;
                } else if (typeof msg.watch === 'string') {
                    failedTVJoins = failedTVJoins.filter(time => now - time < 60);
                    if (failedTVJoins.length >= 10) return ws.close(4002);
                    const target = [...rooms.values()].find(candidate => candidate.tv === msg.watch);
                    if (!target) {
                        failedTVJoins.push(now);
                        return ws.close(4001);
                    }
                    if (target.displays.size >= 12) return ws.close(4001);
                    room = target;
                    room.displays.add(ws);
                    if (room.host) send(room.host, {watching: true});
                    else send(ws, {display: null});
                    return;
                } else if (typeof msg.join === 'string' && typeof msg.identity === 'string'
                    && /^[a-f0-9]{48}$/.test(msg.identity)) {
                    failedPlayerJoins = failedPlayerJoins.filter(time => now - time < 60);
                    if (failedPlayerJoins.length >= 30) return ws.close(4002);
                    const target = rooms.get(msg.join);
                    if (!target) {
                        failedPlayerJoins.push(now);
                        return ws.close(4001);
                    }
                    if (target.players.size >= 48) return ws.close(4001);
                    room = target;
                    ws.identity = msg.identity;
                    room.players.add(ws);
                } else return ws.close(4001);
            } else if (rooms.get(room.id) !== room) return ws.close(4001);
            else if (room.displays.has(ws)) return ws.close(4001);
            else if (ws === room.host) {
                if (msg.adminState) {
                    for (const admin of room.admins.values()) send(admin, {adminState: msg.adminState});
                    return;
                }
                if (msg.adminReply) {
                    send(room.admins.get(msg.adminReply.to), {adminReply: msg.adminReply.accepted === true});
                    return;
                }
                if (msg.display) return sendDisplay(room, msg.display);
                if (msg.stop) return closeRoom(room);
                if (msg.view) {
                    room.lastActivity = Date.now();
                    room.secondaries = (msg.secondaries ?? []).map(item => ({
                        ...item, replies: new Map(item.replies),
                    }));
                    room.view = msg.view;
                    room.scoring = msg.scoring;
                    for (const alert of turnAlerts(room)) void notify(room, alert);
                }
                if (Number.isInteger(msg.release)) {
                    room.claims.delete(msg.release);
                }
            } else if (ws.admin && room.admins.get(ws.admin) === ws) {
                if (!room.host) return send(ws, {adminOffline: true});
                if (msg.adminEdit) return send(room.host, {adminEdit: msg.adminEdit, from: ws.admin});
                if (msg.stop) return send(room.host, {adminClose: true});
                if (Number.isInteger(msg.release)) room.claims.delete(msg.release);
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
                    return send(room.host, {seat, secondary: item.id, reply: msg.reply});
                } else if (seat !== undefined && msg.move && !room.view.paused) {
                    const allowed = msg.move.type === 'convert' ? room.view.seats[seat]?.canConvert : room.view.active === seat;
                    const expected = msg.move.type === 'score' ? room.scoring?.[seat]?.revision :
                        allowed ? room.view.revision : null;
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
    const cutoff = Date.now() - roomIdleMs;
    for (const room of rooms.values()) {
        if (room.lastActivity <= cutoff) closeRoom(room);
    }
}, 25000);
