/* Author: Stephane Demots */
const cVERSION = (7)*100 + (0);
const cOFFLINE = 0;

var gClockRun = 0;
var gTablePaused = false;
var gClockSample = performance.now();
var gTurnSample = gClockSample;
var gLastCheckpoint = 0;
var gRestoring = false;
var gSaveFields = null;
var gReadFields = null;
const SAVE_KEY = "extracomputer.snapshot";

function toggleTablePause()
{
    gTablePaused = !gTablePaused;
    fctClock(gTablePaused ? "off" : "on");
    updatePauseControls();
    fctSaveGame();
    fctOneSecond();
}
var gGameDuration = 0;
var gLastActivity = 0;
var gIdleNoticeShown = false;
var gCurrentPlayerTimer = 0;
var gDecisionTimer = 10;

function pageInit()
{
    document.getElementById("idLoading").style.display = "none";

    // ABOUT to right side
    // document.getElementById("idAboutTabButton").style.cssFloat="right";
    document.getElementById("idVersion").textContent= (cVERSION/100);

    /* Hide all tabs at init */
    var i, tab;
    tab = document.getElementsByClassName("tabcontent");
    for (i = 0; i < tab.length; i++) {
        tab[i].style.display = "none";
    }

    document.getElementsByClassName("header")[0].style.display = "none";
    // document.getElementsByClassName("tab")[0].style.display = "none";
    document.getElementsByClassName("clNavBar")[0].style.display = "none";
    fctShowSetupScreen(0);

    // Populate start screens
    var itm = document.getElementById("idTmpColor");
    var cln;
    var i;

    for(i=0; i < playerColorList.length; i++)
    {
        cln = itm.cloneNode(true);
        w3AddClass(cln, playerColorList[i]);
        document.getElementById("idColorList").appendChild(cln);
    }
    w3RemoveClass(itm, "show");

    // Show player details
    FctSetupNbPlayer(6);

    gSetupNbPlayer = 0;
    gClockRun = 0;
    window.setInterval(fctOneSecond, 1000);

    flexFont();

    // Language
    gLang = fctLoadItem("gLang");
    if(gLang)
      fctSwitchLang(gLang);
    else
      fctSwitchLang("_en");

    /* Load news */
    if( cNewsShow == true)
      document.getElementById("idNewsWindow").innerHTML = cNews;
    else
      document.getElementById("idNewsWindow").style.display = false;

    /* Offline / online version */
    if(cOFFLINE)
    {
      fctDisplayAll("clOnline", "none");
      fctDisplayAll("clOffline", "");
    }
    else
    {
      fctDisplayAll("clOnline", "");
      fctDisplayAll("clOffline", "none");
    }
    fctDecision();
    fctOneSecond();
    for (const cell of document.querySelectorAll("#idStrategyTable td[onclick], .classVoteTable > tbody > tr > td[onclick]")) {
        cell.tabIndex = 0;
        cell.addEventListener("keydown", event => {
            if (event.key !== "Enter" && event.key !== " ") return;
            event.preventDefault();
            if (!gTablePaused) cell.click();
        });
    }
}

function fctStartMenu()
{
    document.getElementById("idGameScreen").style.display = "none";
    document.getElementById("idMenuScreen").style.display = "block";
}

function openTab(evt, tabName) {
    document.getElementById("idPhaseObjectives").hidden =
        !["idTurnOrderTab", "idAgendaTab", "idVotesTab"].includes(tabName);
    document.documentElement.classList.toggle("clAgendaDisplay", ["idAgendaTab", "idVotesTab"].includes(tabName));
    var i, tab, tablinks;
    tab = document.getElementsByClassName("tabcontent");
    for (i = 0; i < tab.length; i++) {
        tab[i].style.display = "none";
    }
    tablinks = document.getElementsByClassName("tablinks");
    for (i = 0; i < tablinks.length; i++) {
        tablinks[i].className = tablinks[i].className.replace(" active", "");
    }
    document.getElementById(tabName).style.display = "block";
    if(evt != "noButton")
        evt.className += " active";
    flexFont();
}

