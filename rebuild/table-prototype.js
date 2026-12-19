'use strict';

// Throwaway comparison of two Table layouts and the current display via ?view=table&variant=A.
function startTablePrototype() {
    const style = document.createElement('link');
    style.rel = 'stylesheet';
    style.href = 'rebuild/table-prototype.css';
    document.head.append(style);

    const bar = document.createElement('nav');
    bar.id = 'prototype-switch';
    bar.setAttribute('aria-label', 'Table design preview');
    bar.innerHTML = '<button aria-label="Previous design">←</button><output></output><button aria-label="Next design">→</button>';
    document.body.append(bar);
    const url = new URL(location.href);
    const names = ['A · Classic', 'B · Council', 'C · Previous'];
    let index = Math.max(0, names.findIndex(name => name[0] === url.searchParams.get('variant')));

    function cycle(step) {
        index = (index + step + names.length) % names.length;
        const key = names[index][0];
        document.body.classList.toggle('table-display', key === 'B');
        document.body.dataset.design = key;
        bar.querySelector('output').textContent = names[index];
        url.searchParams.set('variant', key);
        history.replaceState(null, '', url);
    }
    bar.firstElementChild.onclick = () => cycle(-1);
    bar.lastElementChild.onclick = () => cycle(1);
    window.addEventListener('keydown', event => {
        if (event.altKey || event.ctrlKey || event.metaKey || event.target.closest('input, textarea, select, [contenteditable], .map-tiles')) return;
        if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
        event.preventDefault();
        cycle(event.key === 'ArrowLeft' ? -1 : 1);
    });
    cycle(0);

    return {
        phase: 'Action', round: 3, vpTarget: 10, speaker: 4, activeSeat: 2, actionTurnNumber: 14,
        passedSeats: [1], playedCards: [1, 5],
        seats: [
            ['Maya', 'Sol', 'blue'], ['Sam', 'Letnev', 'red'], ['Alex', 'Hacan', 'yellow'],
            ['Iris', 'Xxcha', 'green'], ['Finn', 'Jol', 'purple'], ['Jo', 'Argent', 'orange'],
        ].map(([name, faction, color]) => ({name, faction, color})),
        strategyPicks: [5, 1, 3, 7, 8, 6].map((card, seat) => ({seat, card})),
    };
}
