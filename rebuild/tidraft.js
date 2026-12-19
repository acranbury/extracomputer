'use strict';

const tidraft = (() => {
    const origin = 'https://tidraft.com';
    const factionAliases = {
        barony: 'Letnev', sardakk: 'Sardak', jolnar: 'Jol', naazrokha: 'Naaz',
        vulraith: 'Vuil', ralnel: 'Ral Nel', dws: 'Deepwrought',
    };
    const unsupported = 'This draft format is unsupported. Use a standard 4–6 player TIdraft or set up manually.';
    const incomplete = 'This TIdraft is incomplete. Finish the draft or continue with manual setup.';
    const invalid = 'The TIdraft export has invalid or missing data. Check the link or continue with manual setup.';

    // Offsets from each home position, in TIdraft slice tile order.
    const standard = [[1, 0], [0, 1], [-1, 1]];
    const equidistant = [...standard, [0, 2]];
    const milty = [...standard, [1, 1], [0, 2]];
    const fourPlayerSide = [[-1, 1], [-1, 0], [0, -1], [-3, 2], [-2, 0]];
    const fourPlayerEqSide = fourPlayerSide.filter((_, index) => index !== 3);

    function rotate(offsets, steps) {
        return offsets.map(([x, y]) => {
            for (let step = 0; step < steps; step++) [x, y] = [-y, x + y];
            return [x, y];
        });
    }

    const layouts = new Map([
        ['milty', [0, 1, 2, 3, 4, 5].map(turns => rotate(milty, turns))],
        ['milty4p', [fourPlayerSide, rotate(milty, 4), rotate(fourPlayerSide, 3), rotate(milty, 1)]],
        ['milty5p', [milty, rotate(milty, 1), fourPlayerSide, rotate(milty, 4), rotate(milty, 5)]],
        ['miltyeq', [0, 1, 2, 3, 4, 5].map(turns => rotate(equidistant, turns))],
        ['miltyeq4p', [fourPlayerEqSide, rotate(equidistant, 4), rotate(fourPlayerEqSide, 3), rotate(equidistant, 1)]],
        ['miltyeq5p', [0, 1, 2, 4, 5].map(turns => rotate(equidistant, turns))],
        ['std4p', [3, 4, 0, 1].map(turns => rotate(standard, turns))],
        ['heisen', [0, 1, 2, 3, 4, 5].map(turns => rotate(standard, turns))],
    ]);

    function exportUrl(link) {
        let url;
        try {
            url = new URL(link);
        } catch {
            throw new Error('Enter a completed TIdraft link from tidraft.com.');
        }
        const draftPath = url.pathname.match(/^\/draft\/([a-z0-9-]+)(?:\/raw)?\/?$/i);
        if (url.origin !== origin || !draftPath || url.username || url.password) {
            throw new Error('Enter a completed TIdraft link from tidraft.com.');
        }
        return origin + '/draft/' + draftPath[1] + '/raw';
    }

    function tileLabel(tile) {
        const rotation = tile.rotation ?? 0;
        if (typeof tile.systemId !== 'string' || !/^[a-z0-9-]+$/i.test(tile.systemId) ||
            !Number.isInteger(rotation) || rotation % 60 !== 0) {
            throw new Error(invalid);
        }
        const angle = (rotation % 360 + 360) % 360;
        return tile.systemId + (angle ? '@' + angle : '');
    }

    function readMap(presetMap, slices, layout, seats) {
        if (!Array.isArray(presetMap) || presetMap.length === 0 || presetMap.length > 61) throw new Error(invalid);
        const positions = new Map();
        const homes = new Map();
        for (const tile of presetMap) {
            const {x, y} = tile?.position ?? {};
            if (!Number.isInteger(x) || !Number.isInteger(y) || Math.max(Math.abs(x), Math.abs(y), Math.abs(x + y)) > 4) {
                throw new Error(invalid);
            }
            const key = x + ',' + y;
            if (positions.has(key) || !['SYSTEM', 'HOME', 'OPEN', 'CLOSED'].includes(tile.type)) throw new Error(invalid);
            const entry = {x, y, label: tile.type === 'SYSTEM' ? tileLabel(tile) : ''};
            if (tile.type === 'HOME') {
                if (!Number.isInteger(tile.seat) || !seats[tile.seat] || homes.has(tile.seat)) throw new Error(invalid);
                entry.seat = tile.seat;
                homes.set(tile.seat, entry);
            }
            if (tile.type !== 'CLOSED') positions.set(key, entry);
        }
        if (homes.size !== seats.length) throw new Error(invalid);
        if (layout) {
            for (const [seat, offsets] of layout.entries()) {
                const home = homes.get(seat);
                const tiles = slices?.[seats[seat].slice]?.tiles;
                if (!Array.isArray(tiles) || tiles.length !== offsets.length + 1 || tiles[0]?.type !== 'HOME') {
                    throw new Error(invalid);
                }
                for (const [index, [x, y]] of offsets.entries()) {
                    const tile = tiles[index + 1];
                    const target = positions.get((home.x + x) + ',' + (home.y + y));
                    if (!target || target.seat !== undefined || !['SYSTEM', 'OPEN'].includes(tile?.type)) {
                        throw new Error(invalid);
                    }
                    if (tile.type === 'SYSTEM') target.label = tileLabel(tile);
                }
            }
        }
        return [...positions.values()];
    }

    function readDraft(data, factions, colors) {
        const {players, selections, pickOrder, settings, presetMap, slices} = data ?? {};
        if (!Array.isArray(players) || !Array.isArray(selections) || !Array.isArray(pickOrder) || !settings) {
            throw new Error(invalid);
        }
        const layout = layouts.get(settings.type);
        const preset = settings.draftGameMode === 'presetMap';
        if (players.length < 4 || players.length > 6 || (!preset && layout?.length !== players.length) ||
            (settings.draftGameMode && !preset)) throw new Error(unsupported);
        if (selections.length < pickOrder.length || !pickOrder.length) throw new Error(incomplete);
        if (selections.length !== pickOrder.length) throw new Error(invalid);

        const factionIds = new Map([...factions.keys()].map(id => [id.toLowerCase(), id]));
        const picks = new Map();
        for (const player of players) {
            if (!Number.isInteger(player?.id) || picks.has(player.id)) throw new Error(invalid);
            picks.set(player.id, {name: typeof player.name === 'string' ? player.name.trim() : ''});
        }
        for (const pick of selections) {
            const player = picks.get(pick?.playerId);
            if (!player) throw new Error(invalid);
            switch (pick.type) {
                case 'SELECT_SEAT':
                    player.seat = pick.seatIdx;
                    break;
                case 'SELECT_FACTION':
                    player.faction = factionIds.get(pick.factionId) ??
                        (Object.hasOwn(factionAliases, pick.factionId) ? factionAliases[pick.factionId] : '');
                    if (!player.faction) throw new Error(unsupported);
                    break;
                case 'SELECT_SLICE':
                    player.slice = pick.sliceIdx;
                    break;
                case 'SELECT_SPEAKER_ORDER':
                    player.speakerOrder = pick.speakerOrder;
                    break;
                case 'SELECT_PLAYER_COLOR': {
                    const color = typeof pick.color === 'string' ? pick.color.toLowerCase() : '';
                    player.color = ['magenta', 'pink'].includes(color) ? 'hotpink' : colors.has(color) ? color : '';
                    break;
                }
                case 'SELECT_MINOR_FACTION':
                    throw new Error(unsupported);
            }
        }

        const ordered = Array(players.length).fill(null);
        for (const player of picks.values()) {
            if (!player.faction || !Number.isInteger(player.seat) ||
                (!preset && !Number.isInteger(player.slice))) throw new Error(incomplete);
            if (ordered[player.seat] !== null) throw new Error(invalid);
            ordered[player.seat] = player;
        }
        const speakers = ordered.filter(player => player.speakerOrder === 0);
        let speaker = null;
        if (speakers.length === 1) speaker = speakers[0].seat;
        if (speakers.length === 0 && !settings.draftSpeaker) speaker = 0;
        return {
            seats: ordered.map(({name, faction, color = ''}) => ({name, faction, color})),
            speaker,
            map: readMap(presetMap, slices, preset ? null : layout, ordered),
        };
    }

    async function load(link, factions, colors, signal) {
        const url = exportUrl(link);
        let response;
        try {
            response = await fetch(url, {signal: AbortSignal.any([signal, AbortSignal.timeout(10000)])});
        } catch {
            throw new Error('TIdraft could not be reached. Check the link or continue with manual setup.');
        }
        if (!response.ok) {
            throw new Error('The TIdraft export is unavailable. Check the link or continue with manual setup.');
        }
        let data;
        try {
            data = await response.json();
        } catch {
            throw new Error(invalid);
        }
        return readDraft(data, factions, colors);
    }

    return {load};
})();
