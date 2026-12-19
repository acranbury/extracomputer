// Start Chromium with a disposable profile and --remote-debugging-port=9222.
// Run with Node 22 or newer: node tests/recovery-browser.mjs 9222
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
const port = process.argv[2] ?? 9222;
const appUrl = new URL('../extracomputer.html', import.meta.url).href;
const target = await (await fetch('http://127.0.0.1:' + port + '/json/new?about:blank', {
 method: 'PUT'
})).json();
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise(resolve => ws.onopen=resolve);
let id = 0;
const pending = new Map();
const errors = [];
ws.onmessage = ({data}) => {
 const msg = JSON.parse(data);
 if(msg.id) { pending.get(msg.id)?.(msg.result ?? msg.error); pending.delete(msg.id); }
 if(msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails.exception?.description);
};
const send = (method, params={}) => new Promise(resolve => {
 pending.set(++id, resolve);
 ws.send(JSON.stringify({id, method, params}));
});
async function run(expression) {
 const {result, exceptionDetails} = await send('Runtime.evaluate', {expression, returnByValue:true, awaitPromise:true});
 if(exceptionDetails) throw Error(exceptionDetails.exception?.description);
 return result.value;
}
async function page(url) {
    await run('if (typeof gActivePhase !== "undefined") gActivePhase = 255').catch(() => {});
    await send('Page.navigate', {url});
    for (let attempt = 0; attempt < 100; attempt++) {
        const loaded = await run(`location.href === ${JSON.stringify(url)} && document.readyState === 'complete'`)
            .catch(() => false);
        if (loaded) return;
        await new Promise(resolve => setTimeout(resolve, 50));
    }
    throw new Error('Navigation timed out for ' + url);
}
async function reload() {
    await page('about:blank');
    await page(appUrl);
}

await send('Runtime.enable');
await send('Page.enable');
await send('Page.bringToFront');
const makeFixture = (n, zero, phase=3) => `(() => {
 const count = ${n}, zero = ${zero}, phase = ${phase};
 const fields = { cVERSION:'700',gSetupNbPlayer:String(count),gActivePhase:String(phase),
  gTurnCounter:'3',gRoundCounter:'4',gGameDuration:'99',currentTimer:'13',gSpeakerPlayerIdx:'1',
  idOptionVPWin:'10',gAgendaPhase:'0',gAgendaStep:'2',statusStep:'1',draftCount:String(count),
  records:JSON.stringify({objectives:[],scores:[],reveals:[3]}),gActivePlayer: phase===3 ? (zero?'0':'2'):'1',
  strategyNaalu:'Leadership' };
 for(let i=0;i<count;i++) {
  [i+1,i,11,2,3].forEach((value,index) => fields['gPlayerData'+i+index]=String(value));
  fields['VP'+i]=i===0?'04':'00';
 }
 for(let i=0;i<9;i++) {
  const pick = i===0 ? (zero?0:255) : i===1&&zero ? 255 : ((i-1)<(count<=4?2*count:count) ? (i-1)%count : 255);
  fields['strategyList'+i+STRATEGY_PLAYER] = String(pick);
  fields['strategyList'+i+STRATEGY_STATUS] = String(pick===255?0:phase===3&&pick===count-1?3:1);
  fields['strategyList'+i+STRATEGY_TG]='0';
 }
 return fields;
})()`;
const inspect = `(() => {
 const cells = [...document.getElementById('idStrategyTable').rows[0].cells];
 return {phase:gActivePhase,seat:gActivePlayer,time:gCurrentPlayerTimer,round:gRoundCounter,turn:gTurnCounter,
   visible:cells.flatMap((cell,card)=>getComputedStyle(cell).display==='none'?[]:[card]),
   owners:strategyList.map(card=>card[STRATEGY_PLAYER]),
   labels:cells.map(cell=>[...cell.querySelectorAll('.classStrategyNameText,.classStrategy2NameText')].map(x=>x.textContent)),
   current:cells.findIndex(cell=>cell.classList.contains('classStrategyFrameCurrent')),
   status:gStatusStep, agenda:gAgendaStep};
})()`;
const start = `fctStartMenu(); document.getElementById('idContinueButton').disabled=false; document.getElementById('idContinueButton').click()`;
const set = fields => `localStorage.clear(); localStorage.setItem('extracomputer.snapshot',JSON.stringify({version:1,fields:${fields}}))`;
await page(appUrl);
for(const [n,zero] of [[3,false],[3,true],[4,false],[4,true],[6,false]]) {
 await run(set(makeFixture(n,zero)));
 await reload();
 assert.equal(await run("document.getElementById('idContinueButton').disabled"),false);
 const oldRaw=await run("localStorage.getItem(SAVE_KEY)");
 await run("fctStartMenu(); document.getElementById('idContinueButton').click()");
 const state=await run(inspect);
 assert.equal(state.visible.length,n-1);
 assert.equal(state.current,zero?0:2);
 assert.equal(state.time,13);
 assert.equal(state.round,4);
 assert.equal(state.turn,3);
 assert.deepEqual(state.visible.map(i=>state.owners[i]),Array.from({length:n-1},(_,i)=>i));
 assert.ok(state.visible.every(i=>Boolean(state.labels[i][1]) === (n<=4)));
 await run(start);
 assert.deepEqual(await run(inspect),state);
 assert.equal(await run("localStorage.getItem(SAVE_KEY)"),oldRaw);
 console.log('action passed',n,zero,state.visible);
}
for(const phase of [2,4,5]) {
 await run(set(makeFixture(4,false,phase)));
 await reload(); await run(start);
 let state=await run(inspect);
 assert.equal(state.phase,phase);
 assert.equal(state.time,13);
 assert.equal(state.round,4);
 assert.equal(state.status,1);
 assert.equal(state.agenda,2);
 await run(start);
 assert.deepEqual(await run(inspect),state);
 console.log('phase passed',phase);
}
await run(set(makeFixture(3,true)));
await run(`localStorage.setItem(SAVE_KEY+'.previous',localStorage.getItem(SAVE_KEY)); localStorage.setItem(SAVE_KEY,'{')`);
await run(start);
assert.equal((await run(inspect)).current,0);
await run(`const data = JSON.parse(localStorage.getItem(SAVE_KEY+'.previous')); delete data.fields.gRoundCounter; localStorage.setItem(SAVE_KEY,JSON.stringify(data));`);
await run(start); assert.equal((await run(inspect)).round,4);
await run(`localStorage.setItem(SAVE_KEY, JSON.stringify({version:99,fields:{}}));`);
await run(start);
assert.match(await run("document.getElementById('idNoContinue').textContent"),/Unsupported snapshot version 99/);
await run(`{
 const data = JSON.parse(localStorage.getItem(SAVE_KEY + '.previous'));
 data.fields.records = '{"objectives":[],"scores":[null],"reveals":[]}';
 localStorage.setItem(SAVE_KEY, JSON.stringify(data));
}`);
await run(start);
assert.equal((await run(inspect)).round, 4);
await run(`localStorage.clear(); const legacy = ${makeFixture(3,true)}; ['currentTimer','statusStep','draftCount','records'].forEach(key=>delete legacy[key]); legacy.NEKROVIRUS=LEGACY_MARKER; legacy.strategyList47 = '99'; Object.entries(legacy).forEach(([key,value])=>localStorage.setItem(key,value))`);
await run(start);
assert.match(await run("document.getElementById('idLegacySummary').textContent"),/Action phase, round 3/);
assert.equal(await run("document.getElementById('idLegacyExport').hidden"),false);
const exported = await run(`(async () => {
    const click = HTMLAnchorElement.prototype.click;
    let download;
    HTMLAnchorElement.prototype.click = function() { download = fetch(this.href).then(response => response.json()); };
    try {
        document.getElementById('idLegacyExport').click();
        return await download;
    } finally {
        HTMLAnchorElement.prototype.click = click;
    }
})()`);
assert.equal(exported.strategyList47, '99');
assert.equal(exported.VP0, '04');
await run(`document.querySelectorAll('#idLegacyCards label select')[4].value = '0'; document.getElementById('idLegacyRecovery').requestSubmit()`);
assert.equal(await run('tableRecords.scores[0].points'),4);
assert.equal(await run("localStorage.getItem('strategyList47')"),'99');
assert.equal((await run(inspect)).current,0);
console.log('fallback, malformed, missing field, unsupported version and legacy migration passed');
await run(set(makeFixture(3,true)));
await run(start);
assert.equal(await run(`toggleTablePause(); FctAction(document.getElementById('idActionS1')); toggleTablePause(); document.getElementById('idSaveError').hidden`),true);
await reload(); await run(start);
assert.equal(await run(`document.getElementById('idActionS1').classList.contains('clActionActive')`),true);
assert.equal(await run('gCurrentPlayerTimer'),13);
await run(`toggleTablePause(); fctResolveAction(); toggleTablePause()`);
assert.equal(await run('strategyList[0][STRATEGY_STATUS]'),2);
assert.equal(await run('gActivePlayer'),2);
assert.equal(await run('gPlayerData[0][PLAYER_CLOCK]'),24);
assert.equal(await run(`document.getElementById('idSaveError').hidden`),true);
const beforeWrite=await run("localStorage.getItem(SAVE_KEY)");
await run(`{
 const write = Storage.prototype.setItem;
 Storage.prototype.setItem = function(key,value){ if(key===SAVE_KEY) throw Error('simulated interruption'); write.call(this,key,value); };
 try {gGameDuration+=5; fctSaveGame();} finally {Storage.prototype.setItem=write;}
}`);
assert.equal(await run("localStorage.getItem(SAVE_KEY)"),beforeWrite);
assert.equal(await run("localStorage.getItem(SAVE_KEY+'.previous')"),beforeWrite);
assert.equal(await run("document.getElementById('idSaveError').hidden"),false);
await run(start);
assert.equal(await run('gGameDuration'),99);
console.log('pending action, resumed play, clock and interrupted primary write passed');

