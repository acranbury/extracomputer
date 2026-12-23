// Run with node tests/recap.mjs. Use the same browser scripts as the rebuild.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const scripts = ['clocks', 'scoring', 'agenda', 'results', 'recap'].map(name =>
    readFileSync(new URL('../rebuild/' + name + '.js', import.meta.url), 'utf8'));
const {recapData, validRecap} = runInNewContext(scripts.join('\n') + '\n({recapData, validRecap})', {
    gStrategy: Array.from({length: 8}, (_, i) => ['Card ' + (i + 1)]), agendaCatalog: [],
});

function game(round = 2) {
    return {
        round, seats: [{}, {}, {}, {}], speaker: 0, clock: {gameMs: 43200000}, scores: [],
        recap: Array.from({length: round}, (_, i) => ({
            number: i + 1, phases: [{name: 'Strategy', at: i * 10000}], turns: [], passed: [],
            waitMs: 0, picks: [], plays: [],
        })),
    };
}
const score = (seat, round, points) => ({seat, round, points, kind: 'public', source: 'Objective'});
const data = game => recapData({game, winner: 0});
const award = (g, title) => data(g).awards.find(a => a.title === title);
const has = (g, title) => assert.ok(award(g, title), title);
const absent = (g, title) => assert.equal(award(g, title), undefined, title);

{
    const g = game();
    delete g.recap;
    assert.ok(validRecap(g));
    assert.equal(data(g).awards.length, 0);
    g.scores = [score(1, 1, 3), score(0, 2, 3)];
    absent(g, 'The Comeback');
    absent(g, 'The Clutch');
    g.scores = [score(1, 1, 4), score(0, 2, 4)];
    has(g, 'The Comeback');
    has(g, 'The Clutch');
    g.scores = [score(1, 1, 5), score(0, 2, 6)];
    has(g, 'From the Ashes');
    absent(g, 'The Comeback');
    const corrected = recapData({game: g, winner: 1, vp: [3, 7, 0, 0]});
    assert.equal(corrected.players[0].points.at(-1), 3);
    assert.equal(corrected.players[0].recovery, 0);
    assert.equal(corrected.players[1].vp, 5);
    assert.ok(corrected.awards.some(a => a.title === 'Wire to Wire'));
    absent(g, 'The Marathon');
    g.clock.gameMs++;
    has(g, 'The Marathon');
}
{
    const g = game(6);
    for (const [i, r] of g.recap.entries()) {
        r.picks.push({seat: 0, card: 8, goods: 1}, {seat: 1, card: 2, goods: 0});
        r.picks.push({seat: 2, card: [1, 3, 4, 5, 6, 7][i], goods: 0});
        for (const [threshold, title] of [[3, 'The Imperialist'], [4, 'Creature of Habit'], [5, 'The Collector'], [6, 'Jack of All Trades']]) {
            (i + 1 >= threshold ? has : absent)(g, title);
        }
    }
    assert.ok(validRecap(g));
    assert.equal(data(g).cards[7].first, 6);
    assert.equal(data(g).players[1].streak, 6);
    g.recap[0].picks.push({seat: 3, card: 8, goods: 0});
    assert.ok(!validRecap(g));
}
{
    const g = game(12);
    for (const [i, r] of g.recap.entries()) {
        r.plays.push({card: 4, seat: 0, at: i * 10000, turn: 1, replies: [
            {seat: 1, follow: i < 9, ms: 1000}, {seat: 2, follow: i >= 9, ms: 2000},
        ]});
        if (i < 11) absent(g, 'The Opportunist');
    }
    has(g, 'The Opportunist');
    has(g, 'The Isolationist');
    absent(g, 'Unanimous Consent');
    assert.equal(data(g).cards[3].replies.length, 24);
    const play = g.recap[0].plays[0];
    play.replies[1].follow = true;
    absent(g, 'Unanimous Consent');
    absent(g, 'The Isolationist');
    play.replies.push({seat: 3, follow: true, ms: 123});
    has(g, 'Unanimous Consent');
    assert.ok(validRecap(g));
    play.replies.push(play.replies[0]);
    assert.ok(!validRecap(g));
}
{
    const g = game();
    const turns = g.recap[0].turns;
    for (let i = 0; i < 9; i++) turns.push({seat: 0, ms: 10000, solo: false});
    turns.push({seat: 1, ms: 599999, solo: false});
    absent(g, 'The Speedrunner');
    absent(g, 'The Grand Strategist');
    turns.push({seat: 0, ms: 10000, solo: false});
    has(g, 'The Speedrunner');
    for (let i = 0; i < 3; i++) turns.push({seat: 1, ms: 600000, solo: true});
    absent(g, 'The Last One Standing');
    turns.push({seat: 1, ms: 600000, solo: true}, {seat: 2, ms: 600000, solo: false});
    has(g, 'The Last One Standing');
    assert.equal(award(g, 'The Grand Strategist').winners.length, 2);
    assert.equal(data(g).durations[0].total, 10000);
    turns[0].ms = -1;
    assert.ok(!validRecap(g));
}
{
    const g = game();
    const vote = (outcome, votes) => ({outcome, votes});
    const agenda = {speaker: 3, outcomes: ['For', 'Against'], ruling: {outcome: 'For'},
        ballots: [vote('For', 4), vote('For', 2), vote('Against', 4), null]};
    g.agendas = Array(2).fill(agenda);
    absent(g, 'The Kingmaker');
    g.agendas = Array(4).fill(agenda);
    has(g, 'The Kingmaker');
    assert.equal(data(g).players[1].decisive, 0);
    absent(g, 'The Coalition');
    absent(g, 'The Silent Majority');
    g.agendas.push(agenda);
    has(g, 'The Coalition');
    has(g, 'The Silent Majority');
    has(g, 'The Diplomat');
    absent(g, 'Perfect Record');
    g.agendas.push(agenda);
    has(g, 'Perfect Record');
    absent(g, 'The Diplomat');
}
console.log('Recap thresholds, ties, corrections, legacy results and validation passed');
