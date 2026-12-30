'use strict';

// All offsets use the Game Clock so breaks and time between sittings disappear.
function recapTime({clock}) {
    return clock.gameMs + (clock.since === null ? 0 : Math.max(0, Date.now() - clock.since));
}

function recapRound(game) {
    const round = game.recap?.at(-1);
    if (round?.number === game.round) return round;
}

function recordPhase(game) {
    if (game.phase === 'Setup' || !game.clock) return;
    let round = recapRound(game);
    if (!round) {
        round = {number: game.round, phases: [], turns: [], plays: [], passed: [], waitMs: 0};
        (game.recap ??= []).push(round);
    }
    if (round.phases.at(-1)?.name !== game.phase) {
        round.phases.push({name: game.phase, at: recapTime(game)});
    }
    if (game.passedSeats) round.passed = [...game.passedSeats];
}

function validRecap(game) {
    const seat = n => Number.isInteger(n) && Boolean(game.seats[n]);
    const card = n => Number.isInteger(n) && n >= 1 && n <= 8;
    const time = n => Number.isSafeInteger(n) && n >= 0 && n <= game.clock?.gameMs;
    const unique = list => list.length === new Set(list).size;
    const plays = list => Array.isArray(list) && list.every(p => card(p?.card) && seat(p.seat) &&
        time(p.at) && (p.waitForAll === undefined || typeof p.waitForAll === 'boolean') &&
        Number.isSafeInteger(p.turn) && p.turn > 0 && Array.isArray(p.replies) &&
        p.replies.every(r => seat(r?.seat) && r.seat !== p.seat && typeof r.follow === 'boolean' && time(r.ms)) &&
        unique(p.replies.map(r => r.seat))) && unique(list.map(p => p.card));
    const {claimOrder} = game.expedition ?? {};
    if (claimOrder !== undefined && !(Array.isArray(claimOrder) && unique(claimOrder) &&
        claimOrder.every(i => Number.isInteger(i) && i >= 0 && i < 6 && seat(game.expedition.claims[i])))) return false;
    if (game.scores?.some(score => score.at !== undefined && !time(score.at))) return false;
    if (game.actionUndo?.plays !== undefined && !plays(game.actionUndo.plays)) return false;
    if (game.recap === undefined) return true;
    let last = 0;
    return Array.isArray(game.recap) && game.recap.every((r, i) =>
        Number.isSafeInteger(r?.number) && r.number > (game.recap[i - 1]?.number ?? 0) && r.number <= game.round &&
        Array.isArray(r.phases) && r.phases.length && r.phases.every(p => {
            if (!['Strategy', 'Action', 'Status', 'Agenda'].includes(p?.name) || !time(p.at) || p.at < last) return false;
            last = p.at;
            return true;
        }) && time(r.waitMs) && Array.isArray(r.turns) && r.turns.every(t => seat(t?.seat) && time(t.ms) &&
            typeof t.solo === 'boolean') && plays(r.plays) && Array.isArray(r.passed) && unique(r.passed) && r.passed.every(seat) &&
        (r.picks === undefined || (Array.isArray(r.picks) && r.picks.every(p => seat(p?.seat) && card(p.card) &&
            Number.isSafeInteger(p.goods) && p.goods >= 0 && p.goods <= r.number) && unique(r.picks.map(p => p.card)))));
}

