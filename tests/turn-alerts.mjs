import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {turnAlerts} from '../server/turn-alerts.js';

const room = {};
function update(view) {
    room.view = {...room.view, ...view};
    return turnAlerts(room);
}
const current = (seat, phase = 'Action') => ({seat, phase, upNext: false});
const next = (seat, phase = 'Action') => ({seat, phase, upNext: true});

assert.deepEqual(update({turn: 'pick', phase: 'Strategy', active: 0}), []);
assert.deepEqual(update({turn: 'one', phase: 'Action', active: 0, next: 2}), [current(0), next(2)]);
assert.deepEqual(update({revision: 'score'}), []);
assert.deepEqual(update({next: 1}), [next(1)]);
assert.deepEqual(update({paused: true}), []);
assert.deepEqual(update({paused: false}), []);
assert.deepEqual(update({paused: true, turn: 'two', active: 1, next: 0}), []);
assert.deepEqual(update({paused: false}), [current(1), next(0)]);
assert.deepEqual(update({turn: 'solo', active: 0, next: undefined}), [current(0)]);
assert.deepEqual(update({turn: 'vote', phase: 'Agenda', active: 2, next: 1}),
    [current(2, 'Agenda'), next(1, 'Agenda')]);
assert.deepEqual(update({turn: 'last', active: 1, next: undefined}), [current(1, 'Agenda')]);
assert.deepEqual(update({turn: 'done', active: undefined}), []);

const handlers = {};
const notifications = [];
runInNewContext(readFileSync(new URL('../server/public/player-worker.js', import.meta.url), 'utf8'), {
    self: {
        addEventListener(type, handler) { handlers[type] = handler; },
        registration: {async showNotification(title, options) { notifications.push(options); }},
    },
});
for (const alert of [next(0), current(0), next(1, 'Agenda'), current(1, 'Agenda')]) {
    let delivery;
    handlers.push({data: {json: () => alert}, waitUntil(promise) { delivery = promise; }});
    await delivery;
}
assert.deepEqual(notifications.map(n => n.body),
    ['You’re up next in Action', 'Your Action turn', 'You’re next to vote', 'Your turn to vote']);
assert.ok(notifications.every(n => n.tag === 'turn' && n.renotify));
console.log('Turn alerts passed');
