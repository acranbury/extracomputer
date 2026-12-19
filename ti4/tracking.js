/* Records attached to the game snapshot. */
let tableRecords = {objectives: [], scores: [], reveals: []};
let scoreBeingEdited;
let pickedSecret;
let publicSecret;
let secretObjectiveCallback;
const secretPickerNext = idModalObj.nextElementSibling;

function objectiveKey(name)
{
    return name.trim().toLowerCase().replace(/\s+/g, " ");
}

function objectivePoints(card)
{
    return card.stage || 1;
}

function restoreTableRecords(raw, fields)
{
    tableRecords = raw ? JSON.parse(raw) : {objectives: [], scores: [], reveals: []};
    tableRecords.objectives.forEach((card, index) => {
        const catalogCard = publicObjectiveCatalog.find(entry =>
            entry.stage === card.stage && objectiveKey(entry.name) === objectiveKey(card.name));
        card.id ??= catalogCard?.id ?? "custom-" + index;
    });
    for (const score of tableRecords.scores) {
        if (savedInteger(score.objective, 0, tableRecords.objectives.length - 1))
            score.objective = tableRecords.objectives[score.objective].id;
    }
    if (!raw) {
        for (let seat = 0; seat < gSetupNbPlayer; seat++) {
            const points = Number(fields("VP" + seat));
            if (points) tableRecords.scores.push({seat, points, name: "Opening balance", round: 0});
        }
    }
    resetScoreEntry();
    renderObjectiveCatalog();
    renderTableRecords();
}

function scoreContext()
{
    return {round: gTurnCounter, phase: fctGetPhase()};
}

function renderObjectiveCatalog()
{
    const fields = document.getElementById("idRecordObjective").elements;
    const selected = fields.catalog.value;
    const available = publicObjectiveCatalog.filter(card =>
        (!fields.filter.value || card.stage === Number(fields.filter.value)) &&
        objectiveKey(card.name + " " + card.set).includes(objectiveKey(fields.search.value)) &&
        !tableRecords.objectives.some(record => record.id === card.id));
    fields.catalog.replaceChildren(new Option("Custom objective", ""));
    for (const card of available) {
        fields.catalog.add(new Option(`${card.name} · Stage ${card.stage === 1 ? "I" : "II"} · ${card.set}`, card.id));
    }
    if (available.some(card => card.id === selected)) fields.catalog.value = selected;
    if (selected && !fields.catalog.value) selectObjective();
}

function selectObjective()
{
    publicSecret = undefined;
    document.getElementById("idClearPublicSecret").hidden = true;
    const fields = document.getElementById("idRecordObjective").elements;
    const card = publicObjectiveCatalog.find(entry => entry.id === fields.catalog.value);
    fields.card.value = card?.name ?? "";
    fields.card.readOnly = Boolean(card);
    fields.stage.disabled = Boolean(card);
    if (card) fields.stage.value = card.stage;
}

function openSecretObjectivePicker(callback)
{
    secretObjectiveCallback = callback;
    const revealDialog = document.getElementById("idObjectiveRevealDialog");
    if (revealDialog.open) revealDialog.append(idModalObj);
    idModalObj.inert = gTablePaused && !callback;
    idModalObj.style.display = "block";
    idModalObj.querySelector("button").focus();
}

function closeSecretObjectivePicker()
{
    secretObjectiveCallback = undefined;
    idModalObj.style.display = "none";
    if (idModalObj.parentElement === document.getElementById("idObjectiveRevealDialog"))
        secretPickerNext.before(idModalObj);
}

function selectRevealedSecret(element)
{
    if (!secretObjectiveCallback) {
        if (!gTablePaused) fctProposal(element, gWord[W_ADD_OBJECTIVE][gLang]);
        return;
    }
    const callback = secretObjectiveCallback;
    closeSecretObjectivePicker();
    callback(element.dataset.secret, element.textContent);
}

function pickPublicSecret()
{
    openSecretObjectivePicker((id, name) => {
        const fields = document.getElementById("idRecordObjective").elements;
        fields.catalog.value = "";
        selectObjective();
        publicSecret = {id: "public-" + id, secret: id, name, stage: 0};
        document.getElementById("idClearPublicSecret").hidden = false;
        fields.card.value = name;
        fields.card.readOnly = true;
        fields.stage.disabled = true;
        fields.card.focus();
    });
}

