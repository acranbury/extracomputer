const agendaModes = {
    ForAgainst: "For / Against", ElectPlayer: "Elect player", ElectPlanet: "Elect planet",
    ElectLaw: "Elect law", ElectObj: "Elect secret objective", ElectStrategy: "Elect strategy card",
    ElectOther: "Elect other proposal"
};

function politicalAgendas()
{
    return tableRecords.agendas ?? [];
}

function agendaFaction(seat)
{
    return getPlayerFaction(seat, FACTION_NAME);
}

function agendaInProgress()
{
    if (gActivePhase !== PHASE_AGENDA) return;
    return politicalAgendas().find(agenda => agenda.round === gTurnCounter && !agenda.ruling);
}

function agendaNextVoter(agenda)
{
    if (agenda?.outcomes.length) return agenda.order.find(seat => agenda.ballots[seat] === null);
}

function agendaTotals(agenda)
{
    const totals = new Map(agenda.outcomes.map(outcome => [outcome, 0]));
    for (const ballot of agenda.ballots) {
        if (ballot?.choice != null) totals.set(ballot.choice, totals.get(ballot.choice) + ballot.votes);
    }
    return totals;
}

function leadingAgendaOutcomes(agenda)
{
    const totals = agendaTotals(agenda);
    const highest = Math.max(...totals.values());
    return agenda.outcomes.filter(outcome => totals.get(outcome) === highest);
}

function tiedAgendaOutcomes(agenda)
{
    const tied = leadingAgendaOutcomes(agenda);
    return tied.length > 1 ? tied : [];
}

function activeAgendaLaws(agendas = politicalAgendas())
{
    const laws = new Map();
    for (const agenda of agendas) {
        if (agenda.ruling?.repeal) laws.delete(agenda.ruling.repeal);
        if (agenda.ruling?.enacted) laws.set(agenda.id, agenda);
    }
    return laws;
}

function validPoliticalAgendas(agendas, count)
{
    if (agendas === undefined) return true;
    if (!Array.isArray(agendas)) return false;
    const laws = new Set();
    const rounds = new Map();
    let pending = false;
    for (const [index, agenda] of agendas.entries()) {
        if (pending || !agenda || agenda.id !== index + 1 || typeof agenda.card !== "string" ||
            !agenda.card.trim() || !["Law", "Directive"].includes(agenda.type) ||
            !Object.hasOwn(agendaModes, agenda.mode) || !Number.isSafeInteger(agenda.round) || agenda.round < 0 ||
            agenda.reveal !== (rounds.get(agenda.round) ?? 0) + 1 ||
            !Number.isInteger(agenda.speaker) || agenda.speaker < 0 || agenda.speaker >= count ||
            !Array.isArray(agenda.outcomes) ||
            (agenda.mode === "ForAgainst" && (agenda.outcomes.length !== 2 ||
                agenda.outcomes[0] !== "For" || agenda.outcomes[1] !== "Against")) ||
            new Set(agenda.outcomes).size !== agenda.outcomes.length ||
            agenda.outcomes.some(outcome => typeof outcome !== "string" || !outcome.trim()) ||
            !Array.isArray(agenda.order) || agenda.order.length !== count ||
            agenda.order.some((seat, offset) => seat !== (agenda.speaker + offset + 1) % count) ||
            !Array.isArray(agenda.ballots) || agenda.ballots.length !== count ||
            agenda.ballots.some(ballot => ballot !== null && (!ballot ||
                !Number.isSafeInteger(ballot.votes) || ballot.votes < 0 || ballot.votes > 999999 ||
                (ballot.choice === null ? ballot.votes !== 0 : !agenda.outcomes.includes(ballot.choice)))))
            return false;
        rounds.set(agenda.round, agenda.reveal);
        const ruling = agenda.ruling;
        if (ruling === null) {
            pending = true;
            continue;
        }
        if (!ruling || typeof ruling.enacted !== "boolean" || typeof ruling.tieBreak !== "boolean" ||
            typeof ruling.note !== "string" ||
            (ruling.outcome === null ? ruling.enacted || ruling.tieBreak || ruling.repeal !== null :
                !agenda.outcomes.includes(ruling.outcome) || agenda.ballots.includes(null)) ||
            (ruling.enacted && agenda.type !== "Law") ||
            (ruling.tieBreak && !tiedAgendaOutcomes(agenda).includes(ruling.outcome)) ||
            (ruling.repeal !== null && !laws.delete(ruling.repeal))) return false;
        if (ruling.enacted) laws.add(agenda.id);
    }
    return true;
}

function agendaButton(label, action)
{
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.onclick = action;
    return button;
}

