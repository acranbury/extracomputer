const LEGACY_MARKER = "010000100101010101000111";
const RECOVERY_PHASES = {
    0: "Setup", 1: "Galaxy setup", 2: "Strategy", 3: "Action", 4: "Status", 5: "Agenda"
};
const PENDING_PANELS = ["idSetSpeaker", "idSpeakerToken", "idStrategyEnd", "idStrategyDone", "idTelepathic"];
const ACTION_BUTTONS = ["idActionS1", "idActionS2", "idActionTactical", "idActionPass"];
const AGENDA_PICKERS = ["idModalPlanet", "idModalLaw", "idModalObj", "idModalStrategy", "idModalOther"];

function savedInteger(value, min, max = Number.MAX_SAFE_INTEGER)
{
    return (typeof value === "number" || (typeof value === "string" && /^-?\d+$/.test(value))) &&
        Number.isSafeInteger(Number(value)) && Number(value) >= min && Number(value) <= max;
}

function checkpoint(key)
{
    const raw = localStorage.getItem(key);
    if (raw === null) return {};
    try {
        const data = JSON.parse(raw);
        if (data && Object.hasOwn(data, "version") && data.version !== 1)
            return {error: "Unsupported snapshot version " + String(data.version) + "."};
        if (data?.version === 1 && validSaveFields(data.fields)) return {fields: data.fields};
    } catch {
        // Treat a truncated write or invalid nested JSON as a damaged checkpoint.
    }
    return {error: "A saved checkpoint is damaged or incomplete."};
}

function validSaveFields(fields, legacy = false)
{
    if (!fields || typeof fields !== "object" || Array.isArray(fields)) return false;
    const integer = (key, min, max) => savedInteger(fields[key], min, max);
    if (!integer("gSetupNbPlayer", 1, 8) || !integer("cVERSION", 100) ||
        !integer("gActivePhase", 0, 15) || !Object.hasOwn(RECOVERY_PHASES, Number(fields.gActivePhase) % PHASE_END))
        return false;

    if (fields.mapString !== undefined) {
        if (typeof fields.mapString !== "string" || fields.mapString.length > 4096) return false;
        try {
            if (fields.mapString) parseGameMap(fields.mapString);
        } catch {
            return false;
        }
    }

    const count = Number(fields.gSetupNbPlayer);
    const phase = Number(fields.gActivePhase) % PHASE_END;
    if (!integer("gSpeakerPlayerIdx", 0, count - 1) && Number(fields.gSpeakerPlayerIdx) !== 255) return false;
    if (!integer("gActivePlayer", 0, phase === PHASE_STRATEGY ? count - 1 : strategyList.length - 1) &&
        !(phase === PHASE_STRATEGY && Number(fields.gActivePlayer) === 255)) return false;

    for (const key of ["gTurnCounter", "gRoundCounter", "gGameDuration", "idOptionVPWin"])
        if (!integer(key, 0)) return false;
    if (!integer("gAgendaPhase", 0, 1) || !integer("gAgendaStep", 1, 2)) return false;

    for (let seat = 0; seat < count; seat++) {
        const key = "gPlayerData" + seat;
        if (!integer(key + PLAYER_FACTION, 0, factionList.length - 1) ||
            !integer(key + PLAYER_COLOR, 0, playerColorList.length - 1) || !integer("VP" + seat, -999))
            return false;
        for (const field of [PLAYER_CLOCK, PLAYER_NBSPEAKER, PLAYER_INFLUENCE])
            if (!integer(key + field, 0)) return false;
    }

    const cards = strategyList.map((_, card) => Number(fields["strategyList" + card + STRATEGY_PLAYER]));
    const statuses = strategyList.map((_, card) => Number(fields["strategyList" + card + STRATEGY_STATUS]));
    for (let card = 0; card < cards.length; card++) {
        const key = "strategyList" + card;
        if ((!integer(key + STRATEGY_PLAYER, 0, count - 1) &&
             !integer(key + STRATEGY_PLAYER, STRATEGY_SECONDPICK, STRATEGY_SECONDPICK + count - 1) &&
             Number(fields[key + STRATEGY_PLAYER]) !== 255 && !legacy) ||
            !integer(key + STRATEGY_STATUS, STRATEGY_DISABLED, STRATEGY_PASSED) ||
            !integer(key + STRATEGY_TG, 0)) return false;
    }
    if (typeof fields.strategyNaalu !== "string") return false;
    if (legacy) return true;

    if (!integer("currentTimer", 0) || !integer("statusStep", 0, 1) || !integer("draftCount", 0, 8))
        return false;
    if (phase === PHASE_ACTION) {
        if (Number(fields.gSpeakerPlayerIdx) === 255) return false;
        const active = Number(fields.gActivePlayer);
        if (cards[active] >= count || ![STRATEGY_AVAILABLE, STRATEGY_PLAYED].includes(statuses[active]))
            return false;
        for (let seat = 0; seat < count; seat++) {
            const owned = cards.flatMap((owner, index) =>
                owner % STRATEGY_SECONDPICK === seat ? [index] : []);
            if (owned.length !== (count <= 4 ? 2 : 1) ||
                owned.some(index => statuses[index] === STRATEGY_DISABLED) ||
                owned.some(index => statuses[index] === STRATEGY_PASSED) !==
                    owned.every(index => statuses[index] === STRATEGY_PASSED) ||
                (owned.includes(active) && owned[0] !== active)) return false;
        }
    }

    try {
        const {objectives, scores, reveals, revealRequested, agendas} = JSON.parse(fields.records);
        if (!validPoliticalAgendas(agendas, count) || !Array.isArray(objectives) || !Array.isArray(scores) || !Array.isArray(reveals) ||
            !objectives.every(card => typeof card?.name === "string" &&
                ([1, 2].includes(card.stage) || (card.stage === 0 && typeof card.secret === "string")) &&
                (card.id === undefined || (typeof card.id === "string" && card.id.length > 0))) ||
            (revealRequested !== undefined && !savedInteger(revealRequested, 0)) ||
            !scores.every(score => Number.isInteger(score?.seat) && score.seat >= 0 && score.seat < count &&
                Number.isSafeInteger(score.points) && typeof score.name === "string" &&
                (score.agenda === undefined || (Number.isInteger(score.agenda) && agendas?.[score.agenda - 1]?.ruling &&
                    score.name === agendas[score.agenda - 1].card && score.round === agendas[score.agenda - 1].round &&
                    score.phase === PHASE_AGENDA && score.points !== 0 &&
                    scores.filter(other => other?.agenda === score.agenda && other.seat === score.seat).length === 1)) &&
                (score.objective === undefined || savedInteger(score.objective, 0, objectives.length - 1) ||
                    objectives.some(card => card.id === score.objective))) ||
            !reveals.every(round => Number.isSafeInteger(round) && round >= 0)) return false;
        const unresolved = agendas?.find(agenda => !agenda.ruling);
        if (unresolved && (phase !== PHASE_AGENDA || unresolved.round !== Number(fields.gTurnCounter))) return false;
        return fields.pending === undefined || validPending(JSON.parse(fields.pending), count);
    } catch {
        return false;
    }
}

