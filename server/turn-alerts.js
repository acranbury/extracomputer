// A score or secondary reply republishes the same turn. An initiative correction
// can change the next seat without changing the active player's turn.
export function turnAlerts(room) {
    const {active, next, phase, turn, paused} = room.view;
    if (paused) return [];
    const changed = room.lastTurn !== turn;
    const nextChanged = room.lastNext !== next;
    room.lastTurn = turn;
    room.lastNext = next;
    if (!['Action', 'Agenda'].includes(phase) || !Number.isInteger(active)) return [];

    const alerts = [];
    if (changed) alerts.push({seat: active, phase, upNext: false});
    if ((changed || nextChanged) && Number.isInteger(next) && next !== active) {
        alerts.push({seat: next, phase, upNext: true});
    }
    return alerts;
}
