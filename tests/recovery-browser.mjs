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
console.log('delayed clock, inactivity dismissal, pause checkpoint and single vote credit passed');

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
await run(`document.querySelector("#idVP0 button:last-child").click(); document.querySelector("#idVP0 .clVPCount").click()`);
assert.equal(await run('document.activeElement.id'), 'idScoreHistoryTitle');
assert.match(await run('document.getElementById("idScoreHistory").textContent'), /Score adjustment.*1 VP/);
await run(`document.querySelector("#idVP0 button:first-child").click()`);
assert.equal(await run('document.querySelector("#idVP0 .clVPCount").textContent'), '00');
await run(`document.querySelector("[data-table-label=laws]").focus()`);
assert.equal(await run(`getComputedStyle(document.activeElement).outlineStyle`), 'solid');
await send('Input.dispatchKeyEvent', {type:'keyDown',key:'Enter',code:'Enter',text:'\r',windowsVirtualKeyCode:13});
await send('Input.dispatchKeyEvent', {type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
assert.ok(await run('document.getElementById("idLawReference").open && document.querySelector("#idLawReference li") !== null'));
await run(`document.getElementById("idLawReference").close()`);
for (const [lang, label] of [['_fr','Reprendre'],['_de','Tisch fortsetzen'],['_ru','Продолжить'],['_sp','Reanudar mesa'],['_cn','继续游戏'],['_pl','Wznów grę']]) {
    await run(`fctSwitchLang(${JSON.stringify(lang)})`);
    assert.equal(await run('document.getElementById("idPauseTable").textContent'), label);
}
console.log('phone, laptop and TV layouts, score controls, history focus and law reference passed');
assert.deepEqual(errors.filter(Boolean), []);
ws.close();
await fetch("http://127.0.0.1:" + port + "/json/close/" + target.id);
