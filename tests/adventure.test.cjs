const assert=require('node:assert/strict');
const {test}=require('node:test');
const {createGame,key,findPath}=require('./game-test-harness.cjs');
const saveKey='ruins-and-revenant.save',scoreKey='ruins-and-revenant.scores.v1';
function floor(f,seed=3137){const g=createGame(seed);g.state.currentFloor=f;g.run('generateFloor()');return g;}
function json(g,expr){return JSON.parse(g.run(`JSON.stringify(${expr})`));}
function moveTo(g,point){
    const path=findPath(g.state.grid,g.state.player,point,new Set([key(g.state.stairs)]));
    assert(path);
    for(let i=1;i<path.length;i++)g.run(`movePlayer(${path[i].x-path[i-1].x},${path[i].y-path[i-1].y})`);
}
function isolate(g) {
    g.run(`moveMonsters=()=>{};for(const m of gameState.monsters){if(!m.isBoss)gameState.grid[m.y][m.x]='empty'};gameState.monsters=gameState.monsters.filter(m=>m.isBoss)`);
}
test('500 generated floors: hidden rooms are included in original counts, mid-bosses and events spawn without blocking exits',()=>{
    const g=createGame(701);
    let hidden=0,mid=0,events=0;
    for(let n=0;n<50;n++){
        g.run('initGame()');
        for(let f=1;f<=10;f++){
            g.state.currentFloor=f;if(f>1)g.run('generateFloor()');
            const s=g.state;
            assert.equal(s.rooms.length,f<=5?8:15);
            assert(findPath(s.grid,s.entrance,s.stairs));
            if(s.secretRoom){
                hidden++;
                assert(f>=3);assert(!s.secretRoom.opened);assert(s.secretRoom.roomIndex>=2);
                const {sealed,doors}=json(g,'secretGeometry(gameState.rooms,gameState.roomConnections,gameState.secretRoom.roomIndex)');
                assert(sealed.every(q=>s.grid[q.y][q.x]==='wall'));
                assert(doors.length>0);assert(doors.some(q=>[[1,0],[-1,0],[0,1],[0,-1]].some(([dx,dy])=>{
                    const next={x:q.x+dx,y:q.y+dy};
                    return s.grid[next.y]?.[next.x]!=='wall'&&findPath(s.grid,s.entrance,next,new Set([key(s.stairs)]));
                })));
            }
            if(s.floorEvent){events++;assert(!s.floorEvent.used);assert(findPath(s.grid,s.entrance,s.floorEvent,new Set([key(s.stairs)])));}
            const bosses=s.monsters.filter(m=>m.type>=7);
            if([4,7,9].includes(f)){assert.equal(bosses.length,1);mid++;assert(findPath(s.grid,s.entrance,s.stairs,new Set(bosses.map(key))));}
            else assert.equal(bosses.length,0);
            g.run('validateSave(makeSaveSnapshot())');
        }
    }
    assert.equal(hidden,400);assert.equal(mid,150);assert.equal(events,250);
});
test('Secret search requires adjacency, opens exactly once, preserves unknown memory and saves reward state',()=>{
    const g=floor(5);isolate(g);
    const s=g.state,secret=s.secretRoom;
    assert(secret&&!secret.opened);
    const {sealed,doors}=json(g,'secretGeometry(gameState.rooms,gameState.roomConnections,gameState.secretRoom.roomIndex)');
    // Move to a wall clue via real movement; creatures and traps are disabled for isolation.
    s.traps=[];s.floorEvent=null;
    const door=doors.find(d=>[[1,0],[-1,0],[0,1],[0,-1]].some(([dx,dy])=>s.grid[d.y+dy]?.[d.x+dx]!=='wall'&&findPath(s.grid,s.player,{x:d.x+dx,y:d.y+dy},new Set([key(s.stairs)]))));
    const adj=[[1,0],[-1,0],[0,1],[0,-1]].map(([dx,dy])=>({x:door.x+dx,y:door.y+dy})).find(q=>s.grid[q.y]?.[q.x]!=='wall'&&findPath(s.grid,s.player,q,new Set([key(s.stairs)])));
    moveTo(g,adj);assert.equal(s.memoryMap[door.y][door.x],'wall:crack');
    assert.equal(g.run('saveGame()'),true);const closed=g.storage.getItem(saveKey);
    let turns=s.runStats.turns;
    g.click('search-btn');
    assert(secret.opened);assert.equal(s.runStats.turns,turns+1);assert.equal(s.runStats.secrets,1);
    assert(sealed.every(q=>s.grid[q.y][q.x]!=='wall'));
    const item=s.items.find(i=>i.secretReward);
    assert(item);assert(findPath(s.grid,s.player,item));
    assert(sealed.every(q=>s.memoryMap[q.y][q.x]===null||s.memoryMap[q.y][q.x]!=='wall'));
    assert.equal(g.run('searchSecret()'),false);assert.equal(s.items.filter(i=>i.secretReward).length,1);
    assert.equal(g.run('saveGame()'),true);const opened=g.storage.getItem(saveKey);
    g.run('initGame();loadGame()');assert(g.state.secretRoom.opened);assert.equal(g.state.runStats.secrets,1);
    isolate(g);moveTo(g,g.state.items.find(i=>i.secretReward));
    assert(!g.state.items.some(i=>i.secretReward));assert(s.player.inventory.some(i=>i.name===item.name));
    assert(!s.player.inventory.some(i=>i.secretReward));assert.equal(g.run('saveGame()'),true);
    g.storage.setItem(saveKey,closed);assert.equal(g.run('loadGame()'),true);assert(!s.secretRoom.opened);
    g.storage.setItem(saveKey,opened);assert.equal(g.run('loadGame()'),true);assert(s.secretRoom.opened);
});
test('All three events activate exactly once; a full-HP spring remains unused',()=>{
    for(const [f,kind] of [[2,'spring'],[4,'altar'],[8,'library']]){
        const g=floor(f);isolate(g);const s=g.state,ev=s.floorEvent;
        assert.equal(ev.kind,kind);s.traps=[];
        if(kind==='spring'){
            moveTo(g,ev);assert(!ev.used);assert.equal(s.runStats.events,0);
            s.player.hp=10;
            const next=[[1,0],[-1,0],[0,1],[0,-1]].map(([dx,dy])=>({x:ev.x+dx,y:ev.y+dy})).find(q=>s.grid[q.y]?.[q.x]==='empty');
            moveTo(g,next);moveTo(g,ev);assert.equal(s.player.hp,16);
        }else{
            moveTo(g,ev);
            assert(s.player.inventory.some(i=>i.name===(kind==='altar'?'浄化薬':'火炎瓶')));
        }
        assert(ev.used);assert.equal(s.runStats.events,1);
        const count=s.player.inventory.length;
        assert.equal(g.run('triggerFloorEvent()'),false);assert.equal(s.player.inventory.length,count);
        assert.equal(g.run('saveGame()'),true);g.run('initGame();loadGame()');assert(g.state.floorEvent.used);
    }
});
function battle(items){
    const g=createGame(33);g.run(`gameState.player.inventory=${JSON.stringify(items)}.map(name=>({...itemByName(name)}));
        Math.random=()=>0;initBattle(gameState.monsters[0])`);return g;
}
test('Battle healing is capped, consumes one turn and a rapid repeat cannot spend a second potion',()=>{
    const g=battle(['回復薬','回復薬']);const s=g.state;
    assert.equal(g.run('useBattleItem(0)'),false);
    s.player.hp=6;g.run("setBattlePhase('ready')");
    const btn=g.document.getElementById('battle-items').children[1];assert(!btn.disabled);
    btn.click();assert.equal(s.player.hp,16);assert.equal(s.player.inventory.length,1);assert.equal(s.runStats.consumables,1);
    btn.click();assert.equal(s.player.inventory.length,1);assert.equal(s.runStats.turns,1);
    g.clock.advance(1000);assert.equal(s.battlePhase,'ready');assert.equal(s.player.hp,15);
});
test('Cleanse clears statuses after the normal poison tick; a fatal tick consumes no item',()=>{
    const g=battle(['浄化薬']);const s=g.state;
    Object.assign(s.combatTactics.statuses,{poison:2,paralysis:1,curse:2});
    g.run("setBattlePhase('ready');useBattleItem(0)");
    assert.equal(s.player.hp,18);assert.equal(s.player.inventory.length,0);
    assert.deepEqual(json(g,'gameState.combatTactics.statuses'),{poison:0,paralysis:0,curse:0});
    const other=battle(['浄化薬']);other.state.player.hp=1;other.state.combatTactics.statuses.poison=2;
    assert.equal(other.run('useBattleItem(0)'),false);assert.equal(other.state.player.inventory.length,1);
    other.clock.advance(3000);assert.equal(other.state.mode,'dead');
});
test('Bomb ignores defense and grants exactly one victory; smoke preserves enemy HP and clears battle',()=>{
    const g=battle(['火炎瓶','火炎瓶']);const s=g.state,m=s.currentMonster;
    m.hp=8;m.defense=999;
    g.run('useBattleItem(0);useBattleItem(0)');assert.equal(m.hp,0);
    g.clock.advance(2600);assert.equal(s.mode,'explore');assert.equal(s.runStats.defeats,1);assert.equal(s.player.inventory.length,1);
    const smoke=battle(['煙玉']);const enemy=smoke.state.currentMonster;enemy.hp=3;
    smoke.run('Math.random=()=>.99;useBattleItem(0)');smoke.clock.advance(1000);
    assert.equal(smoke.state.mode,'explore');assert.equal(enemy.hp,3);assert.equal(smoke.state.combatTactics,null);
});
test('New armor and weapons have real tactical effects with the same canonical base stats',()=>{
    const g=battle([]),s=g.state;
    g.run("gameState.player.equipment.weapon=itemByName('守護の短剣');gameState.combatTactics.riposte=true");
    assert.equal(g.run('weaponHitChance()'),.95);assert.equal(g.run('riposteBonus()'),7);
    g.run("gameState.player.equipment.weapon=itemByName('聖銀の槍');gameState.currentMonster.type=7");
    assert.equal(g.run('weaponAttackDamage(gameState.currentMonster,false)'),Math.max(1,s.player.attack-s.currentMonster.defense)+3+5);
    g.run("gameState.player.equipment.armor=itemByName('毒除けの外套');inflictStatus('poison',2)");
    assert.equal(s.combatTactics.statuses.poison,0);
    g.run("gameState.player.equipment.armor=itemByName('守護の鎧');gameState.currentMonster.attack=8;gameState.combatTactics.turn=2;setBattlePhase('ready');playerAttack()");
    g.clock.advance(1300);assert.equal(s.player.hp,13);
});
test('Mid-boss special patterns and rewards are distinct, stationary, and never unlock the crown',()=>{
    for(const [f,type] of [[4,7],[7,8],[9,9]]){
        const g=floor(f);const s=g.state,m=s.monsters.find(m=>m.type===type);
        assert(m&&!m.isBoss);assert.equal(g.run(`planEnemyAction(gameState.monsters.find(m=>m.type===${type}),3).special`),true);
        const pos=key(m);g.run('Math.random=()=>0;moveMonsters()');assert.equal(key(m),pos);
        if(s.mode==='battle')g.run('finishBattle()');
        g.run(`initBattle(gameState.monsters.find(m=>m.type===${type}));gameState.currentMonster.hp=1;gameState.currentMonster.defense=0;playerAttack()`);
        g.clock.advance(2600);assert.equal(s.runStats.midBosses,1);assert.equal(s.bossDefeated,false);
        assert(s.player.inventory.some(i=>i.name===g.run(`midBossLoot[${type}]`)));
    }
});
test('Clear records include counters and are unique per saved run; retry creates a new id',()=>{
    const g=floor(10);const s=g.state;
    g.run(`const boss=gameState.monsters.find(m=>m.isBoss);gameState.grid[boss.y][boss.x]='empty';
       gameState.monsters=gameState.monsters.filter(m=>!m.isBoss);gameState.bossDefeated=true;
       gameState.runStats.turns=100;gameState.runStats.defeats=12;gameState.runStats.midBosses=2;gameState.runStats.secrets=3;gameState.runStats.events=2;
       updateVisibility();saveGame()`);
    const id=s.runStats.id,expected=g.run('calculateScore(gameState.runStats,gameState.player)');
    g.run('winGame();winGame()');assert.equal(s.mode,'won');
    let records=JSON.parse(g.storage.getItem(scoreKey));assert.equal(records.length,1);assert.equal(records[0].score,expected);assert.equal(JSON.parse(g.storage.getItem('ruins-and-revenant.last-clear.v1')).score,expected);
    g.run('loadGame();winGame()');records=JSON.parse(g.storage.getItem(scoreKey));assert.equal(records.length,1);assert.equal(records[0].id,id);
    g.run('initGame()');assert.notEqual(s.runStats.id,id);assert.equal(s.runStats.turns,0);
});
test('Old v1 saves migrate without secrets/events and are explicitly marked partial; bad metadata is rejected',()=>{
    const g=createGame(19),s=g.state;
    const snapshot=json(g,'makeSaveSnapshot()');
    delete snapshot.state.secretRoom;delete snapshot.state.floorEvent;delete snapshot.state.runStats;
    g.storage.setItem(saveKey,JSON.stringify(snapshot));assert(g.run('loadGame()'));
    assert.equal(s.secretRoom,null);assert.equal(s.floorEvent,null);assert(s.runStats.partial);
    const bad=json(g,'makeSaveSnapshot()');bad.state.runStats.turns=-1;
    g.storage.setItem(saveKey,JSON.stringify(bad));assert.equal(g.run('loadGame()'),false);
    assert.equal(s.runStats.turns,0);
    const f=floor(6);const raw=json(f,'makeSaveSnapshot()');raw.state.secretRoom.roomIndex=0;
    f.storage.setItem(saveKey,JSON.stringify(raw));assert.equal(f.run('loadGame()'),false);
});
test('Reference clears and results outside the top ten still preserve the latest clear',()=>{
    const g=floor(10);
    g.run("gameState.runStats.partial=true;recordClear()");
    assert.equal(g.storage.getItem(scoreKey),null);
    assert(JSON.parse(g.storage.getItem('ruins-and-revenant.last-clear.v1')).partial);
    g.run(`gameState.runStats.partial=false;for(let i=0;i<10;i++){
        gameState.runStats.id='high-'+i;gameState.runStats.defeats=200+i;recordClear()
    }
    gameState.runStats.id='low';gameState.runStats.defeats=0;recordClear()`);
    const scores=JSON.parse(g.storage.getItem(scoreKey));
    assert.equal(scores.length,10);assert(!scores.some(r=>r.id==='low'));
    assert.equal(JSON.parse(g.storage.getItem('ruins-and-revenant.last-clear.v1')).id,'low');
    assert.match(g.document.getElementById('score-status').textContent,/上位10件の対象外/);
});