function recapData(result, stats = resultStats(result.game)) {
    const {game, winner, vp} = result;
    const {scores = [], agendas = [], recap = []} = game;
    const players = stats.map((stat, seat) => ({
        ...stat, seat, final: vp?.[seat] ?? stat.vp, points: [0], sources: [0, 0, 0], milestones: [],
        lead: 0, deficit: 0, recovery: 0, burst: 0, decisive: 0, picks: Array(8).fill(0),
        goods: 0, streak: 0, turns: [], solo: 0, firstPass: 0, replies: [], follows: 0,
        abstentions: agendas.length - stat.ballots,
    }));
    // Very long games can have large gaps between scoring rounds.
    const rounds = game.round <= 100 ? Array.from({length: game.round}, (_, i) => i + 1) :
        [...new Set([...scores.map(s => s.round), game.round])].sort((a, b) => a - b);
    const objectives = new Map();
    const roundGains = new Map();
    let hero, custodians;
    for (const score of scores) {
        const p = players[score.seat];
        const index = score.kind === 'public' ? 0 : score.kind === 'secret' ? 1 : 2;
        if (!roundGains.has(score.round)) roundGains.set(score.round, players.map(() => 0));
        roundGains.get(score.round)[score.seat] += score.points;
        p.sources[index] += score.points;
        if (index === 0) objectives.set(score.source, (objectives.get(score.source) ?? 0) + 1);
        if (index < 2) {
            p.objectives = (p.objectives ?? 0) + 1;
            if (p.objectives === 3 && game.expansions?.prophecyOfKings) hero ??= p;
        }
        if (scoreCategory(score) === 'custodians') custodians ??= p;
        p.milestones.push({vp: p.sources.reduce((a, b) => a + b), at: score.at});
    }
    let wire = true;
    const corrected = players.some(p => p.final !== p.vp);
    for (const round of rounds) {
        const gains = roundGains.get(round);
        for (const p of players) {
            const gain = gains?.[p.seat] ?? 0;
            if (gain > p.burst) {
                p.burst = gain;
                p.burstRound = round;
            }
            p.points.push(round === game.round ? p.final : p.points.at(-1) + gain);
        }
        const high = Math.max(...players.map(p => p.points.at(-1)));
        const leaders = players.filter(p => p.points.at(-1) === high);
        if (leaders.length !== 1 || leaders[0].seat !== winner) wire = false;
        for (const p of players) {
            p.deficit = Math.max(p.deficit, high - p.points.at(-1));
            if (high && leaders.includes(p)) {
                p.lead++;
                p.recovery = p.deficit;
            }
        }
    }

    const pairs = players.flatMap((a, i) => players.slice(i + 1).map(b => ({a, b, same: 0, shared: 0})));
    const margins = [];
    for (const agenda of agendas) {
        const order = votingOrder(game, agenda.speaker);
        const ballots = players.map(p => agenda.ballots[order.indexOf(p.seat)]);
        for (const pair of pairs) {
            const a = ballots[pair.a.seat], b = ballots[pair.b.seat];
            if (!a || !b) continue;
            pair.shared++;
            if (a.outcome === b.outcome) pair.same++;
        }
        const {totals, leaders} = tallyAgenda(agenda);
        if (totals.size < 2 || !leaders.includes(agenda.ruling.outcome)) continue;
        const [first, second] = [...totals.values()].sort((a, b) => b - a);
        margins.push({name: agenda.name, margin: first - second});
        // Only count a ballot if removing it puts another outcome strictly ahead.
        ballots.forEach((b, seat) => {
            if (b?.outcome === agenda.ruling.outcome && b.votes > first - second) players[seat].decisive++;
        });
    }
    margins.sort((a, b) => a.margin - b.margin);

    const cards = gStrategy.map(([name], i) => ({name, number: i + 1, picks: 0, first: 0, positions: 0,
        drought: 0, gap: 0, replies: [], follows: 0, runs: players.map(() => 0)}));
    const plays = [], durations = [];
    let waitMs = 0;
    recap.forEach((round, i) => {
        const phases = [0, 0, 0, 0];
        round.phases.forEach(({name, at}, j) => {
            const end = round.phases[j + 1]?.at ?? recap[i + 1]?.phases[0].at ?? game.clock.gameMs;
            phases[['Strategy', 'Action', 'Status', 'Agenda'].indexOf(name)] += end - at;
        });
        durations.push({number: round.number, phases, total: phases.reduce((a, b) => a + b)});
        waitMs += round.waitMs;
        if (round.picks) {
            for (const c of cards) {
                const pos = round.picks.findIndex(p => p.card === c.number);
                const pick = round.picks[pos];
                c.gap = pick ? 0 : c.gap + 1;
                c.drought = Math.max(c.drought, c.gap);
                c.runs = c.runs.map((run, seat) => seat === pick?.seat ? run + 1 : 0);
                if (!pick) continue;
                c.picks++;
                c.positions += pos + 1;
                if (!pos) c.first++;
                const p = players[pick.seat];
                p.picks[c.number - 1]++;
                p.goods += pick.goods;
                if (c.runs[p.seat] > p.streak) {
                    p.streak = c.runs[p.seat];
                    p.streakCard = c.name;
                }
            }
        }
        if (round.passed.length) players[round.passed[0]].firstPass++;
        let solo = 0, lastSeat;
        for (const t of round.turns) {
            const p = players[t.seat];
            p.turns.push(t.ms);
            solo = t.solo ? (lastSeat === t.seat ? solo + 1 : 1) : 0;
            lastSeat = t.seat;
            p.solo = Math.max(p.solo, solo);
        }
        for (const play of round.plays) {
            const card = cards[play.card - 1];
            const follows = play.replies.filter(r => r.follow).length;
            plays.push({...play, follows, name: card.name, round: round.number});
            for (const r of play.replies) {
                for (const group of [card, players[r.seat]]) {
                    group.replies.push(r);
                    if (r.follow) group.follows++;
                }
            }
        }
    });
    for (const p of players) {
        const times = [...p.turns].sort((a, b) => a - b);
        const middle = Math.floor(times.length / 2);
        p.longest = times.at(-1) ?? 0;
        p.median = times.length ? (times[middle] + times[Math.floor((times.length - 1) / 2)]) / 2 : 0;
        p.average = times.length ? times.reduce((a, b) => a + b) / times.length : 0;
        p.variety = p.picks.filter(Boolean).length;
        p.favourite = cards.filter(c => p.picks[c.number - 1] && p.picks[c.number - 1] === Math.max(...p.picks));
    }
    const data = {players, rounds, pairs, margins, cards, plays, durations, waitMs, corrected, wire,
        hero, custodians, objectives: [...objectives].sort((a, b) => b[1] - a[1])};
    return {...data, awards: recapAwards(result, data)};
}