function agendaText(tag, content)
{
    const element = document.createElement(tag);
    element.textContent = content;
    return element;
}

function agendaLabel(agenda)
{
    return `#${agenda.reveal} · ${agenda.card} · ${agenda.type} · ${agendaModes[agenda.mode]}`;
}

function agendaFactionLabel(name, factions)
{
    const label = agendaText("span", name);
    label.className = "clAgendaFactionLabel";
    const matchingSeat = factions.indexOf(name);
    const seat = matchingSeat >= 0 ? matchingSeat : factions.findIndex((_, index) =>
        factionList[gPlayerData[index][PLAYER_FACTION]].slice(FACTION_NAME_EN, FACTION_ICON).includes(name));
    if (seat >= 0) {
        label.style.setProperty("--faction-color", playerColorList[gPlayerData[seat][PLAYER_COLOR]]);
        label.prepend(tableFactionIcon(seat));
    }
    return label;
}

function agendaFactions()
{
    return Array.from({length: gSetupNbPlayer}, (_, seat) => agendaFaction(seat));
}

function agendaVoteCount(votes)
{
    return `${votes} ${votes === 1 ? "vote" : "votes"}`;
}

function renderAgendaBallots(agenda)
{
    const list = document.createElement("ol");
    list.className = "clAgendaVotingOrder";
    const factions = agendaFactions();
    const electPlayer = agenda.mode === "ElectPlayer";
    for (const seat of agenda.order) {
        const ballot = agenda.ballots[seat];
        const row = document.createElement("li");
        const voter = agendaFaction(seat);
        row.append(agendaFactionLabel(voter, factions));
        const result = document.createElement("span");
        if (ballot === null) result.textContent = agenda.ruling ? "No ballot" : "Pending";
        else if (ballot.choice === null) result.textContent = "Abstained";
        else {
            result.className = "clAgendaBallotResult";
            result.append(electPlayer ? agendaFactionLabel(ballot.choice, factions) : ballot.choice,
                agendaText("strong", agendaVoteCount(ballot.votes)));
        }
        row.append(result);
        if (ballot !== null || seat === agendaNextVoter(agenda) && !agenda.ruling) {
            const button = agendaButton(ballot === null ? "Enter ballot" : "Correct ballot",
                () => openAgendaBallot(agenda.id, seat));
            if (ballot === null) button.dataset.nextBallot = "";
            row.append(button);
        }
        list.append(row);
    }
    return list;
}

function renderAgendaTotals(agenda)
{
    const totals = [...agendaTotals(agenda)];
    const factions = agenda.mode === "ElectPlayer" ? agendaFactions() : [];
    const section = document.createElement("section");
    section.append(agendaText("h3", "Vote totals"));
    const list = document.createElement("ul");
    list.className = "clAgendaFactionGrid clAgendaFactionTotals";
    for (const [choice, total] of totals) {
        if (totals.length > 8 && !agenda.ballots.some(ballot => ballot?.choice === choice)) continue;
        const item = document.createElement("li");
        item.append(agendaFactionLabel(choice, factions), agendaText("strong", agendaVoteCount(total)));
        list.append(item);
    }
    const empty = agenda.ruling ? "No votes cast" : agenda.outcomes.length ? "Awaiting ballots" : "No eligible targets";
    section.append(list.children.length ? list : agendaText("p", empty));
    return section;
}

function renderAgendaToolbarAction()
{
    const button = document.getElementById("idAgendaToolbarAction");
    const current = agendaInProgress();
    button.hidden = gActivePhase !== PHASE_AGENDA;
    button.textContent = current ? "View current agenda" : "Record drawn agenda";
    button.disabled = !current && (gTablePaused || gSpeakerPlayerIdx >= gSetupNbPlayer);
    button.title = current ? "" : gTablePaused ? "Resume the table to record an agenda." :
        gSpeakerPlayerIdx >= gSetupNbPlayer ? "Choose a speaker to record an agenda." : "";
}

function openAgendaFromToolbar()
{
    if (gActivePhase !== PHASE_AGENDA) return;
    if (agendaInProgress()) {
        openTab("noButton", "idAgendaTab");
        document.getElementById("idPoliticalAgenda").scrollIntoView({block: "nearest"});
        return;
    }
    openAgendaReveal(gAgendaVoting);
}