function pickScoredSecret()
{
    openSecretObjectivePicker((id, name) => {
        pickedSecret = {id, name};
        selectScoreSource();
        document.getElementById("idSubmitScore").focus();
    });
}

function clearSecretDrafts()
{
    if (secretObjectiveCallback) closeSecretObjectivePicker();
    if (publicSecret) selectObjective();
    if (pickedSecret) resetScoreEntry();
}

function appendOptions(select, label, options)
{
    const group = document.createElement("optgroup");
    group.label = label;
    for (const option of options) group.append(option);
    if (group.children.length) select.append(group);
}

function scoreClaimsObjective(score, card)
{
    return score.objective === card.id || Boolean(card.secret && score.secret === card.secret);
}

function objectiveClaims(card, scores)
{
    const claims = document.createElement("div");
    claims.className = "clObjectiveCardClaims";
    for (const score of scores) {
        const faction = getPlayerFaction(score.seat, FACTION_NAME);
        const token = document.createElement("button");
        token.type = "button";
        token.dataset.seat = score.seat;
        token.title = "Remove " + faction + "’s claim";
        token.setAttribute("aria-label", token.title + " on " + card.name);
        token.append(tableFactionIcon(score.seat));
        token.onclick = () => {
            if (gTablePaused) return;
            const message = document.getElementById("idStatusObjectiveMessage");
            message.hidden = true;
            if (removeTrackedScore(score, message)) {
                document.getElementById("status-objective-" + card.id).focus({preventScroll: true});
            } else {
                message.hidden = false;
            }
        };
        claims.append(token);
    }
    return claims;
}

function openObjectiveClaim(card)
{
    const dialog = document.getElementById("idObjectiveClaimDialog");
    const factions = document.getElementById("idObjectiveClaimFactions");
    document.getElementById("idObjectiveClaimTitle").textContent = "Claim " + card.name;
    factions.replaceChildren();
    const alreadyClaimed = seat =>
        tableRecords.scores.some(score => score.seat === seat && scoreClaimsObjective(score, card));
    for (let seat = 0; seat < gSetupNbPlayer; seat++) {
        if (alreadyClaimed(seat)) continue;
        const option = document.createElement("button");
        option.type = "button";
        option.dataset.seat = seat;
        option.append(tableFactionIcon(seat), getPlayerFaction(seat, FACTION_NAME));
        option.onclick = () => {
            dialog.close();
            if (gTablePaused || fctGetPhase() !== PHASE_STATUS || card.retired || alreadyClaimed(seat)) return;
            tableRecords.scores.push({seat, points: objectivePoints(card), name: card.name,
                objective: card.id, ...scoreContext()});
            document.getElementById("idStatusObjectiveMessage").hidden = true;
            updateTrackedScore();
            document.getElementById("status-objective-" + card.id).focus({preventScroll: true});
        };
        factions.append(option);
    }
    if (factions.children.length && !gTablePaused && !dialog.open) dialog.showModal();
}