function resetSubMenu(id)
{
    document.getElementById(id).style.removeProperty( 'display' );
}


function indexInClass(node) {
  var collection = document.getElementsByClassName(node.className);
  for (var i = 0; i < collection.length; i++) {
    if (collection[i] === node)
      return i;
  }
  return -1;
}

function fctClock(mode)
{
    if (mode === "on" && gTablePaused) return;
    if (gClockRun === 1 && mode === "off") sampleTableClock();
    if (gClockRun !== 1) gClockSample = gTurnSample = performance.now();
    gClockRun = mode === "on" ? 1 : -1;

    /* Inactivity timer reset */
    if (gClockRun === 1) {
        gLastActivity = gGameDuration;
        gIdleNoticeShown = false;
        document.getElementById("idInactivityModal").style.display = "none";
        document.getElementById("idModalStopAlert").style.display = "none";
    }
}

function fctDecision()
{
    if (gTablePaused) return;
    sampleTableClock();
    gDecisionTimer = Number(document.getElementById("idOptionDecisionTimer").value);
}

function sampleTableClock()
{
    if (gClockRun !== 1 || gRestoring) return;
    const now = performance.now();
    const turnElapsed = Math.floor((now - gTurnSample) / 1000);
    if (tableActiveSeat() === undefined) gTurnSample = now;
    else {
        gTurnSample += turnElapsed * 1000;
        gCurrentPlayerTimer += turnElapsed;
    }
    const elapsed = Math.floor((now - gClockSample) / 1000);
    if (elapsed <= 0) return;
    gClockSample += elapsed * 1000;
    gGameDuration += elapsed;
    const limit = Number(document.getElementById("idOptionDecisionTimer").value);
    gDecisionTimer -= elapsed;
    if (gDecisionTimer <= -3 && limit > 0) {
        gDecisionTimer += Math.ceil((-2 - gDecisionTimer) / (limit + 3)) * (limit + 3);
    }
}

function creditTableTurn(seat)
{
    sampleTableClock();
    gPlayerData[seat][PLAYER_CLOCK] += gCurrentPlayerTimer;
    gCurrentPlayerTimer = 0;
    // The fractional second at the end of this turn belongs to this seat.
    gTurnSample = performance.now();
}

function fctOneSecond()
{
  sampleTableClock();
  document.getElementById("idGameDuration").textContent = fctTransformTime(gGameDuration);
  const decision = document.getElementById("idDecisionValue");
  decision.textContent = gDecisionTimer > 0 ? gDecisionTimer : tableLabel("decide");
  decision.style.color = gDecisionTimer <= 5 ? "red" : "";
  const limit = Number(document.getElementById("idOptionDecisionTimer").value);
  document.getElementById("idDecisionTimer").style.width = (limit > 0 ? Math.max(0, Math.min(100, gDecisionTimer / limit * 100)) : 0) + "%";
  renderTableHeader();

  /* Toggle active player */
  var ph = fctGetPhase();
  if( ph == PHASE_ACTION && gPlayerData[strategyList[gActivePlayer]?.[STRATEGY_PLAYER]])
  {
    var c = document.getElementsByClassName("classStrategyFrameCurrent");
    if(c.length > 0)
      if(gGameDuration%2)
        c[0].getElementsByClassName("classStrategyRankText")[0].style.opacity = 0.3;
      else
        c[0].getElementsByClassName("classStrategyRankText")[0].style.opacity = 1;

    if(document.getElementById("idPlyerTimerCheck").checked)
      var t = gCurrentPlayerTimer;
    else
      var t = gCurrentPlayerTimer + gPlayerData[strategyList[gActivePlayer][STRATEGY_PLAYER]][PLAYER_CLOCK];

    document.getElementById("idFactoinClk").textContent = fctTransformTime(t);
  }
  if(ph == PHASE_GALAXY)
  {
    /* Change galaxy animation */
    document.getElementById("idGalaxyAnim").src = "ti4/img/g" + (((gGameDuration-2)%7)+1) + ".png";

    /* Disable the inactivity timer */
    gLastActivity = gGameDuration;
  }

  if (gClockRun !== 1) return;
  const idle = gGameDuration - gLastActivity;
  const threshold = Number(document.getElementById("idOptionInactivityTimer").value) * 60;
  if (threshold > 0 && idle >= threshold * 2) fctInactivity(2);
  else if (threshold > 0 && idle >= threshold && !gIdleNoticeShown) fctInactivity(1);
  if (gClockRun !== 1) renderTableHeader();
  if (gGameDuration - gLastCheckpoint >= 5 || gClockRun !== 1) fctSaveGame();

}