function recapAwards({game, winner}, {players, pairs, plays, wire, rounds}) {
    const awards = [];
    const victor = players[winner];
    function award(title, winners, detail) {
        awards.push({title, winners, detail});
    }
    // Rank only qualifying entries. Preserve all ties and their individual figures.
    function best(title, eligible, value, describe) {
        if (!eligible.length) return;
        const high = Math.max(...eligible.map(value));
        const winners = eligible.filter(p => value(p) === high);
        award(title, winners, winners.map(describe));
    }
    const pct = n => Math.round(100 * n) + '%';
    const imperial = p => p.picks[7];
    const repeat = p => Math.max(...p.picks);
    best('The Imperialist', players.filter(p => imperial(p) >= 3), imperial, p => imperial(p) + ' Imperial picks');
    best('Creature of Habit', players.filter(p => repeat(p) >= 4 && p.favourite.some(c => c.number !== 8)),
        repeat, p => p.favourite.filter(c => c.number !== 8).map(c => c.name).join(' & ') + ' × ' + repeat(p));
    best('Jack of All Trades', players.filter(p => p.variety >= 6), p => p.variety, p => p.variety + ' different strategy cards');
    best('The Collector', players.filter(p => p.goods >= 5), p => p.goods, p => p.goods + ' trade goods from strategy cards');
    for (const [title, action, count] of [['The Opportunist', 'followed', p => p.follows],
        ['The Isolationist', 'declined', p => p.replies.length - p.follows]]) {
        const rate = p => count(p) / p.replies.length;
        best(title, players.filter(p => p.replies.length >= 12 && rate(p) >= .75), rate,
            p => count(p) + ' of ' + p.replies.length + ' ' + action + ' · ' + pct(rate(p)));
    }
    const unanimous = plays.filter(p => p.follows === players.length - 1);
    if (unanimous.length) {
        const hosts = players.filter(p => unanimous.some(play => play.seat === p.seat));
        award('Unanimous Consent', hosts, hosts.map(p => 'All followed ' + unanimous.find(play => play.seat === p.seat).name));
    }
    const perfect = p => p.ballots >= 6 && p.wins === p.ballots;
    best('Perfect Record', players.filter(perfect), p => p.wins, p => p.wins + ' wins in ' + p.ballots + ' ballots');
    best('The Diplomat', players.filter(p => !perfect(p) && p.ballots >= 5 && p.wins / p.ballots >= .8),
        p => p.wins / p.ballots, p => p.wins + ' wins in ' + p.ballots + ' ballots');
    const coalitions = pairs.filter(p => p.shared >= 5 && p.same / p.shared >= .8);
    const agreement = Math.max(...coalitions.map(p => p.same / p.shared));
    const allied = coalitions.filter(p => p.same / p.shared === agreement);
    if (allied.length) {
        const winners = players.filter(p => allied.some(({a, b}) => p === a || p === b));
        const pair = allied[0];
        award('The Coalition', winners, allied.length === 1 ?
            'Voted together on ' + pair.same + ' of ' + pair.shared + ' shared ballots' :
            allied.length + ' pairs agreed on ' + pct(agreement) + ' of shared ballots');
    }
    best('The Kingmaker', players.filter(p => p.decisive >= 3), p => p.decisive, p => p.decisive + ' decisive ballots');
    best('The Silent Majority', players.filter(p => p.abstentions >= 5), p => p.abstentions, p => p.abstentions + ' abstentions');
    const times = players.flatMap(p => p.turns);
    const mean = times.reduce((a, b) => a + b, 0) / times.length;
    best('The Speedrunner', players.filter(p => p.turns.length >= 10 && mean > 0 && p.average <= mean * .7),
        p => -p.average, p => formatPlayTime(p.average) + ' per turn · ' + pct(1 - p.average / mean) + ' faster');
    best('The Grand Strategist', players.filter(p => p.longest >= 600000), p => p.longest, p => formatPlayTime(p.longest) + ' in one turn');
    best('The Last One Standing', players.filter(p => p.solo >= 4), p => p.solo, p => p.solo + ' turns after everyone passed');
    const ashes = victor.recovery >= 5;
    if (ashes) award('From the Ashes', [victor], 'Won from ' + victor.recovery + ' VP behind');
    best('The Comeback', players.filter(p => p.recovery >= 4 && !(ashes && p === victor)),
        p => p.recovery, p => 'Caught up from ' + p.recovery + ' VP behind');
    if (wire && rounds.length === game.round) award('Wire to Wire', [victor], 'Led outright at every round end');
    const clutch = (game.scores ?? []).filter(s => s.round === game.round && s.seat === winner).reduce((n, s) => n + s.points, 0);
    if (clutch >= 4 && victor.final === victor.vp) award('The Clutch', [victor], clutch + ' VP in the winning round');
    if (game.clock.gameMs > 43200000) award('The Marathon', players, formatPlayTime(game.clock.gameMs) + ' together at the table');
    return awards;
}