function renderPoliticalAgenda()
{
    const panel = document.getElementById("idPoliticalAgenda");
    const agenda = agendaInProgress();
    const latest = politicalAgendas().filter(item => item.round === gTurnCounter).at(-1);
    document.getElementById("idEndAgendaPhase").hidden = Boolean(agenda);
    panel.replaceChildren(agendaText("h2", agenda?.card ?? "Reveal agenda"));
    if (!agenda) {
        if (latest) panel.append(agendaText("p", `${latest.card} · ${latest.ruling.outcome ?? "Discarded"}`));
        const reveal = agendaButton("Record drawn agenda", openAgendaReveal);
        reveal.className = "clVoteType";
        panel.append(reveal);
        return;
    }
    panel.append(agendaText("p", `Agenda ${agenda.reveal} · ${agenda.type} · ${agendaModes[agenda.mode]}`));
    if (!agenda.outcomes.length) {
        panel.append(agendaText("p", "No eligible targets recorded."),
            agendaButton("Record discard", () => openAgendaRuling(agenda.id)));
        return;
    }
    const board = document.createElement("div");
    board.className = "clAgendaBoard";
    const voting = document.createElement("section");
    board.append(voting, renderAgendaTotals(agenda));
    panel.append(board);
    if (agendaNextVoter(agenda) === undefined) {
        const leaders = leadingAgendaOutcomes(agenda);
        const tie = leaders.length > 1;
        voting.append(agendaText("h3", tie ? "Speaker tie-break needed" : `Winning outcome · ${leaders[0]}`),
            agendaButton(tie ? "Choose tied outcome" : "Review ruling", () => openAgendaRuling(agenda.id)));
        const details = document.createElement("details");
        details.append(agendaText("summary", "Review or correct ballots"), renderAgendaBallots(agenda));
        voting.append(details);
        return;
    }
    voting.append(agendaText("h3", "Voting order"), renderAgendaBallots(agenda));
    panel.append(agendaButton("Record discard", () => openAgendaRuling(agenda.id)));
}

function agendaCardLabel(card)
{
    const referenceName = card.name.replace(" (Base Game)", "");
    const translation = gLaw.find(law => law[L_EN].trim() === referenceName)?.[gLang];
    return translation && translation !== referenceName ? card.name + " · " + translation : card.name;
}

function agendaMethodLabel(card, mode = card.mode)
{
    if (card.restriction === "non-home") return "Elect non-home planet other than Mecatol Rex";
    if (card.restriction) return "Elect " + card.restriction + " planet";
    if (mode === "Covert") return "Vote on the hidden agenda";
    if (mode === "ElectObj") return "Elect scored secret objective";
    return agendaModes[mode];
}

function legacyAgendaOutcomes(previous)
{
    return previous.options.filter((option, index) => option.visible && !option.add &&
        option.name && !agendaFrames()[index].className.includes("Abstain")).map(option => option.name);
}

function legacyAgendaUsesForAgainst(previous)
{
    const [first, second] = legacyAgendaOutcomes(previous);
    return gWord[W_FOR].includes(first) && gWord[W_AGAINST].includes(second);
}

function catalogAgendaOutcomes(mode, restriction)
{
    switch (mode) {
        case "ForAgainst": return ["For", "Against"];
        case "ElectPlayer": return agendaFactions();
        case "ElectLaw": return [...activeAgendaLaws().values()].map(agenda => agenda.card);
        case "ElectObj": return tableRecords.scores.filter(score => score.secret &&
            !tableRecords.objectives.some(objective => objective.secret === score.secret))
            .map(score => score.name);
        case "ElectStrategy": return gStrategy.map(card => card[gLang]);
        case "ElectPlanet": {
            const onMap = gameMapPlanets();
            return gPlanet.filter(([name, trait]) => {
                if (onMap && !onMap.has(name)) return false;
                if (restriction === "non-home") return trait !== "homeworld" && name !== "Mecatol Rex";
                return !restriction || trait.split(" ").includes(restriction);
            }).map(planet => planet[PLANET_NAME]);
        }
        default: return [];
    }
}

function selectedAgendaCard(form)
{
    const key = form.dataset.card;
    if (key === "custom" || key === "") return;
    return agendaCatalog[Number(key)];
}

function renderAgendaCardPicker()
{
    const form = document.getElementById("idAgendaRevealForm");
    const list = document.getElementById("idAgendaCardList");
    const query = objectiveKey(form.elements.search.value);
    const matches = agendaCatalog.flatMap((card, index) =>
        objectiveKey(agendaCardLabel(card)).includes(query) ? [[String(index), card]] : []);
    if (form.dataset.card !== "custom" && !matches.some(([id]) => id === form.dataset.card))
        form.dataset.card = "";
    const options = matches.map(([id, card]) => {
        const row = agendaCardOption(id, agendaCardLabel(card), form.dataset.card);
        row.append(agendaText("small", [card.type, agendaMethodLabel(card), card.set].join(" · ")));
        return row;
    });
    if (!matches.length) options.push(agendaText("p", "No matching agenda cards."));
    options.push(agendaCardOption("custom", "Custom agenda", form.dataset.card));
    list.replaceChildren(...options);
    list.scrollTop = 0;
    renderAgendaCardSelection();
}

