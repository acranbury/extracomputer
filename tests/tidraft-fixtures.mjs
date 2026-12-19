// The public export uses player IDs in pick order and axial coordinates in map order.
export function completedDraft(count) {
    const playerIds = [40, 5, 12, 21, 99, 3].slice(0, count);
    const factions = ['arborec', 'sol', 'argent', 'bastion', 'dws', 'ralnel'];
    const colors = ['Red', 'Blue', 'Green', 'Purple', 'Yellow', 'Magenta'];
    const homePositions = [[0, -3], [3, -3], [3, 0], [0, 3], [-3, 3], [-3, 0]];
    const homeIndices = {4: [2, 4, 5, 1], 5: [0, 1, 2, 4, 5], 6: [0, 1, 2, 3, 4, 5]}[count];
    const players = playerIds.map((id, index) => ({id, name: 'Player ' + (index + 1)})).reverse();
    const selections = playerIds.flatMap((playerId, seatIdx) => [
        {type: 'SELECT_SLICE', playerId, sliceIdx: seatIdx},
        {type: 'SELECT_FACTION', playerId, factionId: factions[seatIdx]},
        {type: 'SELECT_SEAT', playerId, seatIdx},
        ...(count === 6 ? [{type: 'SELECT_PLAYER_COLOR', playerId, color: colors[seatIdx]}] : []),
        ...(count === 5 && seatIdx === 1 ? [{type: 'SELECT_PLAYER_COLOR', playerId, color: 'Black'}] : []),
        ...(count === 5 && seatIdx === 4 ? [{type: 'SELECT_PLAYER_COLOR', playerId, color: 'Blue'}] : []),
        ...(count === 5 ? [{type: 'SELECT_SPEAKER_ORDER', playerId, speakerOrder: (seatIdx + 3) % 5}] : []),
    ]);
    const presetMap = [];
    for (let x = -3; x <= 3; x++) {
        for (let y = -3; y <= 3; y++) {
            if (Math.abs(x + y) > 3) continue;
            const position = {x, y};
            const seat = homeIndices.findIndex(index => homePositions[index][0] === x && homePositions[index][1] === y);
            let tile = {type: 'OPEN'};
            if (seat >= 0) tile = {type: 'HOME', seat};
            if (x === 0 && y === 0) tile = {type: 'SYSTEM', systemId: '18'};
            if (count === 4 && x === 0 && y === -3) tile = {type: 'SYSTEM', systemId: '85A', rotation: 180};
            presetMap.push({idx: presetMap.length, position, ...tile});
        }
    }
    const slices = playerIds.map((_, seatIdx) => ({
        name: 'Slice ' + (seatIdx + 1),
        tiles: [
            {type: 'HOME'},
            ...Array.from({length: 5}, (_, index) => ({
                type: 'SYSTEM', systemId: String(20 + seatIdx * 5 + index),
            })),
        ],
    }));
    return {
        settings: {
            type: {4: 'milty4p', 5: 'milty5p', 6: 'milty'}[count],
            draftSpeaker: count === 5,
            draftPlayerColors: count !== 4,
        },
        players, selections, pickOrder: selections.map(pick => pick.playerId), presetMap, slices,
    };
}