function legacySave()
{
    if (localStorage.getItem("NEKROVIRUS") !== LEGACY_MARKER) return {};
    const fields = Object.fromEntries(Object.keys(localStorage).filter(key =>
        /^(?:cVERSION|NEKROVIRUS|g(?:SetupNbPlayer|PlayerData\d+|TurnCounter|RoundCounter|GameDuration|ActivePhase|SpeakerPlayerIdx|AgendaPhase|AgendaStep|ActivePlayer)|idOptionVPWin|VP\d+|strategy(?:List\d+|Naalu))$/.test(key))
        .map(key => [key, localStorage.getItem(key)]));
    const version = Number(fields.cVERSION);
    if (version < 700 || version >= 800 || !Number.isInteger(version))
        return {raw: fields, error: "Unsupported legacy save version " + (fields.cVERSION ?? "(missing)") +
            ". Recovery supports legacy version 7 saves."};
    if (!validSaveFields(fields, true))
        return {raw: fields, error: "The legacy save has missing or invalid game fields."};
    return {raw: fields, fields};
}

function getRecovery()
{
    const current = checkpoint(SAVE_KEY);
    if (current.fields) return current;
    const previous = checkpoint(SAVE_KEY + ".previous");
    if (previous.fields) return {...previous, error: current.error ?? "Recovered the previous checkpoint."};
    const legacy = legacySave();
    return {legacy, error: legacy.error ?? current.error ?? previous.error};
}