await run(set(makeFixture(4,false,5)));
await run(start);
await run(`toggleTablePause(); document.getElementById('idAgendaPageCheck').checked=false; fctNewAgenda(); FctNewVote('ForAgainst');`);
assert.equal(await run('gVotingPlayer'),2);
await run(`FctSelectVote(agendaFrames()[0]); FctKeypadInput(3); FctKeypadInput(255); FctSelectVote(agendaFrames()[1]); FctKeypadInput(2);`);
assert.equal(await run('gVotingPlayer'),3);
assert.equal(await run('gPlayerData[2][PLAYER_INFLUENCE]'),6);
const pendingVote=await run('saveAgenda()');
const legacyMidVoteCheckpoint = await run('localStorage.getItem(SAVE_KEY)');
assert.equal(await run("document.getElementById('idSaveError').hidden"),true);
await reload(); await run(start);
assert.deepEqual(await run('saveAgenda()'),pendingVote);
assert.equal(await run('gVotingPlayer'),3);
assert.equal(await run('gPlayerData[2][PLAYER_INFLUENCE]'),6);
assert.equal(await run('gPlayerVotes[3].textContent'),'2');
await run('FctKeypadInput(255)');
assert.equal(await run('gVotingPlayer'),3);
assert.equal(await run('gPlayerData[3][PLAYER_INFLUENCE]'),3);
await run('toggleTablePause(); FctKeypadInput(255)');
assert.equal(await run('gPlayerData[3][PLAYER_INFLUENCE]'),5);
assert.equal(await run('gVotingPlayer'),0);
console.log('pending agenda ballot, proposal options, current voter and influence passed');
// Move the monotonic samples back to model a delayed background callback.
const active = await run(`[gGameDuration, gDecisionTimer, gCurrentPlayerTimer]`);
await run(`gClockSample -= 7200; gTurnSample -= 7200; fctOneSecond()`);
assert.deepEqual(await run('[gGameDuration, gDecisionTimer, gCurrentPlayerTimer]'),
    [active[0]+7, active[1]-7, active[2]+7]);
await run(`gLastActivity = gGameDuration - 61; document.getElementById("idOptionInactivityTimer").value = 1; fctOneSecond()`);
assert.equal(await run('document.getElementById("idInactivityModal").style.display'), 'block');
await run(`toggleTablePause(); fctClose("idInactivityModal"); fctClose("idModalStopAlert")`);
const frozen = await run('[gGameDuration, gDecisionTimer, gCurrentPlayerTimer, gVotingPlayer]');
await run(`gClockSample -= 600000; gTurnSample -= 600000; fctOneSecond(); FctSelectVote(agendaFrames()[0]); FctKeypadInput(255)`);
assert.deepEqual(await run('[gGameDuration, gDecisionTimer, gCurrentPlayerTimer, gVotingPlayer]'), frozen);
await reload();
assert.match(await run('document.getElementById("idContinuePreview").textContent'), /Round 3.*Agenda Phase.*Seat 1.*Checkpoint/);
await run(start);
assert.equal(await run('gTablePaused && document.getElementById("idVotesTab").inert'), true);
assert.deepEqual(await run('[gGameDuration, gDecisionTimer, gCurrentPlayerTimer, gVotingPlayer]'), frozen);
await run(`toggleTablePause(); FctSelectVote(agendaFrames().at(-1)); FctKeypadInput(255); FctKeypadInput(255)`);
assert.equal(await run('gVotingPlayer'),1);
assert.equal(await run('gPlayerData[0][PLAYER_CLOCK]'), 11 + frozen[2]);
await run(`FctSelectVote(agendaFrames().at(-1)); FctKeypadInput(255); FctKeypadInput(255)`);
assert.equal(await run('gVotingPlayer'),255);
assert.equal(await run('document.getElementById("idTableActive").textContent'), '—');
await run(`document.getElementById("idAgendaNext").click();
    const importForm = document.getElementById("idAgendaRevealForm");
    document.querySelector('#idAgendaCardList input[value="custom"]').click();
    importForm.elements.card.value = "Recovered agenda";
    importForm.requestSubmit()`);
assert.deepEqual(await run('politicalAgendas()[0].ballots'),
    [{choice:null,votes:0},{choice:null,votes:0},{choice:'For',votes:3},{choice:'Against',votes:2}]);
assert.equal(await run('gPlayerData[2][PLAYER_INFLUENCE]'), 6);
assert.equal(await run('gAgendaVoting'), false);
console.log('delayed clock, pause checkpoint, single vote credit and legacy ballot import passed');
await run(`localStorage.setItem(SAVE_KEY, ${JSON.stringify(legacyMidVoteCheckpoint)})`);
await reload(); await run(start);
await run(`toggleTablePause();
    document.getElementById("idAgendaToolbarAction").click();
    const midVoteForm = document.getElementById("idAgendaRevealForm");
    midVoteForm.elements.search.value = "Mutiny";
    midVoteForm.elements.search.dispatchEvent(new Event("input"));
    document.querySelector("#idAgendaCardList input").click();
    midVoteForm.requestSubmit()`);
assert.deepEqual(await run('agendaInProgress().ballots'), [null,null,{choice:'For',votes:3},null]);
assert.equal(await run('tableActiveSeat()'), 3);
assert.equal(await run('gPlayerData[2][PLAYER_INFLUENCE]'), 6);
await reload(); await run(start);
assert.equal(await run('tableActiveSeat()'), 3);
assert.equal(await run('document.getElementById("idPoliticalAgenda").checkVisibility()'), true);
console.log('resumed legacy vote can attach an agenda before the remaining ballots');