function agendaCardOption(id, name, selected)
{
    const row = document.createElement("label");
    const input = document.createElement("input");
    input.type = "radio";
    input.name = "catalogCard";
    input.value = id;
    input.checked = id === selected;
    input.onchange = () => {
        input.form.dataset.card = id;
        renderAgendaCardSelection(true);
    };
    row.append(input, agendaText("span", name));
    return row;
}

function openAgendaReveal(importBallots = false)
{
    if (gTablePaused || gActivePhase !== PHASE_AGENDA || gSpeakerPlayerIdx >= gSetupNbPlayer || agendaInProgress()) return;
    const dialog = document.getElementById("idAgendaRevealDialog");
    const form = dialog.querySelector("form");
    form.reset();
    form.dataset.card = "";
    form.dataset.importBallots = String(importBallots === true);
    document.getElementById("idAgendaImportNote").hidden = importBallots !== true;
    if (importBallots === true && !legacyAgendaUsesForAgainst(saveAgenda())) form.elements.mode.value = "ElectOther";
    renderAgendaCardPicker();
    dialog.showModal();
}

function renderAgendaCardSelection(resetOutcomes = false)
{
    const form = document.getElementById("idAgendaRevealForm");
    const fields = form.elements;
    const card = selectedAgendaCard(form);
    const custom = form.dataset.card === "custom";
    const covert = card?.mode === "Covert";
    const mode = custom || covert ? fields.mode.value : card?.mode;
    const manual = custom || covert;
    const editOutcomes = custom && mode !== "ForAgainst" || covert && mode === "ElectOther";
    document.getElementById("idConfirmAgendaReveal").disabled = !form.dataset.card;
    document.getElementById("idCustomAgendaFields").hidden = !manual;
    document.getElementById("idCustomAgendaName").hidden = !custom;
    document.getElementById("idCustomAgendaType").hidden = !custom;
    document.getElementById("idCustomAgendaOutcomes").hidden = !editOutcomes;
    fields.card.required = custom;
    if (editOutcomes && resetOutcomes) {
        const importing = form.dataset.importBallots === "true";
        fields.outcomes.value = (importing ? legacyAgendaOutcomes(saveAgenda()) :
            catalogAgendaOutcomes(mode)).join("\n");
    }

    const summary = document.getElementById("idAgendaCardSummary");
    summary.hidden = !card;
    if (!card) return;
    const outcomes = [...new Set(catalogAgendaOutcomes(mode, card.restriction))];
    const description = [card.type, agendaMethodLabel(card, mode)];
    if (covert) description.push("Use the voting method announced by the speaker.");
    else if (mode === "ElectPlanet") description.push("Choose a planet currently controlled by a player when recording a ballot.");
    else if (!["ForAgainst", "ElectPlayer"].includes(mode)) description.push(outcomes.length ? outcomes.join(" / ") : "No eligible targets recorded.");
    summary.textContent = description.join(" · ");
}

function commitAgendaChange(agendas, scores = tableRecords.scores)
{
    const original = tableRecords;
    tableRecords = {...tableRecords, agendas, scores};
    refreshTrackedScore();
    if (fctSaveGame()) return true;
    tableRecords = original;
    refreshTrackedScore();
    return false;
}