function fctTransformTime(t)
{
    var sec = Math.floor((t%60));
    var min = Math.floor((t%3600)/60);
    var hour = Math.floor(t/3600);
    var clock = hour.pad(2)+":"+min.pad(2)+":"+sec.pad(2);
    return clock;
}

Number.prototype.pad = function(size) {
  var s = String(this);
  while (s.length < (size || 2)) {s = "0" + s;}
  return s;
}

function fctCheckSavedData()
{
    const recovery = getRecovery();
    reportRecovery(recovery);
    return Boolean(recovery.fields || recovery.legacy?.fields);
}

function fctSaveGame()
{
    if (gRestoring || gSetupNbPlayer < 1 || gSetupNbPlayer > 8) return;
    sampleTableClock();
    gSaveFields = {};
    var i;

    fctSaveItem("pending", JSON.stringify(pendingSave()));
    fctSaveItem("records", JSON.stringify(tableRecords));
    fctSaveItem("mapString", gameMapString);
    fctSaveItem("statusStep", gStatusStep);
    fctSaveItem("draftCount", gPlayerChooseCount);

    /* Version */
    fctSaveItem("cVERSION", cVERSION);

    /* players */
    fctSaveItem("gSetupNbPlayer", gSetupNbPlayer);
    for(i=0; i < gSetupNbPlayer; i++)
    {
        fctSaveItem("gPlayerData" + i + PLAYER_FACTION, gPlayerData[i][PLAYER_FACTION]);
        fctSaveItem("gPlayerData" + i + PLAYER_COLOR, gPlayerData[i][PLAYER_COLOR]);
        fctSaveItem("gPlayerData" + i + PLAYER_CLOCK, gPlayerData[i][PLAYER_CLOCK]);
        fctSaveItem("gPlayerData" + i + PLAYER_NBSPEAKER, gPlayerData[i][PLAYER_NBSPEAKER]);
        fctSaveItem("gPlayerData" + i + PLAYER_INFLUENCE, gPlayerData[i][PLAYER_INFLUENCE]);
    }

    /* Game */
    fctSaveItem("gTurnCounter", gTurnCounter);
    fctSaveItem("gRoundCounter", gRoundCounter);
    fctSaveItem("gGameDuration", gGameDuration);
    fctSaveItem("currentTimer", gCurrentPlayerTimer);
    fctSaveItem("gActivePhase", gActivePhase);
    fctSaveItem("gSpeakerPlayerIdx", gSpeakerPlayerIdx);
    fctSaveItem("idOptionVPWin", document.getElementById("idOptionVPWin").value);

    /* Agenda */
    fctSaveItem("gAgendaPhase", gAgendaPhase);
    fctSaveItem("gAgendaStep",gAgendaStep);

    /* VP */
    var clVPCount = document.getElementsByClassName("clVPCount");
    for( i=0; i< gSetupNbPlayer; i++)
        fctSaveItem("VP"+i, clVPCount[i].textContent);

    /* Action phase */
    fctSaveItem("gActivePlayer", gActivePlayer);
    for(i=0; i < strategyList.length; i++)
    {
        if(strategyList[i][STRATEGY_PLAYER] != 255)
            fctSaveItem("strategyList"+i +STRATEGY_PLAYER, (strategyList[i][STRATEGY_PLAYER]%STRATEGY_SECONDPICK));
        else
            fctSaveItem("strategyList"+i +STRATEGY_PLAYER, (strategyList[i][STRATEGY_PLAYER]));
        fctSaveItem("strategyList"+i +STRATEGY_STATUS, strategyList[i][STRATEGY_STATUS]);
        fctSaveItem("strategyList"+i +STRATEGY_TG, strategyList[i][STRATEGY_TG]);
    }

    /* Naalu */
    fctSaveItem("strategyNaalu", strategyList[0][STRATEGY_NAME]);

    const fields = gSaveFields;
    gSaveFields = null;
    try {
        if (!validSaveFields(fields)) throw new Error("Invalid checkpoint");
        const current = localStorage.getItem(SAVE_KEY);
        const previous = checkpoint(SAVE_KEY).fields;
        if (previous?.checkpointAt) fields.checkpointAt = previous.checkpointAt;
        if (JSON.stringify({version: 1, fields}) !== current) {
            fields.checkpointAt = String(Date.now());
            const next = JSON.stringify({version: 1, fields});
            if (previous)
                localStorage.setItem(SAVE_KEY + ".previous", current);
            localStorage.setItem(SAVE_KEY, next);
        }
        gLastCheckpoint = gGameDuration;
        renderTableHeader();
        document.getElementById("idSaveError").hidden = true;
        return true;
    } catch {
        document.getElementById("idSaveError").hidden = false;
        return false;
    }
}

