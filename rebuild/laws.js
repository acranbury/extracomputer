'use strict';

// The agenda log is append-only. A repeal names the original agenda by its
// one-based position, even when the same card is drawn again later.
function lawRecord(agendas) {
    const active = new Map();
    const repealedBy = new Map();
    for (const [index, vote] of agendas.entries()) {
        const {enacted = false, repeal = null} = vote.ruling;
        if (typeof enacted !== 'boolean') return null;
        if (repeal !== null) {
            if (!active.delete(repeal)) return null;
            repealedBy.set(repeal, vote);
        }
        if (enacted) active.set(index + 1, vote);
    }
    return {active, repealedBy};
}

function lawLabels(active, short = false) {
    const names = Array.from(active.values(), law => law.name.trim().toLowerCase());
    // Custom agendas may share a name. Use the same identifier for voting and repeal.
    const duplicates = new Set(names).size !== names.length;
    return Array.from(active, ([id, law]) => {
        if (short && !duplicates) return law.name;
        return law.name + ' · ' + law.ruling.outcome + ' · Round ' + law.round + (duplicates ? ' · #' + id : '');
    });
}

// Before conversion was tracked, elections used the combined faction name.
function isFirmamentName(name) {
    return ['The Firmament', 'The Obsidian', 'The Firmament/Obsidian'].includes(name);
}

function createLawReference({seatName, factions, tableDisplay}) {
    const button = document.getElementById('show-laws');
    const dialog = document.getElementById('laws-dialog');
    const list = document.getElementById('active-laws');
    const summary = document.getElementById('law-summary');
    const history = document.getElementById('agenda-history');
    let rendered;

    button.onclick = () => {
        dialog.showModal();
        dialog.scrollTop = 0;
    };

    function textElement(tag, text) {
        const node = document.createElement(tag);
        node.textContent = text;
        return node;
    }

    function render(game) {
        const records = game.agendas ?? [];
        button.hidden = !records.length;
        if (button.hidden) {
            summary.hidden = true;
            dialog.close();
            rendered = undefined;
            history.replaceChildren();
            list.replaceChildren();
            return;
        }
        const compactSummary = tableDisplay && game.phase === 'Action';
        const key = JSON.stringify([game.seats, records, compactSummary]);
        if (key === rendered) return;
        rendered = key;
        const {active, repealedBy} = lawRecord(records);
        button.textContent = 'Laws (' + active.size + ') & agendas';
        document.getElementById('no-laws').hidden = active.size > 0;
        const opened = new Set([...history.querySelectorAll('details[open]')].map(item => item.dataset.record));
        const entries = records.map((vote, index) => {
            const id = index + 1;
            const detail = document.createElement('details');
            detail.dataset.record = id;
            detail.open = opened.has(String(id));
            const {outcome, tieBreak, enacted, repeal} = vote.ruling;
            detail.append(textElement('summary', 'Round ' + vote.round + ' · ' + vote.name + ' · ' + outcome));
            const speaker = seatName(game.seats[vote.speaker]);
            detail.append(textElement('p', 'Confirmed · ' + outcome + (tieBreak ? ' · Speaker tie-break by ' + speaker : '')));
            if (enacted) {
                const later = repealedBy.get(id);
                detail.append(textElement('p', later ?
                    'Enacted · Repealed by ' + later.name + ' in round ' + later.round : 'Enacted · Active law'));
            }
            if (repeal) detail.append(textElement('p', 'Repealed ' + records[repeal - 1].name));
            const {totals} = tallyAgenda(vote);
            detail.append(textElement('p', [...totals].map(([name, votes]) => name + ' ' + votes).join(' · ')));
            const ballots = document.createElement('ol');
            const order = votingOrder(game, vote.speaker);
            vote.ballots.forEach((ballot, i) => {
                const faction = seatName(game.seats[order[i]]);
                const row = textElement('li', faction + (ballot ? ' · ' + ballot.outcome + ' · ' + ballot.votes : ' · Abstained'));
                if (ballot?.outcome === outcome) row.append(textElement('strong', ' · Agenda Win'));
                ballots.append(row);
            });
            detail.append(ballots);
            return detail;
        });
        summary.hidden = !active.size;
        summary.querySelector('ul').replaceChildren(...Array.from(active.values(), law => {
            const {outcome} = law.ruling;
            const item = textElement('li', law.name);
            if (tableDisplay && law.mode === 'ForAgainst' && outcome === 'For') return item;
            const seat = law.mode === 'ElectPlayer' && game.seats.find(seat => seatName(seat) === outcome ||
                (isFirmamentName(outcome) && isFirmamentName(seatName(seat))));
            const faction = seat && factions.get(seat.faction);
            if (compactSummary && faction) {
                const logo = document.createElement('img');
                logo.className = 'faction-icon';
                logo.src = faction.icon;
                logo.alt = logo.title = faction.name;
                item.append(' ', logo);
            } else {
                item.append(' · ' + (faction?.name ?? outcome));
            }
            return item;
        }));
        const labels = lawLabels(active);
        list.replaceChildren(...Array.from(active.keys(), (id, index) => {
            const item = document.createElement('li');
            const link = textElement('button', labels[index]);
            link.type = 'button';
            link.onclick = () => {
                const detail = entries[id - 1];
                detail.open = true;
                detail.querySelector('summary').focus();
                detail.scrollIntoView({block: 'nearest'});
            };
            item.append(link);
            return item;
        }));
        history.replaceChildren(...entries.slice().reverse());
    }

    return {render};
}