function submitAgendaReveal(event)
{
    event.preventDefault();
    if (gTablePaused || gActivePhase !== PHASE_AGENDA || agendaInProgress() ||
        gSpeakerPlayerIdx >= gSetupNbPlayer) return;
    const form = event.currentTarget;
    const fields = form.elements;
    if (!form.dataset.card) return;
    const card = selectedAgendaCard(form);
    const mode = card && card.mode !== "Covert" ? card.mode : fields.mode.value;
    const manualOutcomes = (!card && mode !== "ForAgainst") || (card?.mode === "Covert" && mode === "ElectOther");
    const eligible = manualOutcomes ? fields.outcomes.value.split("\n").map(value => value.trim()).filter(Boolean) :
        catalogAgendaOutcomes(mode, card?.restriction);
    const outcomes = [...new Set(eligible)];
    const importing = form.dataset.importBallots === "true";
    const previous = importing ? saveAgenda() : undefined;
    const name = card?.name ?? fields.card.value.trim();
    if (!name) {
        fields.message.value = "Enter the revealed card name.";
        return;
    }
    const agendas = politicalAgendas();
    const agenda = {
        id: agendas.length + 1, round: gTurnCounter,
        reveal: agendas.filter(item => item.round === gTurnCounter).length + 1,
        card: name, type: card?.type ?? fields.cardType.value, mode,
        outcomes, speaker: gSpeakerPlayerIdx,
        order: Array.from({length: gSetupNbPlayer}, (_, offset) => (gSpeakerPlayerIdx + 1 + offset) % gSetupNbPlayer),
        ballots: Array(gSetupNbPlayer).fill(null), ruling: null
    };
    if (previous) {
        const confirmed = previous.ballots.some((ballot, seat) =>
            ballot && (previous.done || seat !== previous.voter) &&
            !agendaFrames()[ballot.option].className.includes("Abstain"));
        if (confirmed && legacyAgendaUsesForAgainst(previous) !== (mode === "ForAgainst")) {
            fields.message.value = "This card’s voting method does not match the confirmed ballots.";
            return;
        }
        agenda.ballots = previous.ballots.map((ballot, seat) => {
            if (!ballot || (!previous.done && seat === previous.voter)) return null;
            const frame = agendaFrames()[ballot.option];
            if (frame.className.includes("Abstain")) return {choice: null, votes: 0};
            const choice = agenda.mode === "ForAgainst" ? outcomes[ballot.option] : previous.options[ballot.option].name;
            return {choice, votes: Number(ballot.points)};
        });
    }
    if (agenda.ballots.some(ballot => ballot?.choice != null && !outcomes.includes(ballot.choice))) {
        fields.message.value = "Include every outcome with a recorded ballot.";
        return;
    }
    const token = document.getElementById("idSpeakerToken");
    const tokenDisplay = token.style.display;
    const speakerCount = gPlayerData[agenda.speaker][PLAYER_NBSPEAKER];
    const previousSpeaker = gPreviousSpeaker;
    fctLockSpeaker();
    const wasVoting = gAgendaVoting;
    if (importing) gAgendaVoting = false;
    if (!commitAgendaChange([...agendas, agenda])) {
        gAgendaVoting = wasVoting;
        token.style.display = tokenDisplay;
        gPlayerData[agenda.speaker][PLAYER_NBSPEAKER] = speakerCount;
        gPreviousSpeaker = previousSpeaker;
        fields.message.value = "The checkpoint could not be saved.";
        return;
    }
    form.closest("dialog").close();
    if (importing) {
        for (const id of AGENDA_PICKERS) document.getElementById(id).style.display = "none";
    }
    openTab("noButton", "idAgendaTab");
    renderPoliticalAgenda();
    document.querySelector("#idPoliticalAgenda button")?.focus();
}

function openAgendaBallot(id, seat)
{
    const agenda = politicalAgendas()[id - 1];
    if (gTablePaused || !agenda || !agenda.order.includes(seat)) return;
    const ballot = agenda.ballots[seat];
    if (!ballot && (agenda.ruling || seat !== agendaNextVoter(agenda))) return;
    const dialog = document.getElementById("idAgendaBallotDialog");
    const form = dialog.querySelector("form");
    const fields = form.elements;
    form.reset();
    form.dataset.id = id;
    form.dataset.seat = seat;
    dialog.querySelector("h2").textContent = agendaFaction(seat) + " · " + agenda.card;
    const factionPicker = document.getElementById("idAgendaBallotFactions");
    const electPlayer = agenda.mode === "ElectPlayer";
    const selected = ballot ? String(agenda.outcomes.indexOf(ballot.choice)) : "";
    factionPicker.querySelector("legend").textContent = electPlayer ? "Choose a faction" : "Choose an outcome";
    const outcomes = agenda.outcomes.map((outcome, index) => [outcome, String(index)]);
    const abstain = ["Abstain", "-1"];
    const options = outcomes.length > 8 ? [abstain, ...outcomes] : [...outcomes, abstain];
    const grid = factionPicker.querySelector(".clAgendaFactionGrid");
    grid.replaceChildren();
    const factions = electPlayer ? agendaFactions() : [];
    for (const [name, value] of options) {
        const label = document.createElement("label");
        const input = document.createElement("input");
        input.type = "radio";
        input.name = "choice";
        input.value = value;
        input.required = true;
        input.checked = value === selected;
        input.onchange = selectAgendaBallotChoice;
        label.append(input, electPlayer ? agendaFactionLabel(name, factions) : name);
        grid.append(label);
    }
    fields.votes.value = ballot?.votes ?? "";
    selectAgendaBallotChoice();
    dialog.showModal();
    (grid.querySelector("input:checked") ?? grid.querySelector("input"))?.focus();
}