function renderTableRecords()
{
    const fields = document.getElementById("idRecordScore").elements;
    const previousSeat = fields.seat.value;
    const previousSource = fields.sourceType.value;
    fields.seat.replaceChildren();
    for (let seat = 0; seat < gSetupNbPlayer; seat++)
        fields.seat.add(new Option(`Seat ${seat + 1} · ${getPlayerFaction(seat, FACTION_NAME)}`, seat));
    if (previousSeat && Number(previousSeat) < gSetupNbPlayer) fields.seat.value = previousSeat;

    fields.sourceType.replaceChildren(new Option("Custom score source", "custom"), new Option("Scored secret objective", "secret"));
    const list = document.getElementById("idPublicObjectives");
    list.replaceChildren();
    const statusList = document.getElementById("idStatusObjectives");
    statusList.replaceChildren();
    const phaseList = document.getElementById("idPhaseObjectiveList");
    phaseList.replaceChildren();
    for (const [stage, label] of [[1, "Stage I"], [2, "Stage II"], [0, "Secrets made public"]]) {
        const cards = tableRecords.objectives.filter(card => card.stage === stage);
        if (!cards.length) continue;
        const title = document.createElement("h3");
        title.textContent = label;
        const stageList = document.createElement("ul");
        const phaseStageList = document.createElement("ul");
        const faceUpList = document.createElement("ul");
        faceUpList.className = "clObjectiveCards";
        faceUpList.dataset.stage = stage;
        const choices = [];
        for (const card of cards) {
            const claims = tableRecords.scores.filter(score => scoreClaimsObjective(score, card));
            const claimed = claims.map(score => getPlayerFaction(score.seat, FACTION_NAME));
            const item = document.createElement("li");
            item.textContent = `${card.name} · ${objectivePoints(card)} VP` +
                (claimed.length ? ` · ${claimed.join(", ")}` : "") +
                (card.retired ? " · No longer face up " : " ");
            if (!card.retired) {
                const faceUpCard = document.createElement("li");
                faceUpCard.id = "status-objective-" + card.id;
                faceUpCard.tabIndex = -1;
                const name = document.createElement("strong");
                name.textContent = card.name;
                const points = document.createElement("span");
                points.className = "clObjectiveCardPoints";
                points.textContent = `${objectivePoints(card)} VP`;
                const claim = document.createElement("button");
                claim.type = "button";
                claim.className = "clObjectiveClaimButton";
                claim.textContent = "Claim";
                claim.disabled = new Set(claims.map(score => score.seat)).size >= gSetupNbPlayer;
                claim.setAttribute("aria-label", "Claim " + card.name);
                claim.onclick = () => openObjectiveClaim(card);
                faceUpCard.append(name, objectiveClaims(card, claims), claim, points);
                faceUpList.append(faceUpCard);
                if (stage !== 0) {
                    const phaseCard = document.createElement("li");
                    phaseCard.append(name.cloneNode(true), ` · ${points.textContent}`);
                    for (const score of claims) {
                        const icon = tableFactionIcon(score.seat);
                        icon.alt = getPlayerFaction(score.seat, FACTION_NAME);
                        icon.title = icon.alt;
                        phaseCard.append(icon);
                    }
                    phaseStageList.append(phaseCard);
                }
            }
            const toggle = document.createElement("button");
            toggle.type = "button";
            toggle.textContent = card.retired ? "Restore" : "Retire";
            toggle.setAttribute("aria-label", toggle.textContent + " " + card.name);
            toggle.onclick = () => {
                card.retired = !card.retired;
                renderTableRecords();
                fctSaveGame();
            };
            item.append(toggle);
            stageList.append(item);
            if (!card.retired || scoreBeingEdited?.objective === card.id) {
                choices.push(new Option(card.name, "objective:" + card.id));
            }
        }
        list.append(title, stageList);
        if (faceUpList.children.length) {
            const heading = document.createElement("h3");
            heading.textContent = label;
            statusList.append(heading, faceUpList);
        }
        if (phaseStageList.children.length) {
            const group = document.createElement("div");
            group.append(title.cloneNode(true), phaseStageList);
            phaseList.append(group);
        }
        appendOptions(fields.sourceType, label, choices);
    }
    if (!statusList.children.length) {
        const empty = document.createElement("p");
        empty.textContent = "No face-up objectives recorded.";
        statusList.append(empty);
    }
    if (!phaseList.children.length) phaseList.textContent = "No face-up public objectives recorded.";
    for (const [category, names] of Object.entries(victoryPointSources)) {
        appendOptions(fields.sourceType, category, names.map(([name]) => new Option(name, "named:" + name)));
    }
    if ([...fields.sourceType.options].some(option => option.value === previousSource))
        fields.sourceType.value = previousSource;
    selectScoreSource();
    renderScoreHistory(fields.seat.options);
}

function renderScoreHistory(seats)
{
    const history = document.getElementById("idScoreHistory");
    const filter = document.getElementById("idScoreHistorySeat");
    const previous = filter.value;
    filter.replaceChildren(new Option(tableLabel("allSeats"), ""));
    for (const seat of seats) filter.add(new Option(seat.text, seat.value));
    filter.value = previous && Number(previous) < gSetupNbPlayer ? previous : "";

    history.replaceChildren();
    for (const score of tableRecords.scores) {
        if (filter.value !== "" && score.seat !== Number(filter.value)) continue;
        const item = document.createElement("li");
        const phase = score.phase === undefined ? "Phase unavailable" : tablePhaseName(score.phase);
        item.textContent = `${seats[score.seat].text} · ${score.name}${score.detail ? " (" + score.detail + ")" : ""} · ` +
            `${score.round ? tableLabel("round") + " " + score.round : tableLabel("setup")} · ${phase} · ${score.points} VP `;
        if (score.agenda !== undefined) {
            item.append(agendaButton("Correct ruling", () => openAgendaRuling(score.agenda)));
            history.append(item);
            continue;
        }
        for (const [label, action] of [["Edit", () => editTrackedScore(score)], ["Remove", () => removeTrackedScore(score)]]) {
            const button = document.createElement("button");
            button.type = "button";
            button.textContent = label;
            button.onclick = action;
            item.append(button);
        }
        history.append(item);
    }
}

