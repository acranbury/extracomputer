const tableLabels = {
    setup: ["Setup", "Mise en place", "Aufbau", "Подготовка", "Preparación", "设置", "Przygotowanie"],
    round: ["Round", "Manche", "Runde", "Раунд", "Ronda", "轮次", "Runda"],
    active: ["Active", "En cours", "Aktiv", "Активная", "Activa", "当前", "Aktywna"],
    next: ["Next", "Suivante", "Als Nächstes", "Следующая", "Siguiente", "下一位", "Następna"],
    elapsed: ["Turn time", "Temps du tour", "Zugzeit", "Время хода", "Tiempo de turno", "回合用时", "Czas tury"],
    passed: ["Passed", "A passé", "Gepasst", "Пас", "Ha pasado", "已跳过", "Spasowano"],
    pause: ["Pause", "Pause", "Pause", "Пауза", "Pausar", "暂停", "Wstrzymaj"],
    resume: ["Resume", "Reprendre", "Fortsetzen", "Продолжить", "Reanudar", "继续", "Wznów"],
    paused: ["Paused", "En pause", "Pausiert", "На паузе", "En pausa", "已暂停", "Wstrzymano"],
    objectives: ["Objectives", "Objectifs", "Ziele", "Цели", "Objetivos", "目标", "Cele"],
    scoreVP: ["Score VP", "Marquer des PV", "Siegpunkte buchen", "Начислить ПО", "Anotar PV", "记录胜利点", "Zapisz PZ"],
    laws: ["Politics", "Politique", "Politik", "Политика", "Política", "政治", "Polityka"],
    lawCatalog: ["Law reference", "Liste des lois", "Gesetzesübersicht", "Список законов", "Lista de leyes", "法律参考", "Lista praw"],
    history: ["Score history", "Historique des scores", "Punkteverlauf", "История очков", "Historial de puntos", "得分记录", "Historia punktów"],
    allSeats: ["All factions", "Toutes les factions", "Alle Fraktionen", "Все фракции", "Todas las facciones", "所有势力", "Wszystkie frakcje"],
    close: ["Close", "Fermer", "Schließen", "Закрыть", "Cerrar", "关闭", "Zamknij"],
    menu: ["Menu", "Menu", "Menü", "Меню", "Menú", "菜单", "Menu"],
    options: ["Options", "Options", "Optionen", "Настройки", "Opciones", "设置", "Opcje"],
    contact: ["Contact", "Contact", "Kontakt", "Контакты", "Contacto", "联系", "Kontakt"],
    resetDecision: ["Reset decision timer", "Relancer le chronomètre de décision", "Entscheidungstimer zurücksetzen", "Сбросить таймер решения", "Reiniciar cronómetro de decisión", "重置决策计时器", "Zresetuj licznik decyzji"],
    decide: ["Decide!", "À vous de décider !", "Entscheiden!", "Решайте!", "¡Decide!", "请决定！", "Zdecyduj!"],
    seat: ["Seat", "Siège", "Sitz", "Место", "Asiento", "座位", "Miejsce"],
    checkpoint: ["Checkpoint", "Sauvegarde", "Speicherstand", "Сохранение", "Punto de guardado", "存档", "Zapis"]
};

function tableLabel(key)
{
    return tableLabels[key][gLang] ?? tableLabels[key][L_EN];
}

function tableFactionIcon(seat)
{
    const icon = document.createElement("img");
    icon.src = getPlayerFaction(seat, FACTION_ICON);
    icon.alt = "";
    return icon;
}

function tablePhaseName(phase)
{
    if (phase === PHASE_INIT) return tableLabel("setup");
    return gWord[phase >= PHASE_END ? W_PHASE_END : W_PHASE_GALAXY + phase - PHASE_GALAXY]?.[gLang] ?? "";
}

function tableActiveSeat()
{
    if (gActivePhase === PHASE_ACTION && strategyList[gActivePlayer] && isActionEligible(gActivePlayer))
        return strategyList[gActivePlayer][STRATEGY_PLAYER];
    if (gActivePhase === PHASE_STRATEGY && !gbEndOfStrategyPhase &&
        gActivePlayer < gSetupNbPlayer && document.getElementById("idSetSpeaker").style.display !== "block")
        return gActivePlayer;
    const agenda = agendaInProgress();
    if (agenda) return agendaNextVoter(agenda);
    if (gActivePhase === PHASE_AGENDA && gVotingPlayer < gSetupNbPlayer &&
        gAgendaVoting)
        return gVotingPlayer;
}