function reportRecovery(recovery)
{
    const preview = document.getElementById("idContinuePreview");
    const fields = recovery.fields ?? recovery.legacy?.fields;
    preview.hidden = !fields;
    if (fields) {
        const phase = Number(fields.gActivePhase);
        const pending = JSON.parse(fields.pending ?? "null");
        let seat;
        if (phase === PHASE_ACTION) seat = fields["strategyList" + fields.gActivePlayer + STRATEGY_PLAYER];
        else if (phase === PHASE_STRATEGY && !pending?.panels.includes("idSetSpeaker")) seat = fields.gActivePlayer;
        else if (phase === PHASE_AGENDA && pending?.agenda?.voting && !pending.agenda.done) seat = pending.agenda.voter;
        if (phase === PHASE_AGENDA) {
            const agenda = JSON.parse(fields.records ?? "{}").agendas?.find(item => !item.ruling);
            if (agenda) seat = agendaNextVoter(agenda);
        }
        const faction = factionList[fields["gPlayerData" + seat + PLAYER_FACTION]]?.[FACTION_NAME];
        const date = new Date(Number(fields.checkpointAt));
        const timestamp = Number.isNaN(date.getTime()) ? "" : date.toLocaleString(document.documentElement.lang);
        preview.textContent = [
            tableLabel("round") + " " + fields.gTurnCounter,
            tablePhaseName(phase),
            tableLabel("seat") + " " + (faction ? (Number(seat) + 1) + " · " + faction : "—"),
            tableLabel("checkpoint") + " " + (timestamp || fctTransformTime(Number(fields.gGameDuration)))
        ].join(" · ");
    }
    const message = document.getElementById("idNoContinue");
    message.textContent = recovery.error ?? "";
    message.style.display = recovery.error ? "block" : "none";
    document.getElementById("idLegacyExport").hidden = !recovery.legacy?.raw && !legacySave().raw;
}

function exportLegacySave()
{
    const {raw} = legacySave();
    if (!raw) return;
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([JSON.stringify(raw, null, 2)], {type: "application/json"}));
    link.download = "extracomputer-legacy-save.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function previewLegacySave(original)
{
    const form = document.getElementById("idLegacyRecovery");
    const fields = {...original};
    const count = Number(fields.gSetupNbPlayer);
    const phase = Number(fields.gActivePhase) % PHASE_END;
    const roster = Array.from({length: count}, (_, seat) =>
        factionList[Number(fields["gPlayerData" + seat + PLAYER_FACTION])][FACTION_NAME]);
    document.getElementById("idLegacySummary").textContent =
        RECOVERY_PHASES[phase] + " phase, round " + fields.gTurnCounter + ". Seats: " + roster.join(", ") + ".";
    const cards = document.getElementById("idLegacyCards");
    cards.replaceChildren();
    const statusSelects = [];
    const selects = strategyList.map((card, index) => {
        const label = document.createElement("label");
        const select = document.createElement("select");
        const key = "strategyList" + index + STRATEGY_PLAYER;
        select.add(new Option("Unassigned", 255));
        roster.forEach((name, seat) => select.add(new Option((seat + 1) + ". " + name, seat)));
        const oldOwner = Number(fields[key]) % STRATEGY_SECONDPICK;
        select.value = oldOwner < count ? oldOwner : 255;
        label.append((index ? card[STRATEGY_NAME_EN + gLang] : "Initiative zero (" + fields.strategyNaalu + ")") + " ", select);
        cards.append(label);
        if (phase === PHASE_ACTION) {
            const status = document.createElement("select");
            status.setAttribute("aria-label", label.firstChild.textContent.trim() + " status");
            status.add(new Option("Available", STRATEGY_AVAILABLE));
            status.add(new Option("Played", STRATEGY_PLAYED));
            status.add(new Option("Passed", STRATEGY_PASSED));
            status.value = Number(fields["strategyList" + index + STRATEGY_STATUS]) || STRATEGY_AVAILABLE;
            status.disabled = select.value === "255";
            select.onchange = () => { status.disabled = select.value === "255"; };
            statusSelects[index] = status;
            cards.append(" ", status);
        }
        cards.append(document.createElement("br"));
        return select;
    });
    const active = form.elements.activeSeat;
    active.replaceChildren(...roster.map((name, seat) => new Option((seat + 1) + ". " + name, seat)));
    const oldActive = Number(fields["strategyList" + fields.gActivePlayer + STRATEGY_PLAYER]) % STRATEGY_SECONDPICK;
    active.value = oldActive < count ? oldActive : "";
    active.closest("label").hidden = phase !== PHASE_ACTION;
    active.required = phase === PHASE_ACTION;
    form.querySelector("[role=status]").textContent = "";
    form.hidden = false;

    form.onsubmit = event => {
        event.preventDefault();
        selects.forEach((select, card) => {
            const owner = Number(select.value);
            const ownerKey = "strategyList" + card + STRATEGY_PLAYER;
            const statusKey = "strategyList" + card + STRATEGY_STATUS;
            fields[ownerKey] = owner;
            if (owner === 255) fields[statusKey] = STRATEGY_DISABLED;
            else if (phase === PHASE_ACTION) fields[statusKey] = Number(statusSelects[card].value);
            else if (phase === PHASE_STRATEGY || Number(fields[statusKey]) === STRATEGY_DISABLED)
                fields[statusKey] = STRATEGY_AVAILABLE;
        });
        if (phase === PHASE_ACTION)
            fields.gActivePlayer = selects.findIndex(select => select.value === active.value);

        fields.currentTimer = 0;
        fields.statusStep = 0;
        fields.draftCount = phase === PHASE_STRATEGY ? selects.slice(1).filter(select => select.value !== "255").length : 0;
        fields.records = JSON.stringify({
            objectives: [], reveals: [],
            scores: roster.flatMap((_, seat) => Number(fields["VP" + seat]) ?
                [{seat, points: Number(fields["VP" + seat]), name: "Opening balance", round: 0}] : [])
        });
        if (!validSaveFields(fields)) {
            form.querySelector("[role=status]").textContent =
                "Check card ownership and the active seat. Each action-phase seat needs its full set of cards, and the active seat must still be in play.";
            return;
        }
        try {
            localStorage.setItem(SAVE_KEY, JSON.stringify({version: 1, fields}));
        } catch {
            form.querySelector("[role=status]").textContent = "The migrated checkpoint could not be written. The original save is still available.";
            return;
        }
        form.hidden = true;
        fctStartScreen("continue");
    };
}

