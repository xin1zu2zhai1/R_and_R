// Discoverable rooms, floor events, expanded loot and local run records.
const extraItemTypes = [
    {type:'weapon', name:'守護の短剣', attackBonus:3, symbol:'W'},
    {type:'weapon', name:'聖銀の槍', attackBonus:5, symbol:'W'},
    {type:'armor', name:'毒除けの外套', defenseBonus:3, symbol:'A'},
    {type:'armor', name:'守護の鎧', defenseBonus:4, symbol:'A'},
    {type:'consumable', name:'浄化薬', effect:'cleanse', symbol:'P'},
    {type:'consumable', name:'火炎瓶', effect:'bomb', value:8, symbol:'P'},
    {type:'consumable', name:'煙玉', effect:'smoke', symbol:'P'}
];
const allItemTypes = [...itemTypes, ...extraItemTypes];
const itemByName = name => allItemTypes.find(i => i.name === name);
function optionalLoot(floor) {
    if (floor < 3 || Math.random() >= 0.24) return itemTypes[sampleItemType(floor)];
    const pool = floor < 6 ? [0,2,4,5,6] : [1,3,4,5,6];
    return extraItemTypes[pool[Math.floor(Math.random()*pool.length)]];
}
function itemDescription(item) {
    if (item.type === 'heal') return `HP+${item.value}`;
    return {cleanse:'毒・麻痺・呪いを解除', bomb:`防御無視の${item.value}ダメージ`, smoke:'確実に逃走'}[item.effect] || '';
}
const midBossFloors = Object.freeze({4:7, 7:8, 9:9});
const midBossLoot = Object.freeze({7:'火炎瓶',8:'浄化薬',9:'煙玉'});
function isMidBoss(m) { return Boolean(midBossLoot[m.type]); }
const secretRewardNames=Object.freeze({3:'回復薬',4:'火炎瓶',5:'毒除けの外套',6:'上級回復薬',7:'聖銀の槍',8:'煙玉',9:'守護の鎧',10:'上級回復薬'});
const eventFloors = Object.freeze({2:'spring',4:'altar',6:'spring',8:'library',9:'altar'});
const floorEventDefs = Object.freeze({
    spring:{name:'癒しの泉', symbol:'F', description:'HPを回復（1回）'},
    altar:{name:'守護の祭壇', symbol:'T', description:'浄化薬を入手（1回）'},
    library:{name:'古代書庫', symbol:'L', description:'火炎瓶と煙玉を入手（1回）'}
});
const pointKey = p => `${p.x},${p.y}`;
function roomContains(r,p) {return p.x>=r.x&&p.x<r.x+r.width&&p.y>=r.y&&p.y<r.y+r.height;}

// The secret room is one of the existing 8/15 rooms. All associated passages
// are sealed except their endpoint in an ordinary room. Derive them instead
// of persisting an arbitrary list of tiles that a broken save could carve.
function secretGeometry(rooms, connections, roomIndex) {
    const room = rooms[roomIndex], sealed = new Map(), doors = [];
    const add = q => sealed.set(pointKey(q), {x:q.x,y:q.y});
    for (let y=room.y;y<room.y+room.height;y++) for (let x=room.x;x<room.x+room.width;x++) add({x,y});
    for (const c of connections) {
        if (c.from !== roomIndex && c.to !== roomIndex) continue;
        const cells = c.from === roomIndex ? [...c.cells].reverse() : c.cells;
        // Ordinary room endpoint at cells[0]; adjacent wall is the clue.
        doors.push({...cells[1]});
        cells.slice(1).forEach(add);
    }
    return {sealed:[...sealed.values()], doors};
}
function placeSecretRoom() {
    const s = gameState;
    s.secretRoom = null;
    if (s.currentFloor < 3) return;
    const candidates = s.rooms.map((r,i)=>i).slice(2);
    while (candidates.length) {
        const [i] = candidates.splice(Math.floor(Math.random()*candidates.length),1);
        const {sealed,doors} = secretGeometry(s.rooms,s.roomConnections,i);
        if (!doors.length || sealed.some(q=>s.grid[q.y][q.x]!=='empty')) continue;
        for (const q of sealed) s.grid[q.y][q.x]='wall';
        // Main map, including every non-secret room and the exit, stays connected.
        if (validatePath()) {
            s.secretRoom={roomIndex:i,opened:false,
                rewardName:secretRewardNames[s.currentFloor]};
            return;
        }
        for (const q of sealed) s.grid[q.y][q.x]='empty';
    }
}
function secretDoorAt(x,y) {
    const s=gameState;
    return s.secretRoom && !s.secretRoom.opened &&
        secretGeometry(s.rooms,s.roomConnections,s.secretRoom.roomIndex).doors.some(q=>q.x===x&&q.y===y);
}
function searchSecret() {
    const s=gameState;
    if(s.mode!=='explore'||s.player.hp<=0)return false;
    s.runStats.turns++;
    const secret=s.secretRoom;
    let opened=false;
    if(secret&&!secret.opened) {
        const {sealed,doors}=secretGeometry(s.rooms,s.roomConnections,secret.roomIndex);
        if(doors.some(q=>Math.abs(q.x-s.player.x)+Math.abs(q.y-s.player.y)===1)) {
            secret.opened=true;
            for(const q of sealed) {
                s.grid[q.y][q.x]='empty';
                // Forget stale observations; do not reveal unseen terrain.
                s.memoryMap[q.y][q.x]=null;
            }
            const room=s.rooms[secret.roomIndex];
            const reward={...itemByName(secret.rewardName),x:room.x,y:room.y,secretReward:true};
            s.items.push(reward); s.grid[reward.y][reward.x]='item';
            s.runStats.secrets++;
            addMessage('隠し通路を発見！ 奥の隠し部屋に宝がある。');
            opened=true;
        }
    }
    if(!opened)addMessage('周囲を調べたが、隠し通路は見つからなかった。');
    updateVisibility();moveMonsters();updateVisibility();renderGrid();
    return opened;
}
function placeFloorEvent() {
    const s=gameState; s.floorEvent=null;
    const kind=eventFloors[s.currentFloor];
    if(!kind)return;
    const candidates=reachableEmptyCells(true).filter(q=>pointKey(q)!==pointKey(s.entrance)&&
        !s.traps.some(t=>pointKey(q)===pointKey(t)));
    if(candidates.length)s.floorEvent={...candidates[Math.floor(Math.random()*candidates.length)],kind,used:false};
}
function triggerFloorEvent() {
    const s=gameState, event=s.floorEvent;
    if(!event||event.used||event.x!==s.player.x||event.y!==s.player.y)return false;
    if(event.kind==='spring') {
        const hp=Math.min(s.player.maxHp-s.player.hp,s.currentFloor<6?6:10);
        if(!hp){addMessage('癒しの泉：HP満タンのため、まだ利用していない。');return false;}
        s.player.hp+=hp;addMessage(`癒しの泉でHPが${hp}回復した！`);
    } else if(event.kind==='altar') {
        pickupItem(itemByName('浄化薬'));addMessage('守護の祭壇から浄化薬を得た！');
    } else if(event.kind==='library') {
        pickupItem(itemByName('火炎瓶'));pickupItem(itemByName('煙玉'));addMessage('古代書庫で道具を発見した！');
    } else return false;
    event.used=true; s.runStats.events++;updatePlayerStats();return true;
}