function tableNextSeat(active)
{
    if (active === undefined) return;
    if (gActivePhase === PHASE_ACTION) {
        for (let offset = 1; offset < strategyList.length; offset++) {
            const index = (gActivePlayer + offset) % strategyList.length;
            if (isActionEligible(index)) return strategyList[index][STRATEGY_PLAYER];
        }
    } else if (gActivePhase === PHASE_STRATEGY) {
        const picks = gSetupNbPlayer <= 4 ? 2 * gSetupNbPlayer : gSetupNbPlayer;
        if (gPlayerChooseCount + 1 < picks) return (active + 1) % gSetupNbPlayer;
    } else if (gActivePhase === PHASE_AGENDA) {
        const agenda = agendaInProgress();
        if (agenda) return agenda.order.filter(seat => agenda.ballots[seat] === null)[1];
        if (active !== gSpeakerPlayerIdx) return (active + 1) % gSetupNbPlayer;
    }
}

function renderTableHeader()
{
    const active = tableActiveSeat();
    const next = tableNextSeat(active);
    for (const [id, value] of [
        ["idTableActive", active === undefined ? undefined : getPlayerFaction(active, FACTION_NAME)],
        ["idTableNext", next === undefined ? undefined : getPlayerFaction(next, FACTION_NAME)],
        ["idTableElapsed", active === undefined ? undefined : fctTransformTime(gCurrentPlayerTimer)]
    ]) {
        const label = document.getElementById(id);
        label.textContent = value ?? "—";
        label.parentElement.hidden = value === undefined;
    }
    document.getElementById("idPauseTable").textContent = tableLabel(gClockRun === 1 ? "pause" : "resume");
    document.getElementById("idDecisionReset").disabled = gClockRun !== 1;
    renderAgendaToolbarAction();
    const paused = document.getElementById("idTablePaused");
    paused.hidden = !gTablePaused;
    document.getElementById("idPausedActionNotice").hidden = !gTablePaused;
    document.querySelector(".clNavBar").classList.toggle("clNavPaused", gTablePaused);
    if (paused.textContent !== tableLabel("paused")) paused.textContent = tableLabel("paused");

    document.querySelectorAll(".clPassed").forEach((label, seat) => {
        label.hidden = gActivePhase !== PHASE_ACTION || !strategyList.some(card =>
            card[STRATEGY_PLAYER] === seat && card[STRATEGY_STATUS] === STRATEGY_PASSED);
    });
}

function updatePauseControls()
{
    const selectors = [
        "#idTurnOrderTab", "#idStatusTab", "#idAgendaTab", "#idVotesTab",
        "#idSetSpeaker", "#idSpeakerToken", "#idStrategyEnd", "#idTelepathic",
        ...AGENDA_PICKERS.map(id => "#" + id)
    ];
    document.querySelectorAll(selectors.join(",")).forEach(panel => {
        panel.inert = gTablePaused;
    });
}

let tableRecordsOpener;

function openTableRecords(focusId = "idTrackingTitle")
{
    const panel = document.getElementById("idTracking");
    if (!panel.open) {
        tableRecordsOpener = document.activeElement;
        panel.show();
    }
    const focus = document.getElementById(focusId);
    focus.focus({preventScroll: true});
    focus.scrollIntoView({block: "nearest"});
}

function closeTableRecords()
{
    clearSecretDrafts();
    document.getElementById("idTracking").close();
    tableRecordsOpener?.focus();
    tableRecordsOpener = undefined;
}

function openScoreHistory(seat)
{
    document.getElementById("idScoreHistorySeat").value = seat;
    renderTableRecords();
    openTableRecords("idScoreHistoryTitle");
}

function openLawReference()
{
    const dialog = document.getElementById("idLawReference");
    renderPoliticalHistory();
    document.getElementById("idLawCatalog").replaceChildren(...gLaw.map(law => {
        const item = document.createElement("li");
        item.textContent = law[gLang] || law[L_EN];
        return item;
    }));
    dialog.showModal();
}