function pendingSave()
{
    const visible = id => document.getElementById(id).style.display === "block";
    const phase = gActivePhase % PHASE_END;
    return {
        previousSpeaker: gPreviousSpeaker,
        naaluCard: gNaaluStrategy,
        lastActivity: gLastActivity,
        decisionTimer: Number(gDecisionTimer),
        panels: PENDING_PANELS.filter(visible),
        actions: phase === PHASE_ACTION ? ACTION_BUTTONS.filter(id => document.getElementById(id)?.classList.contains("clActionActive")) : [],
        swapCards: Array.from(document.querySelectorAll("#idStrategyTable .clSwapSelect"), frame => frame.cellIndex),
        agenda: phase === PHASE_AGENDA ? saveAgenda() : null
    };
}

function validPending(state, count)
{
    return state && (savedInteger(state.previousSpeaker, 0, count - 1) || state.previousSpeaker === 255) &&
        (savedInteger(state.naaluCard, 1, 8) || state.naaluCard === 255) &&
        savedInteger(state.lastActivity, 0) && savedInteger(state.decisionTimer, -Number.MAX_SAFE_INTEGER) &&
        Array.isArray(state.panels) && state.panels.every(id => PENDING_PANELS.includes(id)) &&
        Array.isArray(state.actions) && state.actions.every(id => ACTION_BUTTONS.includes(id)) &&
        Array.isArray(state.swapCards) && state.swapCards.every(index => savedInteger(index, 1, 8)) &&
        (state.agenda === null || validAgendaSave(state.agenda, count));
}

function renderPending(state)
{
    const hasPanel = id => state?.panels.includes(id);
    if (gSpeakerPlayerIdx !== 255) renderSpeaker();
    for (const id of PENDING_PANELS) {
        const speakerRequired = id === "idSetSpeaker" && gSpeakerPlayerIdx === 255;
        document.getElementById(id).style.display = hasPanel(id) || speakerRequired ? "block" : "none";
    }
    if (hasPanel("idStrategyDone")) {
        fctSwapInit();
        for (const card of state.swapCards)
            document.getElementById("idStrategyTable").rows[0].cells[card].classList.add("clSwapSelect");
    }
    for (const id of state?.actions ?? []) {
        const button = document.getElementById(id);
        if (button) button.classList.add("clActionActive");
    }
    if (gActivePhase % PHASE_END === PHASE_ACTION) renderActionSelection();
}

function agendaFrames()
{
    return Array.from(document.querySelectorAll(
        ".classVoteFrame, .classVoteFrameSelected, .classVoteFrameAbstain, .classVoteFrameSelectedAbstain"));
}

function saveAgenda()
{
    const frames = agendaFrames();
    return {
        detailed: document.getElementById("idAgendaPageCheck").checked,
        voting: gAgendaVoting,
        voter: gVotingPlayer,
        done: document.getElementById("idAgendaNext").style.display === "block",
        confirm: document.getElementById("idKeyConfirm").style.visibility === "visible",
        selected: frames.findIndex(frame => frame.className.includes("Selected")),
        picker: AGENDA_PICKERS.findIndex(id => document.getElementById(id).style.display === "block"),
        influence: Array.from(document.querySelectorAll(".clInfluCount")).slice(0, gSetupNbPlayer)
            .map(input => input.value),
        options: frames.map(frame => ({
            name: frame.querySelector(".classVoteName").textContent,
            add: frame.querySelector(".classVoteTotalInfluence")?.textContent === "+",
            visible: frame.style.display !== "none"
        })),
        ballots: gPlayerVotes.slice(0, gSetupNbPlayer).map(cell => {
            const option = frames.findIndex(frame => cell?.nodeType && frame.contains(cell));
            return option < 0 ? null : {option, points: cell.textContent};
        })
    };
}

