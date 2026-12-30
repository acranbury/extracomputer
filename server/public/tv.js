'use strict';

function connectTableDisplay(render, status) {
    window.addEventListener('hashchange', () => location.reload());
    const watch = location.hash.slice(1);
    const unavailable = 'Table Display unavailable. Check the TV link under Game → Player devices & TV.';
    function requestCode() {
        if (watch) status(unavailable);
        const form = document.createElement('form');
        form.className = 'draft-controls';
        form.innerHTML = `<label>4-digit TV code <input inputmode="numeric" aria-describedby="sync-error" autocomplete="off"></label>
            <button>Open Table Display</button>`;
        const input = form.querySelector('input');
        form.onsubmit = event => {
            event.preventDefault();
            // Normalize TV keyboard input before checking length so a space or # cannot truncate a digit.
            const code = input.value.normalize('NFKC').replace(/\s/g, '').replace(/^#/, '');
            if (!/^[0-9]{4}$/.test(code)) {
                status('Enter the four digits shown next to the TV link.');
                input.focus();
                input.select();
                return;
            }
            if (code === watch) location.reload();
            else location.hash = code;
        };
        document.querySelector('main').append(form);
    }
    if (!/^[0-9]{4}$/.test(watch)) return requestCode();
    let finished = false;
    function connect() {
        status('Connecting to the table…');
        const socket = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/room');
        socket.onopen = () => socket.send(JSON.stringify({watch}));
        socket.onmessage = event => {
            const {display} = JSON.parse(event.data);
            if (!display) return status('Waiting for the Table Operator to reconnect…');
            const {game, final, sentAt} = display;
            // The TV and laptop may have different wall clocks.
            if (game.clock.since !== null) game.clock.since += Date.now() - sentAt;
            finished = Boolean(final);
            status('');
            render(game, final);
        };
        socket.onclose = event => {
            if (finished) return;
            if (event.code === 4002) {
                status('Too many incorrect TV codes. Retrying in one minute…');
                setTimeout(connect, 60000);
                return;
            }
            if (event.code === 4001) return requestCode();
            status('Lost connection to the table. Reconnecting…');
            setTimeout(connect, 2500);
        };
    }
    connect();
}
