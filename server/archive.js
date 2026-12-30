import {DatabaseSync} from 'node:sqlite';
import {randomBytes} from 'node:crypto';
import express from 'express';
import QRCode from 'qrcode';

const newId = () => randomBytes(24).toString('hex');
const validSlug = value => /^[a-f0-9]{48}$/.test(value);
const points = n => Number.isSafeInteger(n) && n >= 0;

function validResult(result) {
    const {game, date, vp, winner} = result ?? {};
    return typeof game?.id === 'string' && /^[a-z0-9-]{1,128}$/.test(game.id) &&
        points(date) && date <= 8640000000000000 && Array.isArray(game.seats) &&
        game.seats.length >= 4 && game.seats.length <= 6 &&
        game.seats.every(s => typeof s?.name === 'string' && typeof s.faction === 'string' && typeof s.color === 'string') &&
        points(winner) && winner < game.seats.length && points(game.speaker) && game.speaker < game.seats.length &&
        (vp === undefined || (Array.isArray(vp) && vp.length === game.seats.length && vp.every(points))) &&
        points(game.round) && game.round > 0 && points(game.vpTarget) && game.vpTarget > 0 &&
        game.clock?.since === null && points(game.clock.gameMs) && Array.isArray(game.scores) &&
        game.scores.every(s => points(s?.seat) && s.seat < game.seats.length && points(s.points)) &&
        game.seats.some((_, i) => game.scores.reduce((sum, s) => sum + (s.seat === i ? s.points : 0), 0) >= game.vpTarget);
}

// Share only the records consumed by the recap. Never expose the portable save,
// server revision, map, action undo, room state or private game identifier.
function publicResult({game, date, winner, vp}) {
    const {round, vpTarget, speaker, roundSpeakers, actionTiming, recap, expedition, expansions} = game;
    return {date, winner, vp, game: {round, vpTarget, speaker, roundSpeakers, actionTiming, recap, expedition, expansions,
        clock: {gameMs: game.clock.gameMs},
        seats: game.seats.map(({name, faction, color}) => ({name, faction, color})),
        scores: game.scores.map(({seat, round, kind, source, points, category, at}) =>
            ({seat, round, kind, source, points, category, at})),
        agendas: game.agendas?.map(({name, speaker, outcomes, ruling, ballots}) =>
            ({name, speaker, outcomes, ruling: {outcome: ruling.outcome}, ballots})),
    }};
}

export function installArchive(app, {database, operatorKey, template}) {
    const db = new DatabaseSync(database);
    db.exec(`CREATE TABLE IF NOT EXISTS results (
        game_id TEXT PRIMARY KEY, slug TEXT UNIQUE NOT NULL, revision INTEGER NOT NULL,
        played INTEGER NOT NULL, result TEXT NOT NULL
    )`);
    const bySlug = db.prepare('SELECT slug, revision, result FROM results WHERE slug = ?');
    const byGame = db.prepare('SELECT slug, revision, result FROM results WHERE game_id = ?');
    const sessions = new Map();
    function signIn() {
        const now = Date.now();
        for (const [id, expires] of sessions) if (expires <= now) sessions.delete(id);
        const session = newId();
        sessions.set(session, now + 24 * 60 * 60 * 1000);
        return session;
    }
    const reader = template.replace('<head>', '<head><base href="/"><meta name="shared-recap" content="true">')
        .replace('<title>Extracomputer</title>', '<title>Game recap | Extracomputer</title>');
    app.use(['/games', '/api/archive'], (_, res, next) => {
        res.set({'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex, nofollow'});
        next();
    });
    app.get(['/games/:slug', '/games/:slug/result'], (req, res) => {
        const row = validSlug(req.params.slug) && bySlug.get(req.params.slug);
        if (!row) return res.status(404).send('Game recap not found.');
        if (req.path.endsWith('/result')) return res.json(publicResult(JSON.parse(row.result)));
        res.type('html').send(reader);
    });

    const api = express.Router();
    app.use('/api/archive', api);
    api.post('/session', express.json({limit: '4kb'}), (req, res) => {
        if (!operatorKey || req.body?.key !== operatorKey) return res.sendStatus(401);
        res.json({session: signIn()});
    });
    api.use((req, res, next) => {
        const session = req.get('Authorization')?.match(/^Bearer ([a-f0-9]{48})$/)?.[1];
        if (!(sessions.get(session) > Date.now())) return res.sendStatus(401);
        next();
    });
    api.get('/', (_, res) => {
        res.json(db.prepare(`SELECT slug, revision, played AS date,
            json_extract(result, '$.game.seats[' || json_extract(result, '$.winner') || '].faction') AS winner
            FROM results ORDER BY played DESC`).all());
    });
    api.get('/export', (_, res) => {
        const records = db.prepare('SELECT slug, revision, result FROM results ORDER BY played DESC').all();
        res.json({format: 'extracomputer-archive', version: 1,
            records: records.map(row => ({...row, result: JSON.parse(row.result)}))});
    });
    api.get('/:slug', (req, res) => {
        const row = bySlug.get(req.params.slug);
        if (!row) return res.sendStatus(404);
        res.json({...row, result: JSON.parse(row.result)});
    });
    api.post('/:slug/qr', async (req, res) => {
        if (!bySlug.get(req.params.slug)) return res.sendStatus(404);
        const origin = req.get('Origin');
        if (!origin || new URL(origin).host !== req.get('Host')) return res.sendStatus(400);
        res.json({qr: await QRCode.toDataURL(origin + '/games/' + req.params.slug, {width: 640})});
    });
    api.post('/', express.json({limit: '4mb'}), (req, res) => {
        const {result, revision} = req.body ?? {};
        if (!validResult(result) || !points(revision)) return res.sendStatus(400);
        const {game, winner, vp, date} = result;
        const json = JSON.stringify({game, winner, vp, date});
        const previous = byGame.get(game.id);
        const slug = previous?.slug ?? newId();
        // A lost response can safely be retried. Only the winner and final VP
        // are editable. Separate games must never replace an existing snapshot.
        if (previous?.result === json) return res.json({slug, revision: previous.revision});
        if (revision !== (previous?.revision ?? 0)) return res.sendStatus(409);
        if (previous) {
            const original = JSON.parse(previous.result);
            if (original.date !== date || JSON.stringify(original.game) !== JSON.stringify(game)) return res.sendStatus(409);
            db.prepare('UPDATE results SET result = ?, revision = revision + 1 WHERE game_id = ?').run(json, game.id);
        } else {
            db.prepare('INSERT INTO results VALUES (?, ?, 1, ?, ?)').run(game.id, slug, date, json);
        }
        res.json({slug, revision: revision + 1});
    });
    return {signIn, close: () => db.close()};
}
