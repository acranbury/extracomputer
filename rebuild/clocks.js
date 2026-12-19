'use strict';

// The operator owns the running interval. The display only reads it.
function createClocks({tableDisplay, getGame, publish, storageKey, showError}) {
    const heartbeatKey = storageKey + '.lastTick';
    const panel = document.getElementById('clocks');
    const toggle = document.getElementById('toggle-clocks');
    const paused = document.getElementById('clocks-paused');
    const turnTime = document.getElementById('turn-clock');
    const gameTime = document.getElementById('game-clock');
    let lastTick = 0;

    function format(ms) {
        const total = Math.floor(ms / 1000);
        return [Math.floor(total / 3600), Math.floor(total / 60) % 60, total % 60]
            .map(unit => String(unit).padStart(2, '0')).join(':');
    }

    function elapsed(clock, now) {
        return clock.since === null ? 0 : Math.max(0, now - clock.since);
    }

    function checkpoint(clock, now) {
        const delta = elapsed(clock, now);
        clock.gameMs += delta;
        clock.turnMs += delta;
        if (clock.since !== null) clock.since = now;
    }

    function start(game) {
        game.clock = {gameMs: 0, turnMs: 0, since: Date.now()};
    }

    function resetTurn(game, turnMs = 0) {
        checkpoint(game.clock, Date.now());
        const previous = game.clock.turnMs;
        game.clock.turnMs = turnMs;
        return previous;
    }

    function snapshot() {
        const game = structuredClone(getGame());
        if (game.clock) {
            checkpoint(game.clock, Date.now());
            game.clock.since = null;
        }
        return game;
    }

    function pause() {
        const {clock} = getGame();
        if (!clock || clock.since === null) return;
        checkpoint(clock, Date.now());
        clock.since = null;
        publish();
    }

    function render() {
        const game = getGame();
        panel.hidden = game.phase === 'Setup';
        if (panel.hidden) return;
        const clock = game.clock ??= {gameMs: 0, turnMs: 0, since: null};
        const stopped = clock.since === null;
        toggle.hidden = tableDisplay;
        toggle.textContent = stopped ? 'Resume' : 'Pause';
        paused.hidden = !stopped;
        turnTime.parentElement.hidden = game.phase !== 'Action' && game.phase !== 'Strategy';
        paint();
    }

    function paint() {
        const {clock} = getGame();
        if (!clock) return;
        const delta = elapsed(clock, Date.now());
        turnTime.textContent = format(clock.turnMs + delta);
        gameTime.textContent = format(clock.gameMs + delta);
    }

    if (!tableDisplay) {
        toggle.addEventListener('click', () => {
            const {clock} = getGame();
            if (clock.since !== null) return pause();
            clock.since = Date.now();
            publish();
        });

        window.addEventListener('pagehide', pause);
    }

    function recover() {
        if (tableDisplay) return;
        // A normal close saves exactly. After a crash, charge only through
        // the last heartbeat, never the gap before the next sitting.
        const {clock} = getGame();
        if (clock && clock.since !== null) {
            let savedAt = clock.since;
            try {
                savedAt = Math.max(savedAt, Number(localStorage.getItem(heartbeatKey)) || 0);
            } catch {
                showError('The last clock update could not be read.');
            }
            checkpoint(clock, savedAt);
            clock.since = null;
            publish();
        }
    }

    setInterval(() => {
        const {clock} = getGame();
        if (!clock || clock.since === null) return;
        const now = Date.now();
        if (!tableDisplay && now - lastTick >= 1000) {
            lastTick = now;
            try {
                localStorage.setItem(heartbeatKey, String(now));
            } catch {
                showError('The clock position could not be saved.');
            }
        }
        paint();
    }, 250);

    return {start, render, resetTurn, recover, snapshot};
}