await run(set(makeFixture(4,false)));
await run(start);
for (const [width,height] of [[360,800],[1366,768],[1920,1080]]) {
    await send('Emulation.setDeviceMetricsOverride', {width,height,deviceScaleFactor:1,mobile:false});
    await run('new Promise(requestAnimationFrame)');
    assert.equal(await run('document.documentElement.scrollWidth - document.documentElement.clientWidth'), 0);
    assert.equal(await run('getComputedStyle(document.querySelector(".clNavBar")).position'), 'sticky');
    assert.ok(await run('document.getElementById("idTableActive").textContent !== "—"'));
    assert.ok(await run('document.getElementById("idVP3").querySelector(".clPassed").checkVisibility()'));
    if (process.env.EC_LAYOUT_SCREENSHOTS) {
        const {data} = await send('Page.captureScreenshot', {format:'png'});
        await writeFile(process.env.EC_LAYOUT_SCREENSHOTS + '/' + width + '.png', Buffer.from(data, 'base64'));
    }
}
assert.equal(await run('document.querySelectorAll("#idVP0 button").length'), 1);
const scoringSeat = await run('tableActiveSeat()');
assert.equal(await run('document.getElementById("idTablePaused").checkVisibility()'), true);
assert.equal(await run('document.getElementById("idPausedActionNotice").checkVisibility()'), true);
await run(`toggleTablePause();
    tableRecords.objectives.push({id: 'amass-wealth', name: 'Amass Wealth', stage: 1});
    document.getElementById("idActionScore").click()`);