function trackedScoreTotal(seat)
{
    return tableRecords.scores.filter(score => score.seat === seat).reduce((sum, score) => sum + score.points, 0);
}

function refreshTrackedScore()
{
    const totals = document.getElementsByClassName("clVPCount");
    const target = Number(document.getElementById("idOptionVPWin").value);
    let reachedTarget = false;
    for (let seat = 0; seat < gSetupNbPlayer; seat++) {
        const points = trackedScoreTotal(seat);
        totals[seat].textContent = points.pad(2);
        totals[seat].setAttribute("aria-label", getPlayerFaction(seat, FACTION_NAME) + " · " + points + " VP · " + tableLabel("history"));
        reachedTarget ||= points >= target;
    }
    document.getElementById("idEndButton").style.display = reachedTarget ? "block" : "";
    renderTableRecords();
}

function updateTrackedScore()
{
    refreshTrackedScore();
    fctSaveGame();
}

function submitObjective(event)
{
    event.preventDefault();
    const form = event.currentTarget;
    const fields = form.elements;
    const name = fields.card.value.trim();
    const message = document.getElementById("idObjectiveMessage");
    const catalogCard = publicObjectiveCatalog.find(card => card.id === fields.catalog.value);
    const stage = Number(fields.stage.value);
    const matchingCard = publicObjectiveCatalog.find(card =>
        card.stage === stage && objectiveKey(card.name) === objectiveKey(name));
    const card = publicSecret ?? catalogCard ?? matchingCard ??
        {id: "custom-" + tableRecords.objectives.length, name, stage};
    if (!name || tableRecords.objectives.some(record =>
        record.id === card.id || objectiveKey(record.name) === objectiveKey(card.name))) {
        message.textContent = "Enter a new objective name. Use Restore to show a retired objective again.";
        return;
    }
    const revealing = document.getElementById("idObjectiveRevealDialog").open;
    // Objectives granted outside setup and the status reveal are extra cards.
    const fromDeck = card.set !== "Codex IV" && (revealing || fctGetPhase() === PHASE_GALAXY);
    const deckStage = fromDeck ? card.stage || expectedObjectiveStage() : 0;
    const objective = {...card, deckStage};
    if (revealing) {
        if (!completeObjectiveReveal(objective)) return;
    } else {
        tableRecords.objectives.push(objective);
        if (!fctSaveGame()) {
            tableRecords.objectives.pop();
            message.textContent = "Objective could not be saved. Try again.";
            return;
        }
    }
    form.reset();
    selectObjective();
    renderObjectiveCatalog();
    renderTableRecords();
    message.textContent = card.name + " recorded.";
}

function expectedObjectiveStage()
{
    const stageOneReveals = tableRecords.objectives.filter(card =>
        (card.deckStage ?? (card.id === "liberate-ordinian" ? 0 : card.stage)) === 1);
    return stageOneReveals.length >= 5 ? 2 : 1;
}

function openObjectiveRevealDialog()
{
    const dialog = document.getElementById("idObjectiveRevealDialog");
    if (dialog.open) return;
    document.getElementById("idStatusObjectiveEntry").append(document.getElementById("idObjectiveEntry"));
    document.getElementById("idObjectiveMessage").textContent = "";
    document.getElementById("idRevealPrompt").hidden = false;
    const fields = document.getElementById("idRecordObjective").elements;
    fields.filter.value = expectedObjectiveStage();
    renderObjectiveCatalog();
    if (!fields.catalog.value && !publicSecret) fields.stage.value = fields.filter.value;
    fields.catalog.size = 8;
    dialog.showModal();
    fields.search.focus();
}