function fctSaveVP()
{
    fctSaveGame();
}

function fctLoadGame(fields)
{
    gClockRun = -1;
    document.getElementById("idInactivityModal").style.display = "none";
    document.getElementById("idModalStopAlert").style.display = "none";
    gReadFields = fields;
    gRestoring = true;
    try {
        restoreGame();
        gCurrentPlayerTimer = Number(fctLoadItem("currentTimer") || 0);
        gLastCheckpoint = gGameDuration;
        gTablePaused = true;
        fctClock("off");
        updatePauseControls();
        fctOneSecond();
    } finally {
        gRestoring = false;
        gReadFields = null;
    }
}

function restoreGame()
{
    var i;

    /* Players */
    gSetupNbPlayer = fctLoadItem("gSetupNbPlayer")*1;
    for(i=0; i < gSetupNbPlayer; i++)
    {
        gPlayerData[i][PLAYER_FACTION] = fctLoadItem("gPlayerData" + i + PLAYER_FACTION);
        gPlayerData[i][PLAYER_COLOR] = fctLoadItem("gPlayerData" + i + PLAYER_COLOR);
        gPlayerData[i][PLAYER_CLOCK] = fctLoadItem("gPlayerData" + i + PLAYER_CLOCK)*1;
        gPlayerData[i][PLAYER_NBSPEAKER] = fctLoadItem("gPlayerData" + i + PLAYER_NBSPEAKER)*1;
        gPlayerData[i][PLAYER_INFLUENCE] = fctLoadItem("gPlayerData" + i + PLAYER_INFLUENCE)*1;
    }

    /* Game */
    setGameMap(fctLoadItem("mapString") ?? "");
    gTurnCounter = fctLoadItem("gTurnCounter")*1;
    gRoundCounter = fctLoadItem("gRoundCounter")*1;
    gGameDuration = fctLoadItem("gGameDuration")*1;
    gActivePhase = fctLoadItem("gActivePhase")*1;
    const phase = gActivePhase % PHASE_END;
    gAgendaPhase = fctLoadItem("gAgendaPhase")*1;
    gAgendaStep = fctLoadItem("gAgendaStep")*1;
    gSpeakerPlayerIdx = fctLoadItem("gSpeakerPlayerIdx")*1;
    gPreviousSpeaker = gSpeakerPlayerIdx;
    document.getElementById("idOptionVPWin").value = fctLoadItem("idOptionVPWin")*1;

    /* Victory points */
    vpInit();
    fctInfluInit();
    var clVPCount = document.getElementsByClassName("clVPCount");
    for( i=0; i< gSetupNbPlayer; i++)
    {
        clVPCount[i].textContent = (fctLoadItem("VP"+i)*1).pad(2);
        clVPCount[i].setAttribute("aria-label", getPlayerFaction(i, FACTION_NAME) + " · " +
            clVPCount[i].textContent + " VP · " + tableLabel("history"));
    }

    restoreTableRecords(fctLoadItem("records"), fctLoadItem);
    closeTableRecords();

    /* Set player frames*/
    var classSetPlayerFrame = document.getElementById("idGameTable").getElementsByClassName("classSetPlayerFrame");
    var classPlayerRaceName = document.getElementById("idGameTable").getElementsByClassName("classPlayerRaceName");
    for(i=0; i< gSetupNbPlayer; i++)
    {
        classPlayerRaceName[i].textContent = getPlayerFaction(i,FACTION_NAME);
        classSetPlayerFrame[i].classList.remove(...playerColorList);
        w3AddClass(classSetPlayerFrame[i], playerColorList[gPlayerData[i][PLAYER_COLOR]]);
        classSetPlayerFrame[i].style.backgroundImage = 'url('+factionList[gPlayerData[i][PLAYER_FACTION]][FACTION_ICON]+')';
    }

    /* Change option panel to game mode */
    fctSwitchOptionPanel();

    /* Load page first, since elements will be edited next */
    loadTurnOrderPage();

    for(i=0; i < strategyList.length; i++)
    {
        strategyList[i][STRATEGY_PLAYER] = fctLoadItem("strategyList" + i + STRATEGY_PLAYER)*1;
        strategyList[i][STRATEGY_STATUS] = fctLoadItem("strategyList" + i + STRATEGY_STATUS)*1;
        strategyList[i][STRATEGY_TG] = fctLoadItem("strategyList" + i + STRATEGY_TG)*1;
    }

    const pending = JSON.parse(fctLoadItem("pending") ?? "null");
    gPreviousSpeaker = pending?.previousSpeaker ?? gSpeakerPlayerIdx;
    gLastActivity = pending?.lastActivity ?? gGameDuration;
    gDecisionTimer = pending?.decisionTimer ?? Number(document.getElementById("idOptionDecisionTimer").value);
    gActivePlayer = Number(fctLoadItem("gActivePlayer"));
    gStatusStep = Number(fctLoadItem("statusStep"));
    gPlayerChooseCount = Number(fctLoadItem("draftCount"));
    strategyList[0][STRATEGY_NAME] = fctLoadItem("strategyNaalu");
    document.getElementById("idNaaluStrategy").textContent = strategyList[0][STRATEGY_NAME];
    gNaaluStrategy = pending?.naaluCard ?? 255;
    renderPhase(gActivePhase >= PHASE_END ? PHASE_END : phase);

    if (phase === PHASE_ACTION) {
        groupActionCards();
        renderActionQueue();
        renderActiveActionPlayer();
        openTab("noButton", "idTurnOrderTab");
    } else if (phase === PHASE_STRATEGY) {
        openTab("noButton", "idTurnOrderTab");
        renderStrategyPhase();
        const frames = document.getElementById("idStrategyTable").rows[0].cells;
        strategyList.forEach((card, index) => {
            const seat = card[STRATEGY_PLAYER];
            if (!index || seat >= gSetupNbPlayer) return;
            frames[index].className = "classStrategyFrameSelected";
            frames[index].querySelector(".classFactionChooser").textContent = getPlayerFaction(seat, FACTION_NAME);
            frames[index].querySelector(".classFactionIcon").src = getPlayerFaction(seat, FACTION_ICON);
            if (!pending && Number(gPlayerData[seat][PLAYER_FACTION]) === NAALU_FACTION)
                gNaaluStrategy = index;
        });
        gbEndOfStrategyPhase = gPlayerChooseCount >= gSetupNbPlayer * (gSetupNbPlayer <= 4 ? 2 : 1);
        fctDisplayAll("clStratEndButton", gbEndOfStrategyPhase ? "inline" : "none");
    } else if (phase === PHASE_STATUS) {
        document.getElementById("idMecatolFree1").style.display = gAgendaPhase ? "none" : "block";
        document.getElementById("idMecatolFree2").style.display = gAgendaPhase ? "block" : "none";
        fctCustodian(gAgendaPhase);
        renderStatusPhase();
    } else if (phase === PHASE_AGENDA) {
        renderAgendaSave(pending?.agenda);
    } else if (phase === PHASE_GALAXY) {
        openTab("noButton", "idStartScreen");
        fctShowSetupScreen(3);
        document.getElementById("idStartingObjectives").hidden = false;
    } else {
        openTab("noButton", "idTurnOrderTab");
    }
    renderPending(pending);
    const won = Array.from(clVPCount).slice(0, gSetupNbPlayer)
        .some(label => Number(label.textContent) >= Number(fctLoadItem("idOptionVPWin")));
    document.getElementById("idEndButton").style.display = won ? "block" : "";
    flexFont();
}


