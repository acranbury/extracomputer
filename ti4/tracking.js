/* Records attached to the game snapshot. */
let tableRecords = { objectives: [], scores: [], reveals: [] };

function restoreTableRecords(raw, fields)
{
    tableRecords = raw ? JSON.parse(raw) : { objectives: [], scores: [], reveals: [] };
    if (!raw) {
        for (let seat = 0; seat < gSetupNbPlayer; seat++) {
            const points = Number(fields("VP" + seat));
            if (points) tableRecords.scores.push({seat, points, name: "Opening balance", round: 0});
        }
    }
    renderTableRecords();
}

function recordScore(seat, points, name, objective)
{
    tableRecords.scores.push({seat, points, name, objective, round: gTurnCounter});
    renderTableRecords();
}

function renderTableRecords()
{
    const panel = document.getElementById("idTracking");
    const select = panel.querySelector("[name=seat]");
    select.replaceChildren();
    for (let seat = 0; seat < gSetupNbPlayer; seat++)
        select.add(new Option(getPlayerFaction(seat, FACTION_NAME), seat));

    const objectives = panel.querySelector("[name=objective]");
    objectives.replaceChildren(new Option("Other score source", ""));
    const list = panel.querySelector("#idPublicObjectives");
    list.replaceChildren();
    tableRecords.objectives.forEach((card, index) => {
        objectives.add(new Option(card.name, index));
        const claimed = tableRecords.scores.filter(score => score.objective === index)
            .map(score => getPlayerFaction(score.seat, FACTION_NAME));
        const item = document.createElement("li");
        item.textContent = `Stage ${card.stage} · ${card.name} · ${card.stage} VP` +
            (claimed.length ? ` · ${claimed.join(", ")}` : "");
        list.append(item);
    });

    const history = panel.querySelector("#idScoreHistory");
    const filter = document.getElementById("idScoreHistorySeat");
    const previous = filter.value;
    filter.replaceChildren(new Option(tableLabel("allSeats"), ""));
    for (const seat of select.options) filter.add(new Option(seat.text, seat.value));
    filter.value = previous && Number(previous) < gSetupNbPlayer ? previous : "";

    history.replaceChildren();
    tableRecords.scores.forEach((score, index) => {
        if (filter.value !== "" && score.seat !== Number(filter.value)) return;
        const item = document.createElement("li");
        item.textContent = `${getPlayerFaction(score.seat, FACTION_NAME)} · ` +
            (score.round ? `${tableLabel("round")} ${score.round} · ` : "") + `${score.name} · ${score.points} VP `;
        const reverse = document.createElement("button");
        reverse.type = "button";
        reverse.textContent = "Remove";
        reverse.onclick = () => {
            tableRecords.scores.splice(index, 1);
            updateTrackedScore(score.seat);
        };
        item.append(reverse);
        history.append(item);
    });
}

function updateTrackedScore(seat)
{
    const points = tableRecords.scores.filter(score => score.seat === seat)
        .reduce((sum, score) => sum + score.points, 0);
    const total = document.getElementsByClassName("clVPCount")[seat];
    total.textContent = points.pad(2);
    total.setAttribute("aria-label", getPlayerFaction(seat, FACTION_NAME) + " · " + points + " VP · " + tableLabel("history"));
    const target = Number(document.getElementById("idOptionVPWin").value);
    document.getElementById("idEndButton").style.display =
        [...document.getElementsByClassName("clVPCount")].some(label => Number(label.textContent) >= target)
            ? "block" : "";
    renderTableRecords();
    fctSaveGame();
}

function submitObjective(event)
{
    event.preventDefault();
    const form = event.currentTarget;
    const name = form.elements.card.value.trim();
    if (!name || tableRecords.objectives.some(card => card.name.toLowerCase() === name.toLowerCase())) {
        form.elements.card.setCustomValidity("Enter a new objective name.");
        form.elements.card.reportValidity();
        return;
    }
    tableRecords.objectives.push({name, stage: Number(form.elements.stage.value)});
    if (fctGetPhase() === PHASE_STATUS) completeObjectiveReveal();
    form.reset();
    renderTableRecords();
    fctSaveGame();
}

function completeObjectiveReveal()
{
    if (!tableRecords.reveals.includes(gTurnCounter)) tableRecords.reveals.push(gTurnCounter);
    document.getElementById("idRevealPrompt").hidden = true;
    fctSaveGame();
}

function submitTrackedScore(event)
{
    event.preventDefault();
    const fields = event.currentTarget.elements;
    const seat = Number(fields.seat.value);
    const objective = fields.objective.value === "" ? undefined : Number(fields.objective.value);
    const card = tableRecords.objectives[objective];
    const message = document.getElementById("idTrackingMessage");
    if (card && tableRecords.scores.some(score => score.seat === seat && score.objective === objective)) {
        message.textContent = "This player already scored that objective.";
        return;
    }
    const name = card?.name || fields.source.value.trim();
    if (!name) {
        message.textContent = "Enter the score source.";
        return;
    }
    message.textContent = "";
    recordScore(seat, card?.stage ?? Number(fields.points.value), name, objective);
    updateTrackedScore(seat);
}