function validAgendaSave(state, count)
{
    const size = agendaFrames().length;
    return state && typeof state.detailed === "boolean" && typeof state.voting === "boolean" &&
        typeof state.done === "boolean" && typeof state.confirm === "boolean" && (savedInteger(state.voter, 0, count - 1) || state.voter === 255) &&
        savedInteger(state.selected, -1, size - 1) && savedInteger(state.picker, -1, AGENDA_PICKERS.length - 1) &&
        Array.isArray(state.influence) && state.influence.length === count &&
        state.influence.every(value => typeof value === "string" && (value === "" || savedInteger(value, 0))) &&
        Array.isArray(state.options) && state.options.length === size &&
        state.options.every(option => typeof option?.name === "string" && typeof option.add === "boolean" &&
            typeof option.visible === "boolean") &&
        Array.isArray(state.ballots) && state.ballots.length === count &&
        state.ballots.every(ballot => ballot === null || (savedInteger(ballot?.option, 0, size - 1) &&
            (ballot.points === "??" || savedInteger(ballot.points, 0))));
}

function renderAgendaSave(state)
{
    const detailed = state?.detailed ?? document.getElementById("idAgendaPageCheck").checked;
    document.getElementById("idAgendaPageCheck").checked = detailed;
    document.getElementById("idAgendaStepPage").classList.toggle("clDisplayNone", !detailed);
    renderPoliticalAgenda();
    gAgendaVoting = state?.voting ?? false;
    openTab("noButton", gAgendaVoting ? "idVotesTab" : "idAgendaTab");

    const frames = agendaFrames();
    fctHighlightVote(null);
    gPlayerVotes.fill(VOTE_KO);
    gVotingPlayer = state?.done ? 255 : state?.voter ?? 255;
    document.getElementById("idAgendaNext").style.display = state?.done ? "block" : "none";
    document.getElementById("idPlayerToVote").textContent = state?.done || gVotingPlayer === 255 ?
        gWord[W_END_VOTE][gLang] : getPlayerFaction(gVotingPlayer, FACTION_NAME) + gWord[W_CAST_VOTE][gLang];

    frames.forEach((frame, index) => {
        for (const cell of frame.querySelectorAll(".clVotePlayerLineFaction, .clVotePlayerLineInfluence, .clVotePlayerLineNoInfluence"))
            cell.textContent = "";
        if (!state) return;
        const option = state.options[index];
        frame.style.display = option.visible ? "table-cell" : "none";
        frame.querySelector(".classVoteName").textContent = option.name;
        const total = frame.querySelector(".classVoteTotalInfluence");
        if (total) {
            total.textContent = option.add ? "+" : "0";
            total.style.color = "white";
        }
    });

    if (state) {
        const inputs = document.querySelectorAll(".clInfluCount");
        state.influence.forEach((value, seat) => { inputs[seat].value = value; });
        state.ballots.forEach((ballot, seat) => {
            if (!ballot) return;
            const frame = frames[ballot.option];
            const label = Array.from(frame.querySelectorAll(".clVotePlayerLineFaction")).find(cell => !cell.textContent);
            label.textContent = getPlayerFaction(seat, FACTION_SHORTNAME);
            const points = label.nextElementSibling;
            points.textContent = ballot.points;
            gPlayerVotes[seat] = points;
        });
    }

    const offerLegacyPicker = !agendaInProgress() && state?.voting;
    const selected = offerLegacyPicker ? frames[state?.selected] : undefined;
    fctHighlightVote(selected ?? null);
    const keypad = selected && !selected.className.includes("Abstain");
    fctSetInfluencePanel(selected ? "ON" : "", keypad ? "visible" : "hidden",
        selected && state.confirm ? "visible" : "hidden");
    AGENDA_PICKERS.forEach((id, index) => {
        document.getElementById(id).style.display = offerLegacyPicker && state.picker === index ? "block" : "none";
    });
    gNewVoteElement = offerLegacyPicker && state.picker >= 0 ? selected : undefined;
    UpdateTotalVotes();
    if (state?.done) renderVoteResult();
}