function selectAgendaBallotChoice()
{
    const form = document.getElementById("idAgendaBallotForm");
    document.getElementById("idAgendaVoteCount").disabled = form.elements.choice.value === "-1";
}

function submitAgendaBallot(event)
{
    event.preventDefault();
    const form = event.currentTarget;
    const fields = form.elements;
    const id = Number(form.dataset.id);
    const seat = Number(form.dataset.seat);
    const agendas = politicalAgendas().slice();
    const original = agendas[id - 1];
    if (gTablePaused || !original || (!original.ballots[seat] &&
        (original.ruling || seat !== agendaNextVoter(original)))) return;
    const selection = fields.choice.value;
    const choice = selection === "-1" ? null : original.outcomes[Number(selection)];
    if (selection === "" || choice === undefined) return;
    const votes = choice === null ? 0 : Number(fields.votes.value);
    const previousVotes = original.ballots[seat]?.votes ?? 0;
    const agenda = {...original, ballots: original.ballots.slice()};
    agenda.ballots[seat] = {choice, votes};
    agendas[id - 1] = agenda;
    if (agenda.ruling?.tieBreak && !tiedAgendaOutcomes(agenda).includes(agenda.ruling.outcome)) {
        fields.message.value = "Correct the recorded speaker tie-break before changing this tally.";
        return;
    }
    const player = gPlayerData[seat];
    sampleTableClock();
    const timer = gCurrentPlayerTimer;
    const turnSample = gTurnSample;
    const clock = player[PLAYER_CLOCK];
    if (!original.ballots[seat]) creditTableTurn(seat);
    player[PLAYER_INFLUENCE] = Number(player[PLAYER_INFLUENCE]) + votes - previousVotes;
    if (!commitAgendaChange(agendas)) {
        player[PLAYER_INFLUENCE] -= votes - previousVotes;
        player[PLAYER_CLOCK] = clock;
        gCurrentPlayerTimer = timer;
        gTurnSample = turnSample;
        fields.message.value = "The checkpoint could not be saved.";
        return;
    }
    form.closest("dialog").close();
    refreshPoliticsViews(id);
}

function openAgendaRuling(id)
{
    const agenda = politicalAgendas()[id - 1];
    if (gTablePaused || !agenda) return;
    const dialog = document.getElementById("idAgendaRulingDialog");
    const form = dialog.querySelector("form");
    const fields = form.elements;
    const ruling = agenda.ruling;
    form.reset();
    form.dataset.id = id;
    dialog.querySelector("h2").textContent = agenda.card + " · Ruling";
    const outcomes = agenda.ballots.includes(null) ? [] : [...agendaTotals(agenda)].map(([choice, total], index) =>
        new Option(`${choice} · ${agendaVoteCount(total)}`, index));
    fields.outcome.replaceChildren(new Option("Choose the actual outcome", ""), new Option("Discarded", "-1"), ...outcomes);
    const leaders = leadingAgendaOutcomes(agenda);
    const tied = leaders.length > 1 ? leaders : [];
    const leader = agenda.outcomes.indexOf(leaders[0]);
    fields.outcome.value = ruling ? agenda.outcomes.indexOf(ruling.outcome) :
        !outcomes.length ? "-1" : tied.length ? "" : leader;
    document.getElementById("idRulingAdmin").open = false;
    document.getElementById("idRulingPoints").open = false;
    const choices = document.getElementById("idSpeakerChoices");
    choices.replaceChildren();
    if (outcomes.length && tied.length && !ruling) {
        for (const choice of tied) {
            const button = agendaButton(choice, () => {
                fields.outcome.value = agenda.outcomes.indexOf(choice);
                selectAgendaRulingOutcome();
            });
            button.dataset.outcome = choice;
            choices.append(button);
        }
    }
    const earlier = politicalAgendas().slice(0, id - 1);
    fields.repeal.replaceChildren(new Option("None", ""), ...[...activeAgendaLaws(earlier).values()].map(law =>
        new Option(`${law.card} · Round ${law.round} #${law.reveal}`, law.id)));
    fields.repeal.value = ruling?.repeal ?? "";
    fields.enacted.checked = ruling?.enacted ?? false;
    fields.tieBreak.checked = ruling?.tieBreak ?? false;
    fields.note.value = ruling?.note ?? "";
    fields.message.value = "";
    const points = form.querySelector(".clAgendaVP");
    const factions = agendaFactions();
    points.replaceChildren(agendaText("legend", "Points by faction"));
    for (const seat of agenda.order) {
        const label = document.createElement("label");
        label.append(agendaFactionLabel(agendaFaction(seat), factions));
        const input = document.createElement("input");
        input.type = "number";
        input.name = "vp" + seat;
        input.min = -99;
        input.max = 99;
        input.value = tableRecords.scores.find(score => score.agenda === id && score.seat === seat)?.points ?? "";
        label.append(input);
        points.append(label);
    }
    selectAgendaRulingOutcome();
    dialog.showModal();
    (choices.firstElementChild ?? document.getElementById("idConfirmRuling")).focus();
}

