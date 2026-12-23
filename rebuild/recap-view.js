'use strict';

function createRecap({factions, seatColors, isCurrent, showError}) {
    const byId = id => document.getElementById(id);
    const key = 'extracomputer.rebuild.recap';
    const summary = document.querySelector('.winner-summary');
    const chart = byId('recap-chart');
    const menu = byId('recap-pages');
    const picker = document.createElement('select');
    picker.setAttribute('aria-label', 'Recap page');
    const progress = document.createElement('progress');
    progress.setAttribute('aria-label', 'Recap progress');
    menu.append(picker, progress);
    let result, pages, index;
    function show(page, sync = true) {
        if (!result || !Number.isInteger(page)) return;
        index = (page + pages.length) % pages.length;
        picker.selectedIndex = index;
        progress.value = index + 1;
        summary.hidden = index !== 0;
        chart.hidden = !index;
        const {title, caption, draw} = pages[index];
        byId('recap-title').textContent = title;
        byId('recap-caption').textContent = caption ?? '';
        byId('recap-plot').replaceChildren(...(index ? draw() : []));
        if (sync && isCurrent(result)) {
            try {
                localStorage.setItem(key, result.game.id + '/' + index);
            } catch {
                showError('Could not share this recap page with the Table Display.');
            }
        }
    }
    function restore() {
        if (!result || !isCurrent(result)) return show(0, false);
        let saved;
        try { saved = localStorage.getItem(key); } catch { /* local navigation still works */ }
        const [id, page] = (saved ?? '').split('/');
        show(id === result.game.id && Number.isInteger(+page) && +page >= 0 && +page < pages.length ? +page : 0, false);
    }
    window.addEventListener('storage', event => {
        if (event.key === key && result && isCurrent(result)) restore();
    });
    picker.onchange = () => show(picker.selectedIndex);
    byId('recap-prev').onclick = () => show(index - 1);
    byId('recap-next').onclick = () => show(index + 1);
    document.addEventListener('keydown', event => {
        if (!result || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey ||
            document.querySelector('dialog[open]') || event.target.matches('select, input, textarea')) return;
        const step = {ArrowLeft: -1, ArrowRight: 1, PageDown: 1, PageUp: -1}[event.key];
        if (!step) return;
        event.preventDefault();
        show(index + step);
    });
    return (record, stats) => {
        result = record;
        if (!result) return;
        const data = recapData(result, stats);
        pages = recapPages(result, data, factions, seatColors);
        progress.max = pages.length;
        picker.replaceChildren(...pages.map(({label}, i) => new Option((i + 1) + ' / ' + pages.length + '   ·   ' + label, i)));
        restore();
        return data.players;
    };
}