function fctSaveItem(i,v)
{
    if (gSaveFields) gSaveFields[i] = String(v);
    else if (!gRestoring && i === "gLang") localStorage.setItem(i, v);
}

function fctLoadItem(i)
{
    return gReadFields ? gReadFields[i] ?? null : localStorage.getItem(i);
}

function fctClose(id)
{
    document.getElementById(id).style.display = "none";
    if (id === 'idModalStopAlert')
        fctClock('on');
}


function fctInactivity(lvl)
{
    if (gTablePaused) return;
    document.getElementById("idInactivityValue1").textContent = document.getElementById("idOptionInactivityTimer").value;
    document.getElementById("idInactivityValue2").textContent = document.getElementById("idOptionInactivityTimer").value*2;

    gIdleNoticeShown = true;
    if (lvl == 1)
        document.getElementById("idInactivityModal").style.display = "block";
    else
    {
        fctClock('off');
        document.getElementById("idInactivityModal").style.display = "none";
        document.getElementById("idModalStopAlert").style.display = "block";
    }
}

function FctAbout(tab)
{
    document.getElementById("idAboutTabButton").open = false;
    openTab("noButton", tab);
}

function fctAboutBack()
{
    switch(gActivePhase)
    {
        case PHASE_STRATEGY:
        case PHASE_ACTION : openTab('noButton', 'idTurnOrderTab'); break;
        case PHASE_STATUS : openTab('noButton', 'idStatusTab'); break;
        case PHASE_AGENDA : openTab('noButton', gAgendaVoting ? 'idVotesTab' : 'idAgendaTab'); break;
        case PHASE_INIT : openTab('noButton', 'idTurnOrderTab'); break;
    }
}