function selectAgendaRulingOutcome()
{
    const form = document.getElementById("idAgendaRulingForm");
    const fields = form.elements;
    const agenda = politicalAgendas()[Number(form.dataset.id) - 1];
    const outcome = fields.outcome.value && agenda.outcomes[Number(fields.outcome.value)];
    fields.enacted.disabled = !outcome || agenda.type !== "Law";
    fields.repeal.disabled = !outcome || fields.repeal.options.length === 1;
    fields.tieBreak.disabled = !tiedAgendaOutcomes(agenda).includes(outcome);
    fields.tieBreak.parentElement.firstChild.textContent =
        "Speaker tie-break · " + agendaFaction(agenda.speaker) + " ";
    const saved = agenda.ruling;
    const points = document.getElementById("idRulingPoints");
    points.hidden = fields.outcome.value === "-1";
    points.querySelector("fieldset").disabled = points.hidden;
    if (saved && saved.outcome !== outcome && !points.hidden &&
        tableRecords.scores.some(score => score.agenda === agenda.id)) points.open = true;
    if (saved && saved.outcome === (outcome ?? null)) {
        fields.enacted.checked = saved.enacted;
        fields.tieBreak.checked = saved.tieBreak;
        fields.repeal.value = saved.repeal ?? "";
    } else {
        fields.enacted.checked = !fields.enacted.disabled && (agenda.mode !== "ForAgainst" || outcome === "For");
        fields.tieBreak.checked = !fields.tieBreak.disabled;
        const law = agenda.card === "Judicial Abolishment" && [...activeAgendaLaws(
            politicalAgendas().slice(0, agenda.id - 1)).values()].find(item => item.card === outcome);
        fields.repeal.value = law?.id ?? "";
    }
    renderRulingResult();
}

function renderRulingResult()
{
    const form = document.getElementById("idAgendaRulingForm");
    const fields = form.elements;
    const agenda = politicalAgendas()[Number(form.dataset.id) - 1];
    const value = fields.outcome.value;
    const outcome = agenda.outcomes[Number(value)];
    const result = document.getElementById("idRulingResult");
    result.textContent = value === "" ? `Tied vote. ${agendaFaction(agenda.speaker)} chooses the outcome.` :
        value === "-1" ? "Discard this agenda?" : `${outcome} · ${agendaVoteCount(agendaTotals(agenda).get(outcome))}`;
    const effects = [];
    if (value === "-1" && tableRecords.scores.some(score => score.agenda === agenda.id))
        effects.push("Discarding this agenda will reverse its VP changes.");
    if (value !== "" && value !== "-1") effects.push("Resolve the card’s effect and record any VP changes before confirming.");
    if (fields.enacted.checked) effects.push("This law will enter play.");
    if (!fields.repeal.disabled && fields.repeal.value)
        effects.push(`${politicalAgendas()[Number(fields.repeal.value) - 1].card} will be repealed.`);
    const effect = document.getElementById("idRulingEffect");
    effect.textContent = effects.join(" ");
    effect.hidden = !effects.length;
    const confirm = document.getElementById("idConfirmRuling");
    confirm.disabled = value === "";
    confirm.textContent = value === "-1" ? "Confirm discard" : "Confirm ruling";
    for (const button of document.querySelectorAll("#idSpeakerChoices button"))
        button.setAttribute("aria-pressed", String(value !== "" && button.dataset.outcome === outcome));
}