function restoreObjectiveEntry()
{
    const dialog = document.getElementById("idObjectiveRevealDialog");
    const entry = document.getElementById("idObjectiveEntry");
    if (dialog.open || !dialog.contains(entry)) return;
    if (idModalObj.parentElement === dialog) closeSecretObjectivePicker();
    if (publicSecret) selectObjective();
    document.getElementById("idObjectiveMessage").textContent = "";
    document.getElementById("idTrackingObjectiveEntry").append(entry);
    document.getElementById("idRecordObjective").elements.catalog.removeAttribute("size");
    document.getElementById("idRevealPrompt").hidden = true;
}

function renderObjectiveReveal()
{
    document.getElementById("idChooseStatusObjective").hidden = tableRecords.reveals.includes(gTurnCounter);
}

function completeObjectiveReveal(objective)
{
    if (fctGetPhase() !== PHASE_STATUS || tableRecords.revealRequested !== gTurnCounter) return;
    // Save the card and the completed step together before dismissing the prompt.
    const previous = tableRecords;
    tableRecords = {...previous, reveals: [...previous.reveals, gTurnCounter]};
    if (objective) tableRecords.objectives = [...previous.objectives, objective];
    delete tableRecords.revealRequested;
    if (!fctSaveGame()) {
        tableRecords = previous;
        document.getElementById("idObjectiveMessage").textContent = "Reveal could not be saved. Try again.";
        return false;
    }
    document.getElementById("idObjectiveRevealDialog").close();
    restoreObjectiveEntry();
    renderObjectiveReveal();
    document.getElementById("idStatusNext").focus();
    return true;
}

function secretObjectivePhase(name)
{
    if (actionSecretObjectiveNames.has(name)) return PHASE_ACTION;
    if (agendaSecretObjectiveNames.has(name)) return PHASE_AGENDA;
    return PHASE_STATUS;
}

function phaseScoreChoices(phase, seat)
{
    const choices = [];
    for (const [index, names] of gSecretObj.entries()) {
        if (secretObjectivePhase(names[0]) !== phase) continue;
        const id = "secret-" + index;
        if (tableRecords.objectives.some(card => !card.retired && card.secret === id)) continue;
        choices.push({value: id, name: names[gLang], secret: id, group: "Secret objectives", points: 1});
    }
    for (const card of tableRecords.objectives) {
        if (card.retired) continue;
        const timing = card.secret ? secretObjectivePhase(gSecretObj[Number(card.secret.slice(7))]?.[0]) :
            card.id === "liberate-ordinian" ? PHASE_ACTION : PHASE_STATUS;
        if (phase !== timing && phase !== PHASE_ACTION) continue;
        choices.push({value: "objective:" + card.id, name: card.name, objective: card.id,
            secret: card.secret, group: phase === timing ? "Public objectives" :
                "Public objectives via Imperial or an equivalent effect", points: objectivePoints(card)});
    }
    for (const [group, entries] of Object.entries(victoryPointSources)) {
        for (const [name, phases, adjustable] of entries) {
            if (phases.includes(phase)) choices.push({value: "named:" + name, name, group, points: 1, adjustable});
        }
    }
    return choices.filter(choice => !tableRecords.scores.some(score =>
        score.seat === seat && scoredObjectiveMatches(score, choice.objective, choice.secret)));
}

function scoredObjectiveMatches(score, objective, secret)
{
    return (objective && score.objective === objective) ||
        (secret && (score.secret === secret || tableRecords.objectives.some(card =>
            card.secret === secret && card.id === score.objective)));
}

function phaseScoreSeat()
{
    if (fctGetPhase() === PHASE_ACTION) return tableActiveSeat();
    const selected = document.querySelector("#idPhaseScoreFactions input:checked");
    return selected ? Number(selected.value) : undefined;
}

function selectedPhaseScoreSource(fields)
{
    return phaseScoreChoices(fctGetPhase(), phaseScoreSeat())
        .find(choice => choice.value === fields.objective.value);
}

function selectPhaseScoreSource()
{
    const fields = document.getElementById("idPhaseScoreForm").elements;
    const choice = selectedPhaseScoreSource(fields);
    document.getElementById("idPhaseScorePoints").hidden = !choice?.adjustable;
    fields.points.disabled = !choice?.adjustable;
    fields.points.value = choice?.points ?? 1;
}