function recapPages(result, data, factions, seatColors) {
    const {game} = result;
    const {players, cards, rounds, durations, plays, pairs, margins, awards} = data;
    const pages = [{label: 'Victory'}];
    const add = (label, title, caption, draw) => pages.push({label, title, caption, draw});
    const seat = p => game.seats[p.seat];
    const name = p => {
        const player = seat(p).name.trim();
        const text = player || seat(p).faction;
        return text.length > 18 ? text.slice(0, 17) + '…' : text;
    };
    const color = p => seatColors[seat(p).color];
    const percent = (n, total) => total ? Math.round(n * 100 / total) + '%' : '—';
    const time = formatPlayTime;
    const cardLabel = c => {
        const number = el('b', c.number);
        number.className = 'recap-card';
        number.style.backgroundColor = strategyCardColors[c.number - 1];
        return el('span', number, c.name);
    };
    const palette = ['#ffe6a8', '#62e7ff', '#d598ff', '#83e7aa'];
    const ranked = (list, value) => [...list].sort((a, b) => value(b) - value(a));
    function el(tag, ...items) {
        const node = document.createElement(tag);
        node.append(...items);
        return node;
    }
    function icon(p) {
        const img = new Image();
        img.src = factions.get(seat(p).faction).icon;
        img.alt = seat(p).faction;
        return img;
    }
    function label(p) {
        const text = el('span', name(p));
        text.title = name(p);
        return el('div', icon(p), text);
    }
    function table(headings, list, cells) {
        const grid = el('table');
        const row = (tag, values) => el('tr', ...values.map(v => el(tag, v)));
        grid.append(el('thead', row('th', headings)), el('tbody', ...list.map((item, i) => row('td', cells(item, i)))));
        return grid;
    }
    function bar(values, max, colors = palette) {
        const track = el('div');
        track.className = 'recap-bar';
        values.forEach((n, i) => {
            if (!n) return;
            const fill = el('span', values.length === 3 && n / max >= .1 ? n : '');
            fill.style.width = n / max * 100 + '%';
            fill.style.backgroundColor = colors[i];
            track.append(fill);
        });
        return track;
    }
    function leader(list, value, describe) {
        const top = Math.max(...list.map(value));
        const tied = list.filter(x => value(x) === top);
        return tied.length && top ? describe(tied[0], tied.length) : '';
    }
    const standings = ranked(players, p => p.final);
    add('The race', 'The race to ' + game.vpTarget + ' VP',
        (data.corrected ? 'Final points include result corrections. ' : '') +
        leader(players, p => p.burst, (p, count) => 'Biggest round · ' + name(p) + ' +' + p.burst + ' VP in round ' + p.burstRound +
            (count > 1 ? ' (tied)' : '')), () => {
        const chart = el('div');
        chart.className = 'recap-race';
        const svg = (tag, attrs) => {
            const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
            for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
            return node;
        };
        const graph = svg('svg', {viewBox: '0 0 640 370', role: 'img', 'aria-label': 'Cumulative victory points by round'});
        const max = Math.max(game.vpTarget, ...players.flatMap(p => p.points));
        const x = i => 50 + 560 * i / rounds.length;
        const y = n => 316 - 284 * n / max;
        function tick(left, top, value) {
            const text = svg('text', {x: left, y: top, 'text-anchor': 'middle'});
            text.textContent = value;
            graph.append(text);
        }
        const step = Math.max(1, Math.ceil(max / 6));
        for (let n = 0; n < max; n += step) {
            if (max - n < step / 2) continue;
            graph.append(svg('path', {d: 'M50 ' + y(n) + 'h560', stroke: '#526584'}));
            tick(20, y(n) + 6, n);
        }
        tick(20, y(max) + 6, max);
        graph.append(svg('path', {d: 'M50 ' + y(game.vpTarget) + 'h560', stroke: palette[0], 'stroke-dasharray': '7 6'}));
        rounds.forEach((r, i) => {
            if ((rounds.length - i - 1) % Math.ceil(rounds.length / 9) === 0) tick(x(i + 1), 352, 'R' + r);
        });
        for (const p of [...standings].reverse()) {
            const line = svg('polyline', {points: p.points.map((n, i) => x(i) + ',' + y(n)).join(' '),
                stroke: color(p), 'stroke-width': 5, fill: 'none', pathLength: 1});
            const title = svg('title', {});
            title.textContent = name(p) + ' · ' + p.points.slice(1).join(' → ');
            line.append(title);
            graph.append(line);
            p.points.forEach((n, i) => graph.append(svg('circle', {cx: x(i), cy: y(n), r: 6, fill: color(p), stroke: '#091326'})));
        }
        const legend = el('div');
        for (const p of standings) {
            const entry = label(p);
            entry.style.borderLeft = '.32em solid ' + color(p);
            entry.append(el('b', p.final + ' VP'));
            legend.append(entry);
        }
        chart.append(graph, legend);
        return [chart];
    });
    const maxVP = Math.max(1, ...players.map(p => p.vp));
    add('Scoring', 'Where the points came from', data.corrected ? 'Recorded scores before result corrections' :
        data.objectives.length ? 'Most scored · ' + data.objectives[0][0] + ' · ' + data.objectives[0][1] + ' factions' : 'Victory points by source',
        () => [table(['Faction', 'Recorded VP', 'Public', 'Secret', 'Other'], standings, p =>
            [label(p), bar(p.sources, maxVP), ...p.sources.map((v, i) => {
                const value = el('b', v);
                value.style.color = palette[i];
                return value;
            })])]);
    const timed = players.some(p => p.milestones.some(m => m.at != null));
    const first = game.scores?.[0];
    const events = [first && 'First score · ' + name(players[first.seat]), data.hero && 'First Hero · ' + name(data.hero),
        data.custodians && 'Custodians · ' + name(data.custodians)].filter(Boolean);
    if (first) add('Milestones', 'Turning points', events.join('   /   '), () => [
        table(['Faction', 'Rounds led', 'Biggest gain', 'Recovered', ...(timed ? ['First VP', 'Halfway', 'Target'] : [])], standings, p => [
            label(p), p.lead, '+' + p.burst, p.recovery + ' VP', ...(timed ? [1, Math.ceil(game.vpTarget / 2), game.vpTarget] : []).map(n => {
                const at = p.milestones.find(m => m.vp >= n)?.at;
                return at == null ? '—' : time(at);
            }),
        ])]);
    if (cards.some(c => c.picks)) {
        const popular = ranked(cards, c => c.picks);
        const drought = ranked(cards, c => c.drought)[0];
        add('Strategy draft', 'The strategy draft', drought.drought ?
            'Longest wait · ' + drought.name + ' went unpicked for ' + drought.drought + (drought.drought === 1 ? ' round' : ' rounds') : 'Every strategy card was picked in every recorded draft',
            () => [table(['Card', 'Picks', 'Total', 'First pick', 'Avg. position'], popular, c => [
                cardLabel(c), bar([c.picks], popular[0].picks, [strategyCardColors[c.number - 1]]), c.picks, c.first,
                c.picks ? (c.positions / c.picks).toFixed(1) : '—',
            ])]);
        add('Favourites', 'Favourite strategy cards', 'Favourite strategy cards, consecutive picks and trade goods collected',
            () => [table(['Faction', 'Favourite', 'Picks', 'Longest streak', 'Distinct', 'Goods'], ranked(players, p => p.variety), p => [
                label(p), p.favourite.length > 1 ? el('span', ...p.favourite.map(c => {
                    const badge = cardLabel(c).firstChild;
                    badge.title = c.name;
                    return badge;
                })) : p.favourite[0]?.name ?? '—',
                Math.max(...p.picks), p.streak > 1 ? p.streakCard + ' × ' + p.streak : '—', p.variety, p.goods,
            ])]);
    }
    const replies = players.flatMap(p => p.replies).sort((a, b) => a.ms - b.ms);
    if (plays.length) {
        const extremes = ranked(plays, p => p.turn);
        const playLabel = p => p.name + ' · turn ' + p.turn + ' (R' + p.round + ')';
        const played = cards.filter(c => plays.some(p => p.card === c.number));
        add('Card plays', 'When the cards hit the table', 'Earliest · ' + playLabel(extremes.at(-1)) + '   /   Latest · ' + playLabel(extremes[0]),
            () => [table(['Card', 'Turns played', 'Plays', 'Earliest', 'Latest', 'Avg. turn'], played, c => {
                const turns = plays.filter(p => p.card === c.number).map(p => p.turn);
                const distribution = el('div');
                distribution.className = 'recap-play-turns';
                for (const turn of turns) {
                    const dot = el('span');
                    dot.style.left = (turn - 1) / Math.max(1, extremes[0].turn - 1) * 100 + '%';
                    dot.style.backgroundColor = strategyCardColors[c.number - 1];
                    dot.title = 'Turn ' + turn;
                    distribution.append(dot);
                }
                return [cardLabel(c), distribution, turns.length, Math.min(...turns), Math.max(...turns),
                    (turns.reduce((a, b) => a + b) / turns.length).toFixed(1)];
            })]);
    }
    if (replies.length) {
        const rate = item => item.follows / item.replies.length;
        const top = ranked(plays, p => p.follows)[0];
        for (const [list, heading, title, caption] of [
            [cards, 'Card', 'Following the crowd', top.follows ?
                'Most follows · ' + top.name + ' by ' + name(players[top.seat]) + ' in round ' + top.round + ' · ' + top.follows :
                'All recorded secondary decisions were declines'],
            [players, 'Faction', 'Who followed?', 'Fastest reply · ' + name(players[replies[0].seat]) + ' ' + time(replies[0].ms) +
                '   /   Slowest · ' + name(players[replies.at(-1).seat]) + ' ' + time(replies.at(-1).ms)],
        ]) add('Secondaries by ' + heading.toLowerCase(), title, caption, () => [
            table([heading, 'Follow rate', '%', 'Follow', 'Decline'], ranked(list.filter(p => p.replies.length), rate), p =>
                [p.name ? cardLabel(p) : label(p), bar([p.follows], p.replies.length, [p.name ? strategyCardColors[p.number - 1] : color(p)]),
                    percent(p.follows, p.replies.length), p.follows, p.replies.length - p.follows])]);
    }
    if (game.actionTiming?.some(t => t.turns || t.ms)) {
        const timing = p => game.actionTiming[p.seat];
        const order = ranked(players, p => timing(p).ms);
        const detailed = players.some(p => p.turns.length);
        add('Action time', 'Time in Action', 'Totals include secondary decisions' +
            (data.waitMs ? ' · ' + time(data.waitMs) + ' spent waiting for replies' : ''),
            () => [table(['Faction', 'Action time', 'Total', 'Turns', 'Average', ...(detailed ? ['Median', 'Longest'] : [])], order, p => {
                const {ms, turns} = timing(p);
                return [label(p), bar([ms], timing(order[0]).ms, [color(p)]), time(ms), turns, turns ? time(ms / turns) : '—',
                    ...(detailed ? [p.turns.length ? time(p.median) : '—', p.turns.length ? time(p.longest) : '—'] : [])];
            })]);
    }
    if (durations.length) {
        const phaseNames = ['Strategy', 'Action', 'Status', 'Agenda'];
        const totals = phaseNames.map((_, i) => durations.reduce((sum, r) => sum + r.phases[i], 0));
        const tracked = totals.reduce((a, b) => a + b);
        if (tracked) add('Phase times', 'Where the time went',
            'Time in each phase' + (tracked < game.clock.gameMs - 1000 ? ' since tracking began' : ' · breaks excluded'), () => {
                const chart = el('div');
                chart.className = 'recap-phases';
                let start = 0;
                const ring = el('div');
                const stops = totals.map((ms, i) => {
                    const end = start + ms / tracked * 100;
                    const stop = palette[i] + ' ' + start + '% ' + end + '%';
                    start = end;
                    return stop;
                });
                ring.style.background = 'conic-gradient(' + stops.join(',') + ')';
                chart.append(el('div', ring, el('b', time(tracked))), table(['Phase', 'Time', 'Share'], totals, (ms, i) => {
                    const key = el('b', phaseNames[i]);
                    key.style.color = palette[i];
                    return [key, time(ms), percent(ms, tracked)];
                }));
                return [chart];
            });
        const ordered = ranked(durations, r => r.total);
        const longest = ordered[0];
        for (let start = 0; start < durations.length; start += 8) {
            const slice = durations.slice(start, start + 8);
            add('Round times' + (durations.length > 8 ? ' · R' + slice[0].number : ''), 'A galaxy in motion',
                'Longest · round ' + longest.number + '   /   Shortest · round ' + ordered.at(-1).number + '   /   Final round includes play through victory',
                () => [table(['Round', 'Phase time', 'Total', 'Strategy', 'Action', 'Status', 'Agenda', 'Avg. turn'], slice, (r, i) => {
                    const turns = game.recap[start + i].turns;
                    return ['R' + r.number, bar(r.phases, longest.total), time(r.total), ...r.phases.map((ms, j) => {
                        const text = el('span', ms ? time(ms) : '—');
                        text.style.color = palette[j];
                        return text;
                    }), turns.length ? time(turns.reduce((n, t) => n + t.ms, 0) / turns.length) : '—'];
                })]);
        }
    }
    if (players.some(p => p.turns.length)) {
        add('Passing', 'Last to pass', 'Solo turns start after all other factions have passed',
            () => [table(['Faction', 'First to pass', 'Longest solo run', 'Turns'], ranked(players, p => p.firstPass), p =>
                [label(p), p.firstPass, bar([p.solo], Math.max(...players.map(x => x.solo)), [color(p)]), p.solo])]);
    }
    if (game.agendas?.length) {
        const voters = ranked(players, p => p.votes);
        const outcome = m => m.name + ' (' + m.margin + ' vote margin)';
        add('Council', 'The Galactic Council', margins.length ? 'Closest · ' + outcome(margins[0]) +
            (margins.length > 1 ? '   /   Widest · ' + outcome(margins.at(-1)) : '') : game.agendas.length + ' agendas',
            () => [table(['Faction', 'Votes cast', 'Votes', 'Wins', 'Win rate', 'Abstained', 'Decisive', 'Speaker'], voters, p =>
                [label(p), bar([p.votes], voters[0].votes, [color(p)]), p.votes, p.wins + '/' + p.ballots,
                    percent(p.wins, p.ballots), p.abstentions, p.decisive, p.speaker])]);
        const shared = ranked(pairs.filter(p => p.shared), p => p.same / p.shared);
        const duo = p => name(p.a) + ' & ' + name(p.b);
        if (shared.length) add('Alliances', 'Voting alliances', 'Most aligned · ' + duo(shared[0]) +
            '   /   Least aligned · ' + duo(shared.at(-1)), () => [
            table(['Shared votes', ...players.map(icon)], players, a => [label(a), ...players.map(b => {
                const pair = shared.find(p => (p.a === a && p.b === b) || (p.a === b && p.b === a));
                if (!pair) return '—';
                const cell = el('span', percent(pair.same, pair.shared), el('small', pair.same + ' / ' + pair.shared));
                cell.className = 'recap-agreement';
                cell.style.backgroundColor = 'rgb(55 220 233 / ' + (.04 + .38 * pair.same / pair.shared) + ')';
                return cell;
            })])]);
    }
    const expedition = game.expedition;
    if (expedition?.unlocked.length) {
        const order = expedition.unlocked.map(i => players[i]);
        add('Expedition', 'Beyond the frontier', 'First Breakthrough · ' + name(order[0]) + '   /   Latest · ' + name(order.at(-1)),
            () => [table(['Breakthrough order', 'Faction', 'Expedition Slices', 'Claim order'], order, (p, i) => {
                const slices = expedition.claims.flatMap((s, j) => s === p.seat ? [j] : []);
                return [i + 1, label(p), slices.map(j => j + 1).join(', ') || '—',
                    slices.map(j => (expedition.claimOrder?.indexOf(j) + 1) || '—').join(', ') || '—'];
            })]);
    }
    for (const {title, winners, detail} of awards) {
        add(title, title, typeof detail === 'string' ? detail : 'Galactic Awards', () => {
            const gallery = el('div');
            gallery.className = 'recap-awards';
            gallery.style.setProperty('--winners', winners.length);
            winners.forEach((p, i) => {
                const art = factions.get(seat(p).faction);
                const image = new Image();
                image.alt = '';
                image.onerror = () => { image.onerror = null; image.src = art.emblem; };
                image.src = art.portrait;
                const frame = el('div', image);
                frame.className = 'winner-frame';
                const entry = el('div', frame, label(p));
                if (Array.isArray(detail)) entry.append(el('strong', detail[i]));
                gallery.append(entry);
            });
            return [gallery];
        });
    }
    return pages;
}