function submitAgendaRuling(event)
{
    event.preventDefault();
    if (gTablePaused) return;
    const form = event.currentTarget;
    const fields = form.elements;
    const id = Number(form.dataset.id);
    const agendas = politicalAgendas().slice();
    const original = agendas[id - 1];
    if (!original || fields.outcome.value === "") return;
    const ruling = {
        outcome: fields.outcome.value === "-1" ? null : original.outcomes[Number(fields.outcome.value)],
        enacted: fields.enacted.checked, tieBreak: fields.tieBreak.checked,
        repeal: fields.repeal.disabled || !fields.repeal.value ? null : Number(fields.repeal.value),
        note: fields.note.value.trim()
    };
    agendas[id - 1] = {...original, ruling};
    if (!validPoliticalAgendas(agendas, gSetupNbPlayer)) {
        fields.message.value = "A later repeal refers to this law. Correct that repeal first.";
        return;
    }
    const scores = tableRecords.scores.filter(score => score.agenda !== id);
    for (const seat of original.order) {
        const points = ruling.outcome === null ? 0 : Number(fields["vp" + seat].value);
        if (points) scores.push({agenda: id, seat, points, name: original.card, round: original.round, phase: PHASE_AGENDA});
        const total = scores.reduce((sum, score) => sum + (score.seat === seat ? score.points : 0), 0);
        if (total < 0) {
            fields.message.value = agendaFaction(seat) + "’s score would fall below zero.";
            return;
        }
    }
    sampleTableClock();
    const timer = gCurrentPlayerTimer;
    if (!original.ruling) gCurrentPlayerTimer = 0;
    if (!commitAgendaChange(agendas, scores)) {
        gCurrentPlayerTimer = timer;
        fields.message.value = "The checkpoint could not be saved.";
        return;
    }
    form.closest("dialog").close();
    refreshPoliticsViews(id);
}

function renderActiveLawReminder(phase = gActivePhase)
{
    const reminder = document.getElementById("idActiveLawReminder");
    const laws = [PHASE_AGENDA, PHASE_ACTION].includes(phase) ? [...activeAgendaLaws().values()] : [];
    reminder.hidden = !laws.length;
    reminder.querySelector("ul").replaceChildren(...laws.map(law => {
        const label = law.mode === "ForAgainst" ? law.card : `${law.card} · ${law.ruling.outcome}`;
        return agendaText("li", label);
    }));
}

function refreshPoliticsViews(id)
{
    renderActiveLawReminder();
    if (gActivePhase === PHASE_AGENDA) renderPoliticalAgenda();
    if (document.getElementById("idLawReference").open) {
        renderPoliticalHistory();
        document.querySelector(`#idPoliticalHistory details[data-agenda="${id}"] summary`)?.focus();
    } else if (!document.activeElement || document.activeElement === document.body) {
        const panel = document.getElementById("idPoliticalAgenda");
        (panel.querySelector("[data-next-ballot]") ?? panel.querySelector(".clAgendaBoard button, :scope > button"))?.focus();
    }
}

function renderPoliticalHistory()
{
    const laws = document.getElementById("idActiveLaws");
    const agendas = politicalAgendas();
    laws.replaceChildren(...[...activeAgendaLaws().values()].map(law =>
        agendaText("li", `${law.card} · ${law.ruling.outcome} · Round ${law.round}, reveal ${law.reveal}`)));
    if (!laws.children.length) laws.append(agendaText("li", "No active laws recorded."));

    const history = document.getElementById("idPoliticalHistory");
    const expanded = new Set([...history.querySelectorAll("details[open]")].map(entry => entry.dataset.agenda));
    history.replaceChildren();
    for (const round of [...new Set(agendas.map(agenda => agenda.round))].reverse()) {
        const section = document.createElement("section");
        section.append(agendaText("h4", tableLabel("round") + " " + round));
        for (const agenda of agendas.filter(item => item.round === round)) {
            const entry = document.createElement("details");
            entry.dataset.agenda = agenda.id;
            entry.open = expanded.has(String(agenda.id));
            const ruling = agenda.ruling;
            entry.append(agendaText("summary", agendaLabel(agenda) + " · " +
                (ruling ? ruling.outcome ?? "Discarded" : "Pending")));
            entry.append(renderAgendaBallots(agenda), renderAgendaTotals(agenda));
            if (ruling) {
                const repealedBy = agendas.find(item => item.ruling?.repeal === agenda.id);
                const effects = [
                    ruling.tieBreak && "Speaker tie-break · " + agendaFaction(agenda.speaker),
                    ruling.enacted && "Enacted · " + ruling.outcome,
                    ruling.repeal && "Repealed " + agendas[ruling.repeal - 1].card,
                    repealedBy && `Repealed by ${repealedBy.card} · Round ${repealedBy.round}, reveal ${repealedBy.reveal}`,
                    ...tableRecords.scores.filter(score => score.agenda === agenda.id).map(score =>
                        `${agendaFaction(score.seat)} · ${score.points > 0 ? "+" : ""}${score.points} VP`),
                    ruling.note
                ].filter(Boolean);
                for (const effect of effects) entry.append(agendaText("p", effect));
                entry.append(agendaButton("Correct ruling", () => openAgendaRuling(agenda.id)));
            }
            section.append(entry);
        }
        history.append(section);
    }
    if (!history.children.length) history.append(agendaText("p", "No agendas recorded."));
}