function renderPhaseScoreOptions()
{
    const fields = document.getElementById("idPhaseScoreForm").elements;
    const previous = fields.objective.value;
    const query = objectiveKey(fields.search.value);
    const groups = new Map();
    for (const choice of phaseScoreChoices(fctGetPhase(), phaseScoreSeat())) {
        if (!objectiveKey(choice.name).includes(query)) continue;
        if (!groups.has(choice.group)) groups.set(choice.group, []);
        groups.get(choice.group).push(new Option(
            choice.adjustable ? choice.name : `${choice.name} · ${choice.points} VP`, choice.value));
    }
    const placeholder = new Option(groups.size ? "Choose a VP source" : "No matching VP sources", "");
    placeholder.disabled = true;
    fields.objective.replaceChildren(placeholder);
    for (const [group, options] of groups) appendOptions(fields.objective, group, options);
    fields.objective.value = [...fields.objective.options].some(option => option.value === previous) ? previous : "";
    selectPhaseScoreSource();
}

function renderPhaseScoreFactions()
{
    const factions = document.getElementById("idPhaseScoreFactions");
    factions.replaceChildren();
    for (let seat = 0; seat < gSetupNbPlayer; seat++) {
        const tile = document.createElement("label");
        tile.style.setProperty("--faction-color", playerColorList[gPlayerData[seat][PLAYER_COLOR]]);
        const choice = document.createElement("input");
        choice.type = "radio";
        choice.name = "seat";
        choice.value = seat;
        choice.required = true;
        choice.onchange = renderPhaseScoreOptions;
        const name = document.createElement("span");
        name.textContent = getPlayerFaction(seat, FACTION_NAME);
        tile.append(choice, tableFactionIcon(seat), name);
        factions.append(tile);
    }
}

function openPhaseScore()
{
    const phase = fctGetPhase();
    const dialog = document.getElementById("idPhaseScoreDialog");
    if (gTablePaused || !scoringPhases.includes(phase) || dialog.open) return;
    const isAction = phase === PHASE_ACTION;
    const seat = isAction ? tableActiveSeat() : undefined;
    if (isAction && seat === undefined) return;
    const form = document.getElementById("idPhaseScoreForm");
    form.reset();
    const factionPicker = document.getElementById("idPhaseScoreSeat");
    factionPicker.hidden = isAction;
    factionPicker.disabled = isAction;
    if (!isAction) renderPhaseScoreFactions();
    const faction = document.getElementById("idPhaseScoreFaction");
    faction.hidden = !isAction;
    faction.textContent = isAction ? getPlayerFaction(seat, FACTION_NAME) : "";
    document.getElementById("idPhaseScoreMessage").hidden = true;
    renderPhaseScoreOptions();
    dialog.showModal();
    (isAction ? form.elements.search : factionPicker.querySelector("input")).focus();
}

function submitPhaseScore(event)
{
    event.preventDefault();
    const fields = event.currentTarget.elements;
    const seat = phaseScoreSeat();
    const choice = selectedPhaseScoreSource(fields);
    const points = choice?.adjustable ? Number(fields.points.value) : choice?.points;
    const message = document.getElementById("idPhaseScoreMessage");
    if (gTablePaused || !scoringPhases.includes(fctGetPhase()) || seat === undefined ||
        seat < 0 || seat >= gSetupNbPlayer || !choice || !Number.isSafeInteger(points) || !points) {
        message.textContent = gTablePaused ? tableLabel("paused") : "Choose a faction and VP source, and enter a nonzero VP change.";
        message.hidden = false;
        return;
    }
    if (trackedScoreTotal(seat) + points < 0) {
        message.textContent = "A player's score cannot fall below zero.";
        message.hidden = false;
        return;
    }
    tableRecords.scores.push({seat, points, name: choice.name, objective: choice.objective,
        secret: choice.objective ? undefined : choice.secret,
        source: choice.value.startsWith("named:") ? choice.value : undefined, ...scoreContext()});
    document.getElementById("idPhaseScoreDialog").close();
    updateTrackedScore();
}