assert.equal(await run('document.getElementById("idTablePaused").checkVisibility()'), false);
assert.equal(await run('document.getElementById("idPausedActionNotice").checkVisibility()'), false);
assert.equal(await run('document.getElementById("idPhaseScoreDialog").matches(":modal")'), true);
assert.equal(await run('document.getElementById("idPhaseScoreSeat").checkVisibility()'), false);
assert.equal(await run('document.getElementById("idActionScore").textContent'), 'Score VP');
assert.equal(await run('document.getElementById("idPauseTable").textContent'), 'Pause');
assert.equal(await run('document.querySelector("#idVPMeter .clVPFactionName")'), null);
assert.equal(await run('document.getElementById("idPhaseScoreFaction").textContent'), await run('getPlayerFaction(tableActiveSeat(), FACTION_NAME)'));
assert.match(await run('getComputedStyle(document.getElementById("idPhaseScoreDialog")).backgroundImage'), /frame\.png/);
for (const source of ['Custodians token', 'Imperial — Mecatol Rex']) {
    assert.ok(await run(`[...document.getElementById("idPhaseScoreForm").elements.objective.options]
        .some(option => option.value === ${JSON.stringify('named:' + source)})`));
}
const actionSources = await run(`[...document.querySelectorAll('#idPhaseScoreForm optgroup')].map(group => [group.label, group.children.length])`);
assert.deepEqual(actionSources.slice(0, 2), [['Secret objectives', 12], ['Public objectives via Imperial or an equivalent effect', 1]]);
assert.ok(actionSources.some(([name]) => name === 'Promissory note'));
assert.ok(actionSources.some(([name]) => name === 'Relics'));
for (const query of ['adapt new', 'drive the debate', 'imperial rider', 'mutiny', 'seed of an empire']) {
    await run(`document.getElementById('idPhaseScoreForm').elements.search.value = ${JSON.stringify(query)}; renderPhaseScoreOptions()`);
    assert.equal(await run('document.querySelector("#idPhaseScoreForm [name=objective] option").textContent'), 'No matching VP sources');
}
await run(`{
    const form = document.getElementById('idPhaseScoreForm');
    form.elements.search.value = 'amass';
    renderPhaseScoreOptions();
    form.elements.objective.value = 'objective:amass-wealth';
    form.requestSubmit();
}`);
assert.equal(await run('document.getElementById("idPhaseScoreDialog").open'), false);
assert.equal(await run('tableRecords.scores.at(-1).phase'), 3);
assert.equal(await run('tableRecords.scores.at(-1).seat'), scoringSeat);
assert.equal(await run(`document.querySelector("#idVP${scoringSeat} .clVPCount").textContent`), '01');
await run(`document.querySelector("#idVP${scoringSeat} .clVPCount").click()`);
assert.equal(await run('document.activeElement.id'), 'idScoreHistoryTitle');
assert.match(await run('document.getElementById("idScoreHistory").textContent'), /Amass Wealth.*1 VP/);
assert.equal(await run('getComputedStyle(document.getElementById("idTracking")).position'), 'fixed');
await send('Input.dispatchKeyEvent', {type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
await send('Input.dispatchKeyEvent', {type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
assert.equal(await run('document.getElementById("idTracking").checkVisibility()'), false);
await run(`document.getElementById("idActionScore").click();
    const actionScoreForm = document.getElementById('idPhaseScoreForm');
    actionScoreForm.elements.search.value = 'martyr';
    renderPhaseScoreOptions();
    actionScoreForm.elements.objective.value = 'secret-1';
    actionScoreForm.requestSubmit()`);
assert.equal(await run('tableRecords.scores.at(-1).name'), 'Become a Martyr');
assert.equal(await run('tableRecords.scores.at(-1).seat'), scoringSeat);
assert.equal(await run(`document.querySelector("#idVP${scoringSeat} .clVPCount").textContent`), '02');
await run('toggleTablePause()');
await run(`document.querySelector("[data-table-label=laws]").focus()`);
assert.equal(await run(`getComputedStyle(document.activeElement).outlineStyle`), 'solid');
await send('Input.dispatchKeyEvent', {type:'keyDown',key:'Enter',code:'Enter',text:'\r',windowsVirtualKeyCode:13});
await send('Input.dispatchKeyEvent', {type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
assert.ok(await run('document.getElementById("idLawReference").open && document.querySelector("#idLawReference li") !== null'));
await run(`document.getElementById("idLawReference").close()`);
for (const [lang, label] of [['_fr','Reprendre'],['_de','Fortsetzen'],['_ru','Продолжить'],['_sp','Reanudar'],['_cn','继续'],['_pl','Wznów']]) {
    await run(`fctSwitchLang(${JSON.stringify(lang)})`);
    assert.equal(await run('document.getElementById("idPauseTable").textContent'), label);
}
console.log('phone, laptop and TV layouts, score controls, history focus and law reference passed');
for (const [phase, button, source, omitted] of [
    [4, '#idStatusTab .clPhaseScoreButton', 'The Crown of Emphidia (relic)', 'Custodians token'],
    [5, '#idAgendaTab .clPhaseScoreButton', 'Mutiny', 'The Crown of Emphidia (relic)'],
]) {
    await run(set(makeFixture(4,false,phase))); await reload(); await run(start);
    await run(`toggleTablePause(); document.querySelector(${JSON.stringify(button)}).click()`);
    assert.equal(await run('document.getElementById("idPhaseScoreSeat").checkVisibility()'), true);
    assert.equal(await run('document.getElementById("idPhaseScoreForm").elements.seat.value'), '');
    assert.equal(await run('document.querySelectorAll("#idPhaseScoreFactions input[type=radio]").length'), 4);
    assert.equal(await run('document.querySelector("#idPhaseScoreFactions label:nth-child(3) img").getAttribute("src")'), await run('getPlayerFaction(2, FACTION_ICON)'));
    await send('Emulation.setDeviceMetricsOverride', {width:360,height:800,deviceScaleFactor:1,mobile:false});
    assert.equal(await run('document.getElementById("idPhaseScoreDialog").scrollWidth - document.getElementById("idPhaseScoreDialog").clientWidth'), 0);
    await run(`document.querySelector('#idPhaseScoreFactions label:nth-child(3)').click()`);
    assert.equal(await run('document.querySelector("#idPhaseScoreFactions input:checked").value'), '2');
    const available = await run(`[...document.getElementById('idPhaseScoreForm').elements.objective.options].map(item => item.value)`);
    assert.ok(available.includes('named:' + source));
    assert.ok(!available.includes('named:' + omitted));
    assert.equal(available.includes('named:Imperial Rider'), phase === 5);
    await run(`{
        const fields = document.getElementById('idPhaseScoreForm').elements;
        fields.objective.value = ${JSON.stringify('named:' + source)};
        selectPhaseScoreSource();
        document.getElementById('idPhaseScoreForm').requestSubmit();
    }`);
    assert.equal(await run('tableRecords.scores.at(-1).seat'), 2);
    assert.equal(await run('tableRecords.scores.at(-1).phase'), phase);
    assert.equal(await run('tableRecords.scores.at(-1).name'), source);
    assert.equal(await run('trackedScoreTotal(2)'), 1);
}
await run(`document.querySelector('#idAgendaTab .clPhaseScoreButton').click();
    const phaseScoreForm = document.getElementById('idPhaseScoreForm');
    document.querySelector('#idPhaseScoreFactions label:nth-child(3)').click();
    phaseScoreForm.elements.objective.value = 'named:Mutiny';
    selectPhaseScoreSource();
    phaseScoreForm.elements.points.value = '-1';
    phaseScoreForm.requestSubmit()`);
assert.equal(await run('trackedScoreTotal(2)'), 0);
assert.equal(await run('tableRecords.scores.at(-1).points'), -1);
console.log('phase-specific VP sources, faction selection outside Action, and VP losses passed');
const failCheckpointWrites = () => run(`window.writeCheckpoint = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
        if (key === SAVE_KEY) throw Error("Simulated write failure");
        return writeCheckpoint.call(this, key, value);
    }`);
const statusFixture = `(() => {
    const fields = ${makeFixture(4,false,4)};
    fields.statusStep = '0';
    fields.VP0 = '01';
    fields.records = JSON.stringify({
        objectives: [{name: 'Sway the Council', stage: 1}],
        scores: [{seat: 0, name: 'Sway the Council', points: 1, objective: 0, round: 2}],
        reveals: []
    });
    return fields;
})()`;
await run(set(statusFixture));
await reload(); await run(start);
await run('toggleTablePause()');
assert.equal(await run('tableRecords.scores[0].objective'), 'sway-the-council');
assert.equal(await run('document.getElementById("idRevealPrompt").hidden'), true);
assert.equal(await run('document.getElementById("idTracking").checkVisibility()'), false);
await run(`document.querySelector('#status-objective-sway-the-council .clObjectiveClaimButton').click()`);
assert.equal(await run('document.getElementById("idObjectiveClaimDialog").matches(":modal")'), true);
assert.deepEqual(await run(`[...document.querySelectorAll('#idObjectiveClaimFactions button')].map(option => option.dataset.seat)`), ['1', '2', '3']);
await run(`document.querySelector('#idObjectiveClaimFactions [data-seat="1"]').click()`);
assert.equal(await run('document.getElementById("idObjectiveClaimDialog").open'), false);
assert.equal(await run('trackedScoreTotal(1)'), 1);
assert.equal(await run(`document.querySelector('#status-objective-sway-the-council [data-seat="1"] img').getAttribute('src')`), await run('getPlayerFaction(1, FACTION_ICON)'));
await run(`document.querySelector('#status-objective-sway-the-council [data-seat="1"]').click()`);
assert.equal(await run('trackedScoreTotal(1)'), 0);
assert.equal(await run(`document.querySelector('#status-objective-sway-the-council [data-seat="1"]')`), null);
await run(`document.querySelector('#status-objective-sway-the-council .clObjectiveClaimButton').click();
    document.querySelector('#idObjectiveClaimFactions [data-seat="1"]').click()`);
assert.equal(await run('tableRecords.scores[1].objective'), 'sway-the-council');
assert.equal(await run('document.getElementById("idTracking").checkVisibility()'), false);
const visibleClaims = () => run(`({
    totals: [...document.querySelectorAll('#idVPMeter .clVPCount')].slice(0,3).map(button => button.textContent),
    seats: [...document.querySelectorAll('#status-objective-sway-the-council [data-seat]')].map(button => button.dataset.seat)
})`);
assert.deepEqual(await visibleClaims(), {totals: ['01','01','00'], seats: ['0','1']});
await run('openTableRecords()');
await run(`(() => {
    const form = document.getElementById('idRecordScore');
    form.elements.seat.value = '1';
    form.elements.sourceType.value = 'objective:sway-the-council';
    selectScoreSource();
    form.requestSubmit();
})()`);
assert.equal(await run('tableRecords.scores.length'), 2);
assert.match(await run('document.getElementById("idTrackingMessage").textContent'), /already scored/);
assert.equal(await run(`document.querySelector("#idPublicObjectives li").textContent.includes(
    getPlayerFaction(0, FACTION_NAME) + ", " + getPlayerFaction(1, FACTION_NAME))`), true);
await run(`document.querySelector('#idScoreHistory li:nth-child(2) button').click();
    document.querySelector('#idRecordScore [name=seat]').value = '2';
    document.getElementById('idRecordScore').requestSubmit()`);
assert.deepEqual(await run('[0,1,2].map(trackedScoreTotal)'), [1,0,1]);
assert.deepEqual(await visibleClaims(), {totals: ['01','00','01'], seats: ['0','2']});
await reload(); await run(start);
assert.deepEqual(await visibleClaims(), {totals: ['01','00','01'], seats: ['0','2']});
await run('toggleTablePause(); openTableRecords()');
assert.equal(await run(`document.querySelector("#idPublicObjectives li").textContent.includes(
    getPlayerFaction(0, FACTION_NAME) + ", " + getPlayerFaction(2, FACTION_NAME))`), true);
await run(`document.querySelector('#idScoreHistory li:nth-child(2) button:last-child').click()`);
assert.deepEqual(await visibleClaims(), {totals: ['01','00','00'], seats: ['0']});
await run(`const form = document.getElementById('idRecordScore');
    form.elements.seat.value = '2';
    form.elements.sourceType.value = 'named:Styx — A Song Like Marrow';
    selectScoreSource();
    form.requestSubmit();`);
assert.equal(await run('trackedScoreTotal(2)'), 1);
assert.equal(await run(`document.querySelector("#idPublicObjectives li").textContent.includes(
    getPlayerFaction(2, FACTION_NAME))`), false);
assert.match(await run('document.getElementById("idScoreHistory").textContent'), /Seat 3.*Styx.*Round 3.*Status.*1 VP/);
assert.match(await run('document.getElementById("idStatusObjectives").textContent'), /Stage I.*Sway the Council.*1 VP/);
assert.equal(await run('document.querySelector("#idStatus1 .clFactionStatus")'), null);
assert.equal(await run('getComputedStyle(document.querySelector(".clStatusObjectives")).backgroundColor'), 'rgba(0, 0, 0, 0)');
assert.equal(await run('getComputedStyle(document.querySelector(".clObjectiveCards")).display'), 'grid');
assert.equal(await run('document.querySelector(".clObjectiveCards li strong").textContent'), 'Sway the Council');
assert.equal(await run('document.querySelector(".clObjectiveCards li").lastElementChild.textContent'), '1 VP');
assert.match(await run('document.querySelector(".clObjectiveCardClaims button").ariaLabel'), /Remove .+’s claim on Sway the Council/);
await run('closeTableRecords(); document.getElementById("idChooseStatusObjective").click()');
assert.equal(await run('tableRecords.revealRequested'), 3);
assert.equal(await run('document.querySelector("#idStatusObjectiveEntry #idRecordObjective").checkVisibility()'), true);
assert.equal(await run('document.getElementById("idObjectiveRevealDialog").matches(":modal")'), true);
assert.equal(await run('document.querySelector("#idStatusObjectiveEntry select[name=catalog]").size'), 8);
assert.equal(await run('document.activeElement.name'), 'search');
assert.equal(await run('document.getElementById("idRecordObjective").elements.filter.value'), '1');
await send('Emulation.setDeviceMetricsOverride', {width:360,height:800,deviceScaleFactor:1,mobile:false});
assert.equal(await run('document.documentElement.scrollWidth - document.documentElement.clientWidth'), 0);
await reload(); await run(start);
assert.equal(await run('document.getElementById("idObjectiveRevealDialog").open'), false);
assert.equal(await run('tableRecords.revealRequested'), 3);
await run(`toggleTablePause(); document.getElementById('idChooseStatusObjective').click();
    pickPublicSecret();`);
assert.equal(await run('document.querySelector("#idObjectiveRevealDialog #idModalObj").checkVisibility()'), true);
await run(`document.querySelector('#idModalObj button').click();
    const objectiveForm = document.getElementById('idRecordObjective');
    objectiveForm.elements.search.value = 'golden';
    objectiveForm.elements.filter.value = '1';
    renderObjectiveCatalog();`);
assert.deepEqual(await run('[...objectiveForm.elements.catalog.options].map(option => option.value)'), ['']);
await failCheckpointWrites();
await run(`objectiveForm.elements.filter.value = '2'; renderObjectiveCatalog();
    objectiveForm.elements.catalog.value = 'found-a-golden-age'; selectObjective(); objectiveForm.requestSubmit()`);
assert.deepEqual(await run('[tableRecords.objectives.length, tableRecords.reveals, tableRecords.revealRequested]'), [1, [], 3]);
assert.equal(await run('document.getElementById("idObjectiveRevealDialog").open'), true);
assert.match(await run('document.getElementById("idObjectiveMessage").textContent'), /could not be saved/);
await run('Storage.prototype.setItem = writeCheckpoint; objectiveForm.requestSubmit()');
assert.equal(await run('tableRecords.objectives.at(-1).id'), 'found-a-golden-age');
assert.match(await run('document.getElementById("idStatusObjectives").textContent'), /Stage II.*Found a Golden Age.*2 VP/);
assert.equal(await run('document.getElementById("idPhaseObjectives").checkVisibility()'), false);
for (const tab of ['idTurnOrderTab', 'idAgendaTab', 'idVotesTab']) {
    await run(`openTab("noButton", ${JSON.stringify(tab)})`);
    assert.equal(await run('document.getElementById("idPhaseObjectives").checkVisibility()'), true);
    assert.match(await run('document.getElementById("idPhaseObjectiveList").textContent'),
        /Stage I.*Sway the Council.*1 VP.*Stage II.*Found a Golden Age.*2 VP/);
    assert.equal(await run('document.querySelector("#idPhaseObjectiveList img").alt'),
        await run('getPlayerFaction(0, FACTION_NAME)'));
}
await run(`openTableRecords(); document.querySelector('[aria-label="Retire Sway the Council"]').click()`);
assert.doesNotMatch(await run('document.getElementById("idPhaseObjectiveList").textContent'), /Sway the Council/);
await run(`document.querySelector('[aria-label="Restore Sway the Council"]').click(); closeTableRecords()`);
assert.match(await run('document.getElementById("idPhaseObjectiveList").textContent'), /Sway the Council/);
await run('openTab("noButton", "idStatusTab")');
assert.equal(await run('document.getElementById("idChooseStatusObjective").hidden'), true);
assert.equal(await run('document.getElementById("idObjectiveRevealDialog").open'), false);
assert.deepEqual(await run('tableRecords.reveals'), [3]);
await reload(); await run(start);
assert.equal(await run('document.getElementById("idRevealPrompt").hidden'), true);
await run('toggleTablePause(); fctStatusNext()');
assert.equal(await run('gStatusStep'), 1);

await run(set(statusFixture)); await reload(); await run(start);
await run('toggleTablePause(); document.getElementById("idStatusNext").click()');
await send('Input.dispatchKeyEvent', {type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
await send('Input.dispatchKeyEvent', {type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
assert.equal(await run('document.getElementById("idObjectiveRevealDialog").open'), false);
assert.deepEqual(await run('tableRecords.reveals'), []);
await failCheckpointWrites();
await run('document.getElementById("idChooseStatusObjective").click(); document.querySelector("#idRevealPrompt button").click()');
assert.deepEqual(await run('[tableRecords.reveals, document.getElementById("idObjectiveRevealDialog").open]'), [[], true]);
await run('Storage.prototype.setItem = writeCheckpoint; document.querySelector("#idRevealPrompt button").click()');
await reload(); await run(start);
await run('toggleTablePause(); fctStatusNext()');
assert.equal(await run('gStatusStep'), 1);
assert.deepEqual(await run('tableRecords.reveals'), [3]);
assert.equal(await run('tableRecords.objectives.length'), 1);
console.log('score attribution, claim correction and removal, catalog filters, and status reveal recovery passed');
const stageFixture = `(() => {
    const fields = ${statusFixture};
    const records = JSON.parse(fields.records);
    records.objectives.push(
        {name: 'Amass Wealth', stage: 1, deckStage: 1},
        {name: 'Build Defenses', stage: 1, deckStage: 1},
        {name: 'Raise a Fleet', stage: 1, deckStage: 1, retired: true},
        {name: 'Liberate Ordinian', stage: 1},
        {name: 'Make History', stage: 1, deckStage: 0}
    );
    fields.records = JSON.stringify(records);
    return fields;
})()`;
await run(set(stageFixture)); await reload(); await run(start);
await run(`toggleTablePause(); document.getElementById('idChooseStatusObjective').click()`);
assert.equal(await run('document.getElementById("idRecordObjective").elements.filter.value'), '1');
await run(`{
    const form = document.getElementById('idRecordObjective');
    form.elements.catalog.value = 'explore-deep-space';
    selectObjective();
    form.requestSubmit();
    gTurnCounter++;
    fctStatusPhase();
}`);
await reload(); await run(start);
await run(`toggleTablePause(); document.getElementById('idChooseStatusObjective').click()`);
assert.equal(await run('document.getElementById("idRecordObjective").elements.filter.value'), '2');
assert.ok(await run('[...document.getElementById("idRecordObjective").elements.catalog.options].some(option => option.value === "found-a-golden-age")'));
console.log('reveal filter switches stages after five deck objectives and excludes extra cards');
await run('localStorage.clear()'); await reload();
await run(`gSetupNbPlayer = 3;
    for (let seat = 0; seat < gSetupNbPlayer; seat++) {
        gPlayerData[seat][PLAYER_FACTION] = [1, 0, 2][seat];
        gPlayerData[seat][PLAYER_COLOR] = seat;
    }
    gActivePhase = PHASE_INIT;
    fctCloseOptions();
    document.querySelector('#idGetReadyScreen button').click();
    document.querySelector('#idRecordObjective [name=card]').value = 'Starting custom objective';
    document.getElementById('idRecordObjective').requestSubmit()`);
assert.equal(await run('document.getElementById("idTracking").checkVisibility()'), true);
assert.equal(await run('document.getElementById("idSaveError").hidden'), true);
await reload(); await run(start);
assert.equal(await run('document.getElementById("idStartTurn1").checkVisibility()'), true);
assert.equal(await run('tableRecords.objectives[0].name'), 'Starting custom objective');
const galaxyCheckpoint = await run('localStorage.getItem(SAVE_KEY)');
assert.equal(await run('document.getElementById("idSetSpeaker").style.display'), 'block');
await run(`toggleTablePause();
    [...document.querySelectorAll('#idSpeakerPlayers .classPlayerFrame')]
        .find(frame => frame.textContent.trim() === 'Arborec').click();
    document.querySelector('#idGetReadyScreen button').click();
    document.querySelector('#idRecordObjective [name=card]').value = 'Second starting objective';
    document.getElementById('idRecordObjective').requestSubmit()`);
assert.equal(await run('gSpeakerPlayerIdx'), 1);
await reload(); await run(start);
await run(`toggleTablePause(); document.getElementById('idStartTurn1').click()`);
assert.equal(await run('gActivePlayer'), 1);
assert.equal(await run('gSpeakerPlayerIdx'), 1);
assert.equal(await run('document.getElementById("idSetSpeaker").style.display'), 'none');
await run(`openTableRecords();
    pickScoredSecret();
    document.querySelector('#idObjList [data-secret="secret-1"]').click();
    pickPublicSecret();
    document.querySelector('#idObjList [data-secret="secret-2"]').click();
    fctSaveGame();
    closeTableRecords();
    openTableRecords()`);
assert.deepEqual(await run(`[document.getElementById('idPickedSecret').textContent,
    document.getElementById('idRecordObjective').elements.card.value]`), ['', '']);
assert.doesNotMatch(await run('localStorage.getItem(SAVE_KEY)'), /secret-[12]/);
await run(`const scoreForm = document.getElementById('idRecordScore');
    scoreForm.elements.sourceType.value = 'secret'; selectScoreSource();
    document.getElementById('idPickScoreSecret').click();
    document.querySelector('#idObjList [data-secret="secret-0"]').click()`);
assert.equal(await run('tableRecords.scores.length'), 0);
assert.equal(await run('document.getElementById("idPickedSecret").textContent'), 'Adapt New Strategies');
await run('scoreForm.requestSubmit()');
assert.equal(await run('tableRecords.scores[0].name'), 'Adapt New Strategies');
assert.equal(await run('tableRecords.objectives.length'), 2);
await run(`pickPublicSecret(); document.querySelector('#idObjList [data-secret="secret-0"]').click();
    document.getElementById('idRecordObjective').requestSubmit()`);
assert.equal(await run('tableRecords.objectives.at(-1).stage'), 0);
await run(`scoreForm.elements.sourceType.value = 'objective:public-secret-0';
    selectScoreSource();
    scoreForm.requestSubmit()`);
assert.match(await run('document.getElementById("idTrackingMessage").textContent'), /already scored/);
assert.equal(await run('tableRecords.scores.length'), 1);
assert.equal(await run('trackedScoreTotal(0)'), 1);
assert.match(await run('document.getElementById("idPublicObjectives").textContent'), /Secrets made public.*Adapt New Strategies.*1 VP/);
await send('Emulation.setDeviceMetricsOverride', {width:360,height:800,deviceScaleFactor:1,mobile:false});
await run(`openTableRecords(); new Promise(requestAnimationFrame)`);
assert.equal(await run('document.documentElement.scrollWidth - document.documentElement.clientWidth'), 0);
assert.equal(await run('document.getElementById("idSaveError").hidden'), true);
console.log('starting objectives, shared secret picker, secret promotion, and open tracker on phone passed');
await run(`localStorage.setItem(SAVE_KEY, ${JSON.stringify(galaxyCheckpoint)})`);
await reload(); await run(start);
await run(`toggleTablePause(); fctClose('idSetSpeaker'); document.getElementById('idStartTurn1').click()`);
assert.equal(await run('document.getElementById("idSetSpeaker").style.display'), 'block');
console.log('first-round strategy draft keeps the setup speaker and prompts when no speaker is chosen');
await run(set(makeFixture(4,false,5)));
await reload(); await run(start);
assert.deepEqual(await run(`(() => {
    const button = document.getElementById("idAgendaToolbarAction");
    return [button.textContent, button.checkVisibility(), button.disabled];
})()`), ['Record drawn agenda', true, true]);
await run('document.getElementById("idPauseTable").click()');
const pickAgenda = card => run(`(() => {
    document.getElementById("idAgendaToolbarAction").click();
    const form = document.getElementById("idAgendaRevealForm");
    form.elements.search.value = ${JSON.stringify(card)};
    form.elements.search.dispatchEvent(new Event("input"));
    const row = [...document.querySelectorAll("#idAgendaCardList label")].find(label =>
        label.querySelector("span").textContent === ${JSON.stringify(card)});
    row.querySelector("input").click();
    return [document.getElementById("idCustomAgendaFields").hidden,
        document.getElementById("idAgendaCardSummary").textContent];
})()`);
const reveal = async card => {
    const [manualHidden, summary] = await pickAgenda(card);
    assert.equal(manualHidden, true);
    await run('document.getElementById("idAgendaRevealForm").requestSubmit()');
    return summary;
};
const ballot = (id, seat, choice, votes) => run(`(() => {
    openAgendaBallot(${id}, ${seat});
    const form = document.getElementById("idAgendaBallotForm");
    form.querySelector('input[name="choice"][value="${choice}"]').click();
    form.elements.votes.value = "${votes}";
    form.requestSubmit();
})()`);
const ruling = (id, outcome, effects = '') => run(`(() => {
    openAgendaRuling(${id});
    const form = document.getElementById("idAgendaRulingForm");
    const fields = form.elements;
    fields.outcome.value = "${outcome}";
    fields.outcome.dispatchEvent(new Event("change"));
    ${effects}
    form.requestSubmit();
})()`);
const playerCard = await pickAgenda("Political Censure");
assert.equal(playerCard[0], true);
assert.equal(playerCard[1], "Law · Elect player");
assert.deepEqual(await run(`["#idPoliticalAgenda", "#idAgendaCardList label:has(:checked)"]
    .map(selector => getComputedStyle(document.querySelector(selector)).backgroundColor)`),
['rgba(0, 0, 0, 0)', 'rgba(0, 0, 0, 0)']);
assert.equal(await run('document.querySelector("#idAgendaCardList input:checked").checkVisibility()'), true);
assert.equal(await run('document.documentElement.scrollWidth - document.documentElement.clientWidth'), 0);
await run('document.getElementById("idAgendaRevealDialog").close()');
const planetCard = await pickAgenda("Core Mining");
assert.match(planetCard[1], /Elect hazardous planet/);
assert.deepEqual(await run(`(() => {
    const options = catalogAgendaOutcomes("ElectPlanet", "hazardous");
    return [options.includes("Abyz"), options.includes("Jord"), options.includes("Abaddon")];
})()`), [true, false, false]);
await run('document.getElementById("idAgendaRevealDialog").close()');
assert.match(await reveal("Articles of War"), /Law · For \/ Against/);
assert.deepEqual(await run('politicalAgendas()[0].order'), [2,3,0,1]);
const beforeBallot = await run('[localStorage.getItem(SAVE_KEY), gPlayerData[2][PLAYER_INFLUENCE]]');
await failCheckpointWrites();
await ballot(1,2,0,4);
assert.deepEqual(await run('[localStorage.getItem(SAVE_KEY), gPlayerData[2][PLAYER_INFLUENCE]]'), beforeBallot);
assert.deepEqual(await run('[tableActiveSeat(), agendaInProgress().ballots[2]]'), [2, null]);
assert.match(await run('document.getElementById("idAgendaBallotForm").elements.message.value'), /could not be saved/);
await run('Storage.prototype.setItem = writeCheckpoint; document.getElementById("idAgendaBallotForm").requestSubmit()');
assert.equal(await run('tableActiveSeat()'), 3);
await ballot(1,3,-1,'');
assert.deepEqual(await run('politicalAgendas()[0].ballots'), [null,null,{choice:'For',votes:4},{choice:null,votes:0}]);
const votingCheckpoint = await run('localStorage.getItem(SAVE_KEY)');
await reload();
assert.match(await run('document.getElementById("idContinuePreview").textContent'), /Agenda Phase.*Seat 1/);
await run(start);
assert.equal(await run('tableActiveSeat()'), 0);
assert.equal(await run('document.getElementById("idAgendaToolbarAction").textContent'), 'View current agenda');
await run('document.getElementById("idAgendaToolbarAction").click()');
assert.equal(await run('document.getElementById("idPoliticalAgenda").checkVisibility()'), true);
assert.deepEqual(await run('[...agendaTotals(agendaInProgress())]'), [['For',4],['Against',0]]);
await run('toggleTablePause()');
await ballot(1,0,1,4);
await ballot(1,1,-1,'');
assert.equal(await run('tableActiveSeat() === undefined'),true);
assert.deepEqual(await run('tiedAgendaOutcomes(agendaInProgress())'), ['For','Against']);
await run('openAgendaRuling(1)');
assert.deepEqual(await run(`[document.getElementById("idConfirmRuling").disabled,
    document.getElementById("idRulingAdmin").open, document.getElementById("idRulingPoints").open]`), [true,false,false]);
await run('document.querySelector("#idSpeakerChoices button").click()');
assert.deepEqual(await run(`(() => {
    const fields = document.getElementById("idAgendaRulingForm").elements;
    return [fields.outcome.value, fields.tieBreak.checked, fields.enacted.checked,
        document.getElementById("idConfirmRuling").disabled];
})()`), ['0', true, true, false]);
assert.deepEqual(await run(`(() => {
    const style = getComputedStyle(document.getElementById("idAgendaRulingDialog"));
    return [style.backgroundImage, style.backgroundColor, style.color];
})()`), ['none', 'rgb(16, 26, 50)', 'rgb(255, 255, 255)']);
assert.equal(await run('document.getElementById("idAgendaRulingDialog").checkVisibility()'), true);
assert.equal(await run('document.documentElement.scrollWidth - document.documentElement.clientWidth'), 0);
await run('document.getElementById("idAgendaRulingDialog").close()');
const beforeRuling = await run('localStorage.getItem(SAVE_KEY)');
await failCheckpointWrites();
await ruling(1,0,'fields.tieBreak.checked=true; fields.enacted.checked=true; fields.vp2.value=1;');
assert.equal(await run('localStorage.getItem(SAVE_KEY)'), beforeRuling);
assert.equal(await run('trackedScoreTotal(2)'), 0);
assert.equal(await run('politicalAgendas()[0].ruling'), null);
assert.match(await run('document.getElementById("idAgendaRulingForm").elements.message.value'), /could not be saved/);
await run('Storage.prototype.setItem = writeCheckpoint; document.getElementById("idAgendaRulingForm").requestSubmit()');
assert.equal(await run('trackedScoreTotal(2)'), 1);
assert.equal(await run('activeAgendaLaws().get(1).ruling.tieBreak'), true);
assert.equal(await run('document.querySelector("#idActiveLawReminder ul").textContent'), 'Articles of War');
assert.equal(await run('document.getElementById("idActiveLawReminder").hidden'), false);
await run('renderActiveLawReminder(PHASE_ACTION)');
assert.equal(await run('document.getElementById("idActiveLawReminder").hidden'), false);
await ruling(1,0);
assert.equal(await run('tableRecords.scores.filter(score => score.agenda === 1).length'), 1);
assert.equal(await run('trackedScoreTotal(2)'), 1);
await ruling(1,0,'fields.vp2.value=2;');
assert.equal(await run('trackedScoreTotal(2)'), 2);
assert.match(await run('document.getElementById("idScoreHistory").textContent'), /Seat 3.*Articles of War.*Round 3.*Agenda.*2 VP/);
await ballot(1,2,0,5);
assert.match(await run('document.getElementById("idAgendaBallotForm").elements.message.value'), /tie-break/);
await run('document.getElementById("idAgendaBallotDialog").close()');

assert.match(await reveal("Judicial Abolishment"), /Directive · Elect law · Articles of War/);
assert.deepEqual(await run('politicalAgendas()[1].outcomes'), ['Articles of War']);
await ballot(2,2,0,3);
await ballot(2,2,0,5);
assert.equal(await run('agendaTotals(agendaInProgress()).get("Articles of War")'),5);
for (const seat of [3,0,1]) await ballot(2,seat,-1,'');
await run('openAgendaRuling(2)');
assert.deepEqual(await run(`(() => {
    const fields = document.getElementById("idAgendaRulingForm").elements;
    return [fields.outcome.value, fields.repeal.value, document.getElementById("idRulingAdmin").open];
})()`), ['0','1',false]);
await run(`document.getElementById("idRulingPoints").open = true;
    document.getElementById("idAgendaRulingForm").elements.vp2.value = -2;
    document.getElementById("idConfirmRuling").click()`);
assert.equal(await run('activeAgendaLaws().size'), 0);
assert.equal(await run('document.getElementById("idActiveLawReminder").hidden'), true);
assert.equal(await run('trackedScoreTotal(2)'), 0);
await ruling(1,0,'fields.enacted.checked=false;');
assert.match(await run('document.getElementById("idAgendaRulingForm").elements.message.value'), /later repeal/);
await run('document.getElementById("idAgendaRulingDialog").close()');
await ballot(2,2,0,6);
assert.equal(await run('agendaTotals(politicalAgendas()[1]).get("Articles of War")'), 6);
assert.equal(await run('trackedScoreTotal(2)'), 0);
assert.match(await reveal("Miscount Disclosed"), /No eligible targets recorded/);
assert.deepEqual(await run('agendaInProgress().outcomes'), []);
assert.equal(await run('tableActiveSeat() === undefined'), true);
await ruling(3,-1,'fields.note.value="Discarded on reveal";');
assert.deepEqual(await run('politicalAgendas().map(agenda => [agenda.round,agenda.reveal,agenda.ruling.outcome])'),
    [[3,1,'For'],[3,2,'Articles of War'],[3,3,null]]);
assert.notEqual(await run('localStorage.getItem(SAVE_KEY)'), votingCheckpoint);
await reload(); await run(start);
await run('openLawReference()');
assert.match(await run('document.getElementById("idPoliticalHistory").textContent'), /Round 3.*Speaker tie-break.*Repealed by Judicial Abolishment.*\+2 VP.*-2 VP.*Discarded on reveal/);
assert.match(await run('document.getElementById("idActiveLaws").textContent'), /No active laws/);
assert.doesNotMatch(await run(`document.querySelector('#idPoliticalHistory [data-agenda="3"]').textContent`), /Pending|Awaiting ballots/);
assert.equal(await run('trackedScoreTotal(2)'), 0);
assert.equal(await run('document.getElementById("idSaveError").hidden'), true);
console.log('agenda order, resume, abstention, tie-break, atomic VP retry, enactment, repeal, discard and corrections passed');
await run('document.getElementById("idLawReference").close(); document.getElementById("idPauseTable").click()');
await reveal("Political Censure");
await run('openAgendaBallot(4,2)');
assert.deepEqual(await run(`(() => {
    const form = document.getElementById("idAgendaBallotForm");
    const options = [...form.querySelectorAll(".clAgendaFactionGrid label")];
    return [options.map(row => row.textContent),
        options.filter(row => row.querySelector("img")).length,
        document.activeElement.name];
})()`), [[...await run('agendaFactions()'), 'Abstain'], 4, 'choice']);
assert.equal(await run('document.documentElement.scrollWidth - document.documentElement.clientWidth'), 0);
assert.deepEqual(await run(`(() => {
    const form = document.getElementById("idAgendaBallotForm");
    form.querySelector('[aria-label="Add one vote"]').click();
    const added = form.elements.votes.value;
    form.querySelector('[aria-label="Subtract one vote"]').click();
    form.querySelector('input[value="-1"]').click();
    return [added, form.elements.votes.value, form.elements.votes.matches(":disabled")];
})()`), ['1','0',true]);
await run('document.getElementById("idAgendaBallotDialog").close()');
await ballot(4,2,0,7);
await ballot(4,3,-1,'');
assert.deepEqual(await run(`(() => {
    const list = document.querySelector("#idPoliticalAgenda .clAgendaFactionTotals");
    return [list.querySelectorAll("img").length, list.querySelector("strong").textContent];
})()`), [4, '7 votes']);
await run('openAgendaBallot(4,2)');
assert.equal(await run('document.querySelector("#idAgendaBallotFactions input:checked").value'), '0');
await run('document.getElementById("idAgendaBallotDialog").close()');
await ballot(4,0,1,2);
await ballot(4,1,-1,'');
await run(`document.querySelector("#idPoliticalAgenda .clAgendaBoard button").click();
    document.getElementById("idAgendaRulingForm").elements.vp0.value = 1;
    document.getElementById("idConfirmRuling").click()`);
const elected = await run('agendaFaction(0)');
assert.equal(await run('activeAgendaLaws().get(4).ruling.outcome'), elected);
assert.ok(await run('document.getElementById("idActiveLawReminder").textContent.includes(agendaFaction(0))'));
await reload(); await run(start);
assert.equal(await run('activeAgendaLaws().get(4).ruling.outcome'), elected);
assert.equal(await run('trackedScoreTotal(0)'), 1);
await run(`toggleTablePause(); openLawReference();
    const historyEntry = document.querySelector('#idPoliticalHistory [data-agenda="4"]');
    historyEntry.open = true;
    historyEntry.lastElementChild.click();
    const correction = document.getElementById("idAgendaRulingForm").elements;
    correction.outcome.value = '1';
    correction.outcome.dispatchEvent(new Event('change'))`);
assert.equal(await run('document.getElementById("idRulingPoints").open'), true);
await run(`correction.vp0.value = '';
    correction.vp1.value = 1;
    document.getElementById("idConfirmRuling").click()`);
assert.deepEqual(await run('[trackedScoreTotal(0), trackedScoreTotal(1)]'), [0,1]);
assert.equal(await run('activeAgendaLaws().get(4).ruling.outcome'), await run('agendaFaction(1)'));
assert.ok(await run('document.getElementById("idActiveLaws").textContent.includes(agendaFaction(1))'));
await run(`document.querySelector('#idPoliticalHistory [data-agenda="4"] > button').click();
    correction.outcome.value = '-1';
    correction.outcome.dispatchEvent(new Event('change'))`);
assert.match(await run('document.getElementById("idRulingEffect").textContent'), /reverse its VP changes/);
assert.equal(await run('correction.vp1.matches(":disabled")'), true);
await run('document.getElementById("idConfirmRuling").click()');
assert.equal(await run('document.getElementById("idActiveLawReminder").hidden'), true);
await reload(); await run(start);
assert.deepEqual(await run('[activeAgendaLaws().size, trackedScoreTotal(1), politicalAgendas()[3].ruling.outcome]'), [0,0,null]);
assert.equal(await run('tableRecords.scores.some(score => score.agenda === 4)'), false);
console.log('faction election, persisted target, corrected ruling and discard reversal passed');
await run(`toggleTablePause();
    document.getElementById("idEndAgendaPhase").click();
    fctNewAgenda();
    document.getElementById("idAgendaToolbarAction").click();
    document.querySelector('#idAgendaCardList input[value="custom"]').click();
    const custom = document.getElementById("idAgendaRevealForm");
    custom.elements.card.value = "Council proposal";
    custom.elements.cardType.value = "Directive";
    custom.elements.mode.value = "ElectOther";
    custom.elements.mode.dispatchEvent(new Event("change"));
    custom.elements.outcomes.value = "Alpha\\nBeta";
    custom.requestSubmit()`);
await reload(); await run(start);
assert.deepEqual(await run(`(() => {
    const {round, reveal, type, outcomes} = agendaInProgress();
    return [round, reveal, type, outcomes];
})()`), [4, 1, "Directive", ["Alpha", "Beta"]]);
await run('openLawReference()');
assert.deepEqual(await run(`[...document.querySelectorAll("#idPoliticalHistory h4")].map(h => h.textContent)`),
    ['Round 4', 'Round 3']);
assert.match(await run('document.getElementById("idPoliticalHistory").textContent'), /Council proposal.*Articles of War/);
console.log('custom election targets, round numbering and prior history survived restart');
await run(set(makeFixture(4,false,5))); await reload(); await run(start);
await run(`(() => {
    const form = document.querySelector("#idModalOptions .clGameMapForm");
    form.elements.map.value = "{18} 27 65 106 83A-2 0";
    form.requestSubmit();
})()`);
assert.deepEqual(await run(`(() => {
    const planets = catalogAgendaOutcomes("ElectPlanet", "cultural");
    return ["Lazul Rex","Mirage","Primor","Lodor","Avernus"].map(name => planets.includes(name));
})()`), [true,true,true,false,false]);
assert.ok(await run('catalogAgendaOutcomes("ElectPlanet", "hazardous").includes("Avernus")'));
await run(`(() => {
    const form = document.querySelector("#idModalOptions .clGameMapForm");
    form.elements.map.value = "invalid";
    form.requestSubmit();
})()`);
assert.equal(await run('gameMapString'), "{18} 27 65 106 83A-2 0");
await reload(); await run(start);
assert.equal(await run('document.querySelector("#idStartScreen .clGameMapForm input").value'), "{18} 27 65 106 83A-2 0");
assert.ok(await run('!catalogAgendaOutcomes("ElectPlanet").includes("Lodor")'));
await run(`(() => {
    const form = document.querySelector("#idModalOptions .clGameMapForm");
    form.elements.map.value = "";
    form.requestSubmit();
})()`);
assert.ok(await run('catalogAgendaOutcomes("ElectPlanet").includes("Lodor")'));
console.log('TTS map import, late planets, trait filtering, invalid tile handling, restore and clear passed');
await reload();
await run('fctStartScreen("newgame")');
assert.equal(await run('document.getElementById("idMiltyLayout").hidden'), true);
for (const count of [4, 5]) {
    await run(`FctSetupNbPlayer(${count})`);
    assert.equal(await run('document.getElementById("idMiltyLayout").hidden'), false);
    assert.equal(await run('document.getElementById("idTable").style.backgroundImage'),
        `url("ti4/img/${count}p.png")`);
    await run('document.getElementById("idMiltyHyperlanes").click()');
    assert.equal(await run('document.getElementById("idMiltyDraftHelp").hidden'), false);
    assert.equal(await run('document.getElementById("idMiltyFirstSeat").textContent'), count === 4 ? 'top left' : 'right side');
    assert.equal(await run('document.getElementById("idTable").style.backgroundImage'),
        `url("ti4/img/${count}p-hyperlanes.png")`);
    assert.deepEqual(await run(`Array.from(document.querySelectorAll(".classSetPlayerFrame"))
        .filter(frame => getComputedStyle(frame).display !== "none")
        .map(frame => getComputedStyle(frame).gridArea)`),
        count === 4 ? ['right-home', 'left-home', 'right-away', 'left-away']
            : ['right-away', 'side-home', 'left-away', 'left-home', 'right-home']);
    for (const [width, height] of [[1280, 800], [390, 844]]) {
        await send('Emulation.setDeviceMetricsOverride', {width, height, deviceScaleFactor: 1, mobile: false});
        assert.deepEqual(await run(`(() => {
            const seats = [...document.querySelectorAll("#idGameTable .classSetPlayerFrame")]
                .filter(seat => seat.getClientRects().length);
            const bounds = Object.fromEntries(seats.map(seat =>
                [getComputedStyle(seat).gridArea, seat.getBoundingClientRect()]));
            const { "left-home": topLeft, "right-home": topRight, "left-away": bottomLeft,
                "right-away": bottomRight, "side-home": side } = bounds;
            const map = document.getElementById("idTable").getBoundingClientRect();
            return [
                seats.length,
                topLeft.right < topRight.left && bottomLeft.right < bottomRight.left,
                Math.max(topLeft.bottom, topRight.bottom) < map.top,
                map.bottom < Math.min(bottomLeft.top, bottomRight.top),
                !side || (side.left > map.right && side.top > map.top && side.bottom < map.bottom),
                seats.every(seat => {
                    seat.scrollIntoView({block: "center"});
                    const {x, y, width, height} = seat.getBoundingClientRect();
                    return document.elementFromPoint(x + width / 2, y + height / 2)
                        ?.closest(".classSetPlayerFrame") === seat;
                })
            ];
        })()`), [count, true, true, true, true, true], `${count} clickable seats at ${width}×${height}`);
    }
    await send('Emulation.clearDeviceMetricsOverride');
    await run('document.getElementById("idMiltyHyperlanes").click()');
}
await run('FctSetupNbPlayer(6)');
assert.equal(await run('document.getElementById("idMiltyLayout").hidden'), true);
assert.match(await run('document.getElementById("idTable").style.backgroundImage'), /\/6p\.png/);
assert.deepEqual(await run('parseGameMap("83A0 87A2 85A5 19 0")'),
    ['18', '83a', '87a', '85a', '19', '0']);
console.log('four- and five-player Milty layouts, seat positions and map token import passed');
assert.deepEqual(errors.filter(Boolean), []);
ws.close();
await fetch("http://127.0.0.1:" + port + "/json/close/" + target.id);
