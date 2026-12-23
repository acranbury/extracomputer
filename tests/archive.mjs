import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import express from '../server/node_modules/express/index.js';
import {installArchive} from '../server/archive.js';

const directory = mkdtempSync(join(tmpdir(), 'extracomputer-archive-'));
const database = join(directory, 'games.sqlite');
const template = readFileSync(new URL('../rebuild.html', import.meta.url), 'utf8');
const {game} = JSON.parse(readFileSync(new URL('../recap-demo.json', import.meta.url)));
game.id = 'demo';
game.map = [{private: true}];
const result = {game, winner: 0, date: Date.now()};
let slug;
async function run(check) {
    const app = express();
    const archive = installArchive(app, {database, template, operatorKey: 'test-operator'});
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const url = 'http://127.0.0.1:' + server.address().port;
    const headers = {Authorization: 'Bearer ' + archive.signIn(), 'Content-Type': 'application/json'};
    try {
        await check((path, data) => fetch(url + path, {
            headers, method: data ? 'POST' : 'GET', body: JSON.stringify(data),
        }));
    } finally {
        server.close();
        archive.close();
    }
}
try {
    await run(async request => {
        const write = revision => request('/api/archive', {revision, result});
        const first = await (await write(0)).json();
        slug = first.slug;
        assert.match(slug, /^[a-f0-9]{48}$/);
        assert.deepEqual(await (await write(0)).json(), first);
        result.winner = 1;
        assert.equal((await write(0)).status, 409);
        assert.deepEqual(await (await write(1)).json(), {slug, revision: 2});
        assert.equal((await request('/api/archive', {revision: 2, result: {...result, winner: 22}})).status, 400);
    });
    await run(async request => {
        const link = '/games/' + slug;
        assert.equal((await request(link)).status, 200);
        assert.equal((await request('/games/missing')).status, 404);
        const publicData = await (await request(link + '/result')).json();
        assert.equal(publicData.winner, 1);
        assert.equal(publicData.game.map, undefined);
        const backup = await (await request('/api/archive/export')).json();
        assert.deepEqual(backup.records, [{slug, revision: 2, result}]);
    });
    console.log('Archive persistence, retry, conflict, access scope and export passed');
} finally {
    rmSync(directory, {recursive: true, force: true});
}