// Local records are separated from the resumable save. One best result per run.
const scoreKey = 'ruins-and-revenant.scores.v1';
const lastClearKey = 'ruins-and-revenant.last-clear.v1';
let runSerial = 0;
function newRunStats(partial=false) {
    const id=window.crypto?.randomUUID?.() || `${Date.now()}-${++runSerial}`;
    return {id,partial,turns:0,defeats:0,midBosses:0,secrets:0,events:0,consumables:0};
}
function calculateScore(stats,player) {
    return Math.max(0,1000+20*stats.defeats+100*stats.midBosses+60*stats.secrets+
        35*stats.events+25*player.level+5*player.hp-stats.turns);
}
function validScore(r) {
    return r&&typeof r.id==='string'&&r.id.length<=100&&
        ['score','turns','level','hp','defeats','midBosses','secrets','events','consumables'].every(k=>
            Number.isSafeInteger(r[k])&&r[k]>=0)&&typeof r.date==='string'&&Number.isFinite(Date.parse(r.date));
}
function readScores() {
    try {
        const raw=window.localStorage.getItem(scoreKey);
        if(!raw||raw.length>65536)return [];
        const scores=JSON.parse(raw);
        if(!Array.isArray(scores))return [];
        return scores.filter(validScore)
            .sort((a,b)=>b.score-a.score||a.turns-b.turns).slice(0,10);
    }catch{return [];}
}
function renderScores() {
    const el=document.getElementById('score-history');
    const scores=readScores();
    el.innerHTML='';
    try {
        const raw=window.localStorage.getItem(lastClearKey);
        const last=raw&&raw.length<=4096?JSON.parse(raw):null;
        if(validScore(last)){
            const row=document.createElement('div');
            row.textContent=`直近：${last.score}点　Lv${last.level}・${last.turns}ターン${last.partial?'（参考成績）':''}`;
            el.appendChild(row);
        }
    }catch{}
    if(!scores.length){
        const row=document.createElement('div');row.textContent='ランキング記録はまだありません。';el.appendChild(row);return;
    }
    scores.forEach((r,i)=>{
        const row=document.createElement('div');
        row.textContent=`${i+1}. ${r.score}点　Lv${r.level}・${r.turns}ターン・${r.date.slice(0,10)}`;
        el.appendChild(row);
    });
}
function recordClear() {
    const s=gameState,p=s.player,r=s.runStats;
    const result={...r,score:calculateScore(r,p),level:p.level,hp:p.hp,date:new Date().toISOString()};
    document.getElementById('win-score').textContent=`${result.score} 点`;
    document.getElementById('win-stats').textContent=`Lv${p.level}／残りHP ${p.hp}／${r.turns}ターン／撃破${r.defeats}（中ボス${r.midBosses}）／秘密${r.secrets}／イベント${r.events}／消耗品${r.consumables}`;
    const status=document.getElementById('score-status');
    try {
        window.localStorage.setItem(lastClearKey,JSON.stringify(result));
        if(r.partial) {
            status.textContent='旧セーブからの参考成績を記録しました（ランキング対象外）。';
            renderScores();return;
        }
        const scores=readScores(), previous=scores.find(x=>x.id===r.id);
        const best=!previous||result.score>previous.score||
            (result.score===previous.score&&result.turns<previous.turns)?result:previous;
        const updated=[...scores.filter(x=>x.id!==r.id),best]
            .sort((a,b)=>b.score-a.score||a.turns-b.turns).slice(0,10);
        window.localStorage.setItem(scoreKey,JSON.stringify(updated));
        status.textContent=updated.some(x=>x.id===r.id)?'クリア成績をこのブラウザに記録しました。':'直近の成績を保存しました（上位10件の対象外）。';
        renderScores();
    } catch {status.textContent='クリア成績を保存できませんでした。';}
}