function fctDisplayAll(el, s)
{
    var cl = document.getElementsByClassName(el);
    for(i=0; i< cl.length; i++)
        cl[i].style.display = s;
}


// Show filtered elements
function w3AddClass(element, name) {
  var i, arr1, arr2;
  arr1 = element.className.split(" ");
  arr2 = name.split(" ");
  for (i = 0; i < arr2.length; i++) {
    if (arr1.indexOf(arr2[i]) == -1) {
      element.className += " " + arr2[i];
    }
  }
}

// Hide elements that are not selected
function w3RemoveClass(element, name) {
  var i, arr1, arr2;
  arr1 = element.className.split(" ");
  arr2 = name.split(" ");
  for (i = 0; i < arr2.length; i++) {
    while (arr1.indexOf(arr2[i]) > -1) {
      arr1.splice(arr1.indexOf(arr2[i]), 1);
    }
  }
  element.className = arr1.join(" ");
}

flexFont = function () {
    var divs = document.getElementsByClassName("flexFont");
    for(var i = 0; i < divs.length; i++) {
        var relFontsize = divs[i].clientWidth*0.13;
        if(relFontsize < 10) relFontsize = 10;
        if(relFontsize > 50) relFontsize = 50;
        if(divs[i].textContent.length >= 12) relFontsize *=0.92;
        if(divs[i].textContent.length >= 20) relFontsize *=0.86;
        divs[i].style.fontSize = relFontsize+'px';
    }
};

window.onresize = function(event) {
    flexFont();

    /*if (window.innerWidth < window.innerHeight)
        alert("This website is designed to be used on landscape mode");*/
};

window.addEventListener('beforeunload', function (e) {

    if(gActivePhase != 255)
    {
        // Cancel the event as stated by the standard.
        e.preventDefault();
        // Chrome requires returnValue to be set.
        e.returnValue = '';
    }
});

function DEBUG(msg)
{
    // debug
    document.getElementById("idDebug").innerHTML += msg + " / ";
}