function selectScoreSource(resetPoints = false)
{
    const fields = document.getElementById("idRecordScore").elements;
    const source = fields.sourceType.value;
    const card = tableRecords.objectives.find(card => source === "objective:" + card.id);
    const secret = source === "secret";
    document.getElementById("idCustomScore").hidden = source !== "custom";
    document.getElementById("idScoreDetail").hidden = !source.startsWith("named:");
    fields.source.disabled = source !== "custom";
    document.getElementById("idPickScoreSecret").hidden = !secret;
    const selected = document.getElementById("idPickedSecret");
    selected.hidden = !secret || !pickedSecret;
    selected.textContent = secret ? pickedSecret?.name ?? "" : "";
    fields.points.readOnly = Boolean(card) || secret;
    if (fields.points.readOnly || resetPoints) fields.points.value = card ? objectivePoints(card) : 1;
}

function resetScoreEntry()
{
    scoreBeingEdited = undefined;
    pickedSecret = undefined;
    const form = document.getElementById("idRecordScore");
    const seat = form.elements.seat.value;
    form.reset();
    form.elements.seat.value = seat;
    document.getElementById("idSubmitScore").textContent = "Record score";
    document.getElementById("idCancelScoreEdit").hidden = true;
    document.getElementById("idTrackingMessage").textContent = "";
    selectScoreSource();
}

function editTrackedScore(score)
{
    if (score.agenda !== undefined) return;
    scoreBeingEdited = score;
    pickedSecret = score.secret ? {id: score.secret, name: score.name} : undefined;
    renderTableRecords();
    const fields = document.getElementById("idRecordScore").elements;
    fields.seat.value = score.seat;
    fields.sourceType.value = score.objective ? "objective:" + score.objective :
        score.secret ? "secret" : score.source ?? "custom";
    fields.source.value = score.name;
    fields.detail.value = score.detail ?? "";
    fields.points.value = score.points;
    selectScoreSource();
    document.getElementById("idSubmitScore").textContent = "Save correction";
    document.getElementById("idCancelScoreEdit").hidden = false;
    document.getElementById("idTrackingMessage").textContent = "Editing " + score.name + ".";
    fields.seat.focus();
}

function removeTrackedScore(score, message = document.getElementById("idTrackingMessage"))
{
    const index = tableRecords.scores.indexOf(score);
    if (index < 0 || score.agenda !== undefined) return false;
    if (trackedScoreTotal(score.seat) - score.points < 0) {
        message.textContent = "Remove or correct the related VP loss first.";
        return false;
    }
    tableRecords.scores.splice(index, 1);
    if (scoreBeingEdited === score) resetScoreEntry();
    updateTrackedScore();
    return true;
}

function submitTrackedScore(event)
{
    event.preventDefault();
    const fields = event.currentTarget.elements;
    const seat = Number(fields.seat.value);
    const source = fields.sourceType.value;
    const card = tableRecords.objectives.find(card => source === "objective:" + card.id);
    const secret = source === "secret" ? pickedSecret : undefined;
    const named = source.startsWith("named:");
    const name = card?.name ?? (source === "secret" ? secret?.name : named ? source.slice(6) : fields.source.value.trim());
    const points = card ? objectivePoints(card) : secret ? 1 : Number(fields.points.value);
    const message = document.getElementById("idTrackingMessage");
    if (!name || !Number.isInteger(points) || !points) {
        message.textContent = "Choose a score source and enter a nonzero VP change.";
        return;
    }
    if (tableRecords.scores.some(score => score !== scoreBeingEdited && score.seat === seat &&
        scoredObjectiveMatches(score, card?.id, card?.secret ?? secret?.id))) {
        message.textContent = "This player already scored that objective.";
        return;
    }
    const previous = scoreBeingEdited;
    if (trackedScoreTotal(seat) + points - (previous?.seat === seat ? previous.points : 0) < 0 ||
        (previous && previous.seat !== seat && trackedScoreTotal(previous.seat) - previous.points < 0)) {
        message.textContent = "A player's score cannot fall below zero.";
        return;
    }
    const detail = named ? fields.detail.value.trim() : "";
    const entry = {seat, points, name, objective: card?.id, secret: secret?.id,
        source: named ? source : undefined, detail: detail || undefined,
        ...(previous ? {round: previous.round, phase: previous.phase} : scoreContext())};
    if (previous) tableRecords.scores[tableRecords.scores.indexOf(previous)] = entry;
    else tableRecords.scores.push(entry);
    resetScoreEntry();
    updateTrackedScore();
}
