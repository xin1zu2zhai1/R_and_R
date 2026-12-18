const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createGame, findPath, key } = require('./game-test-harness.cjs');

function battle(type, turn, boss = false) {
    const g = createGame(194);
    const p = g.state.player;
    p.maxHp = p.hp = 80;
    const m = g.state.monsters[0];
    Object.assign(m, {type, isBoss:boss, attack:6, defense:0, hp:40, maxHp:40});
    g.run('Math.random=()=>0; initBattle(gameState.monsters[0])');
    g.state.combatTactics.turn = turn-1;
    g.run("setBattlePhase('ready')");
    return {g,p,m,t:g.state.combatTactics};
}
test('Each species has a telegraphed special at its configured interval', () => {
    const g = createGame(5);
    const result = JSON.parse(g.run(`JSON.stringify(enemyTechniques.map((t,type)=>[
        planEnemyAction({type},t.interval-1).special,
        planEnemyAction({type},t.interval).name,
        planEnemyAction({type},t.interval).special]))`));
    assert.deepEqual(result, [
        [false,'酸液',true],[false,'連続斬り',true],[false,'豪腕の強打',true],
        [false,'骨砕き',true],[false,'腐毒の爪',true],[false,'吸血',true]
    ]);
});
test('Guard halves special damage, prevents status and primes exactly one successful riposte', () => {
    const {g,p,m,t} = battle(0,5);
    assert.match(g.document.getElementById('battle-intent').textContent,/酸液/);
    g.run('playerDefend(); playerAttack(); playerDefend()');
    g.clock.advance(1000);
    assert.equal(p.hp,78);
    assert.equal(t.statuses.poison,0);
    assert(t.riposte);
    assert.match(g.document.getElementById('battle-effects').textContent,/反撃準備/);
    g.run('Math.random=()=>0.99; playerAttack()');
    g.clock.advance(1300);
    assert(t.riposte);
    assert.equal(m.hp,40);
    g.run('Math.random=()=>0; playerAttack()');
    assert.equal(m.hp,30);
    assert(!t.riposte);
});
test('Poison ticks before each accepted action, including guard, and leather halves it', () => {
    const {g,p,t} = battle(0,5);
    g.run('playerAttack()');g.clock.advance(1300);
    assert.equal(t.statuses.poison,2);
    assert.equal(p.hp,76);
    g.run("gameState.player.equipment.armor={name:'革の鎧'}; playerDefend(); playerDefend()");
    assert.equal(p.hp,75);
    assert.equal(t.statuses.poison,1);
    g.clock.advance(1000);
    g.run('playerDefend()');
    assert.equal(p.hp,72);
    assert.equal(t.statuses.poison,0);
});
test('Poison can defeat the player before fleeing; battle input and timers terminate', () => {
    const {g,p,t} = battle(0,5);
    t.statuses.poison=1;p.hp=1;
    g.run('tryFlee(); playerAttack()');
    assert.equal(p.hp,0);
    assert.equal(g.state.battlePhase,'defeat-pending');
    g.clock.advance(3000);
    assert.equal(g.state.mode,'dead');
    assert.equal(g.state.combatTactics,null);
    assert.equal(g.clock.pending(),0);
});
test('Paralysis consumes one attack action and iron armor prevents application', () => {
    const {g,m,t}=battle(3,4);
    g.run('playerAttack()');g.clock.advance(1300);
    assert.equal(t.statuses.paralysis,1);
    const hp=m.hp;
    g.run('playerAttack()');
    assert.equal(m.hp,hp);
    assert.equal(t.statuses.paralysis,0);
    g.clock.advance(1300);
    g.run("gameState.player.equipment.armor={name:'鉄の鎧'}; gameState.combatTactics.turn=7; setBattlePhase('ready'); playerAttack()");
    g.clock.advance(1300);
    assert.equal(t.statuses.paralysis,0);
});
test('Vampire drain is capped by actual damage and lost HP, and blocked by guarding', () => {
    const {g,m,t}=battle(5,4);
    g.run('playerAttack()');g.clock.advance(1300);
    assert.equal(m.hp,38); // 40-5+3
    t.turn=7;g.run("setBattlePhase('ready'); playerDefend()");
    g.clock.advance(1000);
    assert.equal(m.hp,38);
    assert(t.riposte);
});
test('Boss switches patterns only between choices; curse reduces two attacks and plate prevents it', () => {
    const {g,m,t}=battle(6,3,true);
    m.hp=23;
    assert.equal(t.intent.name,'王の断罪');
    g.run('playerAttack()');
    assert.equal(m.hp,18);
    assert.equal(t.intent.name,'王の断罪');
    g.clock.advance(1300);
    assert.equal(t.intent.name,'亡国の呪詛');
    g.run('playerAttack()');g.clock.advance(1300);
    assert.equal(t.statuses.curse,2);
    assert.equal(m.hp,13);
    g.run('playerAttack()');g.clock.advance(1300);
    assert.equal(m.hp,10);assert.equal(t.statuses.curse,1);
    assert.equal(t.intent.name,'終焉の一撃');
    g.run('playerAttack()');g.clock.advance(1300);
    assert.equal(m.hp,7);assert.equal(t.statuses.curse,0);
    t.turn=7;g.run("gameState.player.equipment.armor={name:'プレートアーマー'}; setBattlePhase('ready'); playerAttack()");
    g.clock.advance(1300);
    assert.equal(t.statuses.curse,0);
});
test('Weapons offer distinct hit chance and damage effects without changing base stats', () => {
    const {g,m}=battle(3,1);
    g.run("gameState.player.equipment.weapon={name:'短剣'}; Math.random=()=>.92; playerAttack()");
    assert.equal(m.hp,35);
    g.clock.advance(1300);
    g.run("gameState.player.equipment.weapon={name:'戦斧'}; playerAttack()");
    assert.equal(m.hp,35);
    g.clock.advance(1300);
    g.run("Math.random=()=>0; playerAttack()");
    assert.equal(m.hp,27);
    g.clock.advance(1300);
    g.run("gameState.player.equipment.weapon={name:'長剣'}; playerAttack()");
    assert.equal(m.hp,20);
    g.clock.advance(1300);
    m.type=1;g.run('gameState.combatTactics.statuses.paralysis=0; playerAttack()');
    assert.equal(m.hp,15);
});
test('Fleeing clears combat-only effects and does not save transient state', () => {
    const {g,t}=battle(3,4);
    t.statuses.curse=2;t.riposte=true;
    g.run('tryFlee()');g.clock.advance(1000);
    assert.equal(g.state.mode,'explore');assert.equal(g.state.combatTactics,null);
    assert(!g.run("Object.hasOwn(makeSaveSnapshot().state,'combatTactics')"));
});
test('Generated traps may be bypassed; chest replaces one optional item and themes change', () => {
    const g=createGame(421);
    for(let floor=1;floor<=10;floor++){
        g.state.currentFloor=floor;g.run('generateFloor()');
        const s=g.state;
        assert.equal(s.rooms.length,floor<=5?8:15);
        assert.equal(s.items.filter(i=>i.chest).length,1);
        assert.equal(s.items.at(-1).chest,true);
        assert.equal(s.traps.length,floor>=3?1:0);
        for(const trap of s.traps){
            assert.equal(s.grid[trap.y][trap.x],'empty');
            const blocked=new Set([key(trap)]);
            assert(findPath(s.grid,s.entrance,s.stairs,blocked));
            for(const item of s.items)assert(findPath(s.grid,s.entrance,item,blocked));
            assert.equal(g.run(`rememberTile(${trap.x},${trap.y})`),'trap');
        }
        g.run('validateSave(makeSaveSnapshot())');
    }
    assert.equal(g.document.getElementById('floor-theme').textContent,'王の霊廟');
});
test('Stepping on trap consumes it just once, updates HP, and a lethal trap ends exploration',()=>{
    for(const lethal of [false,true]){
        const g=createGame(22);const s=g.state;
        g.run('gameState.currentFloor=4;generateFloor();moveMonsters=()=>{}');
        const p=s.player;
        const [dx,dy]=[[1,0],[-1,0],[0,1],[0,-1]].find(([dx,dy])=>s.grid[p.y+dy][p.x+dx]==='empty');
        const x=p.x+dx,y=p.y+dy;
        s.traps=[{x,y}];if(lethal)p.hp=2;
        g.run(`movePlayer(${dx},${dy})`);
        assert.equal(p.hp,lethal?0:18);assert.equal(s.traps.length,0);
        assert.equal(s.mode,lethal?'dead':'explore');
        assert.equal(s.memoryMap[y][x],'empty');
        if(!lethal){g.run(`movePlayer(${-dx},${-dy});movePlayer(${dx},${dy})`);assert.equal(p.hp,18);}
    }
});
test('Phase-5 v1 save with no treasure/trap metadata loads and new metadata survives reload',()=>{
    const g=createGame(23);
    g.run('gameState.currentFloor=5;generateFloor()');
    const snapshot=JSON.parse(g.run('JSON.stringify(makeSaveSnapshot())'));
    assert.equal(g.run('saveGame()'),true);
    g.run('initGame();loadGame()');
    assert.deepEqual(JSON.parse(g.run('JSON.stringify(gameState.traps)')),snapshot.state.traps);
    assert(g.state.items.some(i=>i.chest));
    delete snapshot.state.traps;
    snapshot.state.items.forEach(i=>delete i.chest);
    snapshot.state.memoryMap=snapshot.state.memoryMap.map(row=>row.map(c=>c==='trap'?'empty':c==='item:B'?'item:H':c));
    g.storage.setItem('ruins-and-revenant.save',JSON.stringify(snapshot));
    assert.equal(g.run('loadGame()'),true);
    assert.equal(g.state.traps.length,0);assert(!g.state.items.some(i=>i.chest));
    assert.equal(g.state.currentFloor,5);
});
test('Chest opens into one ordinary item without transferring container metadata', () => {
    const g=createGame(642);
    const item=g.state.items.find(i=>i.chest);
    assert.equal(g.run(`rememberTile(${item.x},${item.y})`),'item:B');
    const [dx,dy]=[[1,0],[-1,0],[0,1],[0,-1]].find(([dx,dy])=>g.state.grid[item.y-dy]?.[item.x-dx]==='empty');
    g.run(`gameState.grid[gameState.player.y][gameState.player.x]='empty';
        gameState.player.x=${item.x-dx};gameState.player.y=${item.y-dy};
        gameState.grid[${item.y-dy}][${item.x-dx}]='player';moveMonsters=()=>{};
        movePlayer(${dx},${dy})`);
    assert.equal(g.state.player.inventory.length,1);
    assert.equal(g.state.player.inventory[0].name,item.name);
    assert.equal(g.state.player.inventory[0].chest,undefined);
    assert(!g.state.items.some(i=>i.chest));
});
test('Invalid new hazard metadata is rejected without modifying a saved snapshot', () => {
    const g=createGame(643);
    g.run('gameState.currentFloor=6;generateFloor()');
    const snapshot=JSON.parse(g.run('JSON.stringify(makeSaveSnapshot())'));
    for(const traps of [[{x:0,y:0}],[snapshot.state.stairs],[snapshot.state.player],null]){
        const bad=JSON.parse(JSON.stringify(snapshot));bad.state.traps=traps;
        g.storage.setItem('ruins-and-revenant.save',JSON.stringify(bad));
        assert.equal(g.run('loadGame()'),false);
        assert.deepEqual(JSON.parse(g.run('JSON.stringify(makeSaveSnapshot().state)')),snapshot.state);
    }
});
