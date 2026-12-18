/*
 * Navigation/AI model. Unlike simulate-balance.cjs, the agent uses the actual
 * movePlayer / combat / visibility / memory / monster-AI code. Route decisions
 * use only observed tiles, visible monsters, the player's stats and inventory.
 * This is a deterministic bot benchmark, not a prediction of human clear rates.
 */
const { readFileSync } = require('node:fs');
const { createGame, key } = require('../tests/game-test-harness.cjs');
const args = process.argv.slice(2);
const arg = (name, fallback) => args.find(a => a.startsWith('--'+name+'='))?.split('=').slice(1).join('=') ?? fallback;
const runs = Number(arg('runs', '100'));
const seed = Number(arg('seed', '20271218'));
const limit = Number(arg('max-turns', '1500'));
const inputPath = arg('html', null);
if (![runs, limit].every(v => Number.isSafeInteger(v) && v > 0) || !Number.isSafeInteger(seed)) {
    throw Error('Use positive integers --runs and --max-turns, and integer --seed');
}
const html = inputPath ? readFileSync(inputPath, 'utf8') : undefined;
const checkSave = args.includes('--check-save');
const attackOnly = args.includes('--attack-only');
const policies = ['rush','standard','thorough'].filter(p=>!arg('policy',null)||arg('policy',null)===p);
if(!policies.length)throw Error('Unknown policy');
const directions = [[1,0],[-1,0],[0,1],[0,-1]];
const distance = (a,b) => Math.abs(a.x-b.x)+Math.abs(a.y-b.y);

function knownRoutes(state, allowTraps = false) {
    const { player, memoryMap } = state;
    const queue = [{x:player.x,y:player.y,d:0,first:null}];
    const seen = new Set([key(player)]);
    for (let i=0;i<queue.length;i++) {
        const current=queue[i];
        const tile=memoryMap[current.y][current.x];
        // Exit/crown may be targeted, but never treated as a transit tile.
        if(tile==='stairs'||tile==='crown') continue;
        for(const [dx,dy] of directions) {
            const q={x:current.x+dx,y:current.y+dy};
            const knew=memoryMap[q.y]?.[q.x];
            if(knew==null||['wall','wall:crack'].includes(knew)||(!allowTraps&&knew==='trap')||seen.has(key(q)))continue;
            seen.add(key(q));
            queue.push({...q,d:current.d+1,first:current.first||q});
        }
    }
    return queue.slice(1);
}

function navigate(state, policy, picked, killed, knownBoss, allowTraps=false) {
    const routes=knownRoutes(state, allowTraps);
    const memory=state.memoryMap;
    const visible=state.visibilityMap;
    const visibleEnemies=state.monsters.filter(m=>visible[m.y][m.x]);
    const boss=visibleEnemies.find(m=>m.isBoss);
    const exit=routes.find(c=> {
        const tile=memory[c.y][c.x];
        return tile==='stairs'||(tile==='crown'&&state.bossDefeated);
    });
    const items=routes.filter(c=>memory[c.y][c.x].startsWith('item:'));
    const useful=items.find(c=>{
        const symbol=memory[c.y][c.x];
        if(symbol==='item:W'&&!state.player.equipment.weapon) return true;
        if(symbol==='item:A'&&!state.player.equipment.armor) return true;
        return false;
    });
    const event=routes.find(c=>memory[c.y][c.x].startsWith('event:')&&
        (memory[c.y][c.x]!=='event:spring'||state.player.hp<state.player.maxHp));
    const nearClue=c=>directions.some(([dx,dy])=>memory[c.y+dy]?.[c.x+dx]==='wall:crack');
    const secret=nearClue(state.player)?{search:true}:routes.find(c=>
        !['stairs','crown'].includes(memory[c.y][c.x])&&nearClue(c));
    const enemy=routes.find(c=>visibleEnemies.some(m=>!m.isBoss&&m.x===c.x&&m.y===c.y));
    const targetBoss=boss || (!state.bossDefeated && knownBoss);
    const bossRoute=targetBoss ? routes.find(c=>c.x===targetBoss.x&&c.y===targetBoss.y) : null;
    const frontier=routes.find(c=>{
        const tile=memory[c.y][c.x];
        return tile!=='stairs'&&tile!=='crown'&&directions.some(([dx,dy])=>memory[c.y+dy]?.[c.x+dx]===null);
    });
    // Rush: seek the nearest known exit, except for nearby initial equipment.
    if(policy==='rush') {
        return (useful&&useful.d<=3&&useful)||exit||
            items.find(c=>c.d<=1)||frontier||bossRoute||items[0]||enemy;
    }
    // Standard: try to pick up three items and defeat three enemies per floor,
    // then use an observed exit. Explore more when it has not been discovered.
    if(policy==='standard') {
        if(useful) return useful;
        if(exit&&picked>=3&&killed>=3) return exit;
        if(items.length&&picked<3) return items[0];
        if(enemy&&killed<3) return enemy;
        return event||secret||frontier||items[0]||enemy||bossRoute||exit;
    }
    // Thorough: gather known items, fight visible enemies, and inspect reachable
    // frontiers. No knowledge of remaining unseen enemies or items is supplied.
    return useful||items[0]||event||secret||enemy||frontier||bossRoute||exit;
}

function simulate(policy) {
    const g=createGame(1,html);
    g.run(`
        renderGrid=()=>{}; addMessage=()=>{}; addBattleLog=()=>{}; updatePlayerStats=()=>{};
        showInventory=()=>{ if(gameState.mode==='explore'||gameState.mode==='inventory') gameState.mode='inventory'; };
    `);
    const api=g.run('({initGame,movePlayer,waitTurn,playerAttack,playerDefend,useBattleItem,searchSecret,showInventory,useItem,closeInventory})');
    const s=g.state;
    let wins=0,deaths=0,capped=0,stalled=0,moves=0,encounters=0,bossFights=0,kills=0,winnerHp=0,secrets=0,events=0,midBosses=0,consumables=0;
    const reached=Array(10).fill(0);
    function use(i) {api.showInventory();api.useItem(i);api.closeInventory();}
    function prepare() {
        const p=s.player;
        for(const slot of ['weapon','armor']) {
            const bonus=slot==='weapon'?'attackBonus':'defenseBonus';
            const i=p.inventory.reduce((best,item,index)=>item.type===slot&&
                item[bonus]>(p.equipment[slot]?.[bonus]||0)&&
                (best<0||item[bonus]>p.inventory[best][bonus])?index:best,-1);
            if(i>=0)use(i);
        }
        const bossNearby=s.monsters.some(m=>m.isBoss&&s.visibilityMap[m.y][m.x]);
        while(p.hp<p.maxHp) {
            const deficit=p.maxHp-p.hp;
            const i=p.inventory.reduce((best,item,index)=>{
                if(item.type!=='heal'||(!bossNearby&&p.hp>p.maxHp*0.45&&item.value>deficit))return best;
                if(best<0)return index;
                const old=p.inventory[best];
                return Math.min(item.value,deficit)>Math.min(old.value,deficit)||
                    (Math.min(item.value,deficit)===Math.min(old.value,deficit)&&item.value<old.value)?index:best;
            },-1);
            if(i<0)break;
            use(i);
        }
    }
    for(let run=0;run<runs;run++) {
        g.resetRandom(seed+Math.imul(run,2654435761));
        api.initGame();reached[0]++;
        if(checkSave)g.run('validateSave(makeSaveSnapshot())');
        let picked=0,killed=0,steps=0,unexpected=false,knownBoss=null,lockedTarget=null;
        const trace=[];
        for(;steps<limit&&s.mode!=='dead'&&s.mode!=='won';steps++) {
            if(s.mode==='battle') {
                encounters++;
                const monster=s.currentMonster;
                if(monster.isBoss)bossFights++;
                let rounds=0;
                while(s.mode==='battle') {
                    if(++rounds>1000)throw Error('Combat did not terminate');
                    const t=s.combatTactics;
                    const p=s.player;
                    let damage=Math.max(1,p.attack-(t?.statuses.curse?2:0)-monster.defense);
                    if(['長剣','聖銀の槍'].includes(p.equipment.weapon?.name)&&monster.type>=3)damage+=p.equipment.weapon.name==='聖銀の槍'?3:2;
                    if(t?.riposte)damage+=p.equipment.weapon?.name==='守護の短剣'?7:5;
                    const armor=p.equipment.armor?.name;
                    const statusThreat=t?.intent.status&&!(t.intent.status==='paralysis'&&armor==='鉄の鎧')&&
                        !(t.intent.status==='curse'&&armor==='プレートアーマー');
                    const incoming=Math.max(1,monster.attack-p.defense)+(t?.intent.bonus||0);
                    const danger=statusThreat||incoming>=4||t?.intent.drain;
                    const bomb=p.inventory.findIndex(i=>i.effect==='bomb');
                    const heal=p.inventory.reduce((best,i,n)=>i.type==='heal'&&
                        (best<0||Math.min(i.value,p.maxHp-p.hp)>Math.min(p.inventory[best].value,p.maxHp-p.hp))?n:best,-1);
                    const cleanse=p.inventory.findIndex(i=>i.effect==='cleanse');
                    if(!attackOnly&&bomb>=0&&monster.hp<=8&&(damage<monster.hp||t.statuses.paralysis))api.useBattleItem(bomb);
                    else if(!attackOnly&&heal>=0&&p.hp<p.maxHp&&p.hp<=Math.max(8,incoming+4)&&
                        (damage<monster.hp||t.statuses.paralysis))api.useBattleItem(heal);
                    else if(!attackOnly&&cleanse>=0&&t.statuses.poison>=2&&t.statuses.curse>0)api.useBattleItem(cleanse);
                    else if(!attackOnly&&t&&(t.statuses.paralysis||(t.intent.special&&danger&&damage<monster.hp&&!t.riposte)))api.playerDefend();
                    else api.playerAttack();
                    g.clock.advance(3000);
                }
                if(s.mode==='explore') {
                    killed++;kills++;
                    if(checkSave)g.run('validateSave(makeSaveSnapshot())');
                }
                continue;
            }
            if(s.mode!=='explore')throw Error('Unexpected game state: '+s.mode);
            prepare();
            // The stationary boss can be deliberately remembered once it is seen.
            const seenBoss=s.monsters.find(m=>m.isBoss&&s.visibilityMap[m.y][m.x]);
            if(seenBoss)knownBoss={x:seenBoss.x,y:seenBoss.y};
            // Commit to an observed destination until reached, rather than flip-flopping
            // when visibility changes on adjacent cells (e.g. two visible enemies).
            if(lockedTarget&&key(lockedTarget)===key(s.player))lockedTarget=null;
            const lockedRoute=lockedTarget&&(knownRoutes(s).find(q=>key(q)===key(lockedTarget))||
                knownRoutes(s,true).find(q=>key(q)===key(lockedTarget)));
            const target=lockedRoute||navigate(s,policy,picked,killed,knownBoss)||navigate(s,policy,picked,killed,knownBoss,true);
            lockedTarget=target&&!target.search?{x:target.x,y:target.y}:null;
            const floor=s.currentFloor, before=s.player.inventory.length, current={x:s.player.x,y:s.player.y};
            if(!target) {
                // No known frontier or exit: not a defeat. Track separately.
                if(args.includes('--debug'))console.error({policy,run,floor:s.currentFloor,reason:'no target',knownBoss,bossDefeated:s.bossDefeated});
                unexpected=true;break;
            }
            if(target.search){api.searchSecret();moves++;if(checkSave&&s.mode==='explore')g.run('validateSave(makeSaveSnapshot())');continue;}
            if(args.includes('--debug')){trace.push({floor:s.currentFloor,p:{x:s.player.x,y:s.player.y},target:{x:target.x,y:target.y},first:target.first,picked,killed,hp:s.player.hp});if(trace.length>25)trace.shift();}
            const {x,y}=target.first;
            if(distance(current,target.first)!==1)throw Error('Invalid path step');
            api.movePlayer(x-current.x,y-current.y);moves++;
            if(s.currentFloor!==floor) {
                reached[s.currentFloor-1]++;picked=0;killed=0;knownBoss=null;lockedTarget=null;
                if(checkSave)g.run('validateSave(makeSaveSnapshot())');
            } else {
                const change=s.player.inventory.length-before;
                if(change>0)picked+=change;
                if(s.mode==='explore'&&s.player.x===current.x&&s.player.y===current.y) {
                    // A rejected move must not lead to a silent infinite loop.
                    if(args.includes('--debug'))console.error({policy,run,floor:s.currentFloor,reason:'rejected move',current,target});
                    unexpected=true;break;
                }
            }
        }
        secrets+=s.runStats.secrets;events+=s.runStats.events;midBosses+=s.runStats.midBosses;consumables+=s.runStats.consumables;
        if(s.mode==='won'){wins++;winnerHp+=s.player.hp;}
        else if(s.mode==='dead')deaths++;
        else if(unexpected)stalled++;
        else {capped++;if(args.includes('--debug'))console.error({policy,run,floor:s.currentFloor,reason:'cap',player:{x:s.player.x,y:s.player.y,hp:s.player.hp},knownBoss,mode:s.mode,secret:s.secretRoom,event:s.floorEvent,trace:JSON.stringify(trace)});}
    }
    if(wins+deaths+stalled+capped!==runs)throw Error('Incorrect run accounting');
    return {policy, combatPolicy:attackOnly?"attack-only":"tactical", runs, seed, reached, wins, deaths, stalled, capped,
        clearRate:+(wins/runs*100).toFixed(2), meanMoves:+(moves/runs).toFixed(1),
        meanEncounters:+(encounters/runs).toFixed(1),bossFights,kills,
        secrets,events,midBosses,consumables,avgWinnerHp:wins?+(winnerHp/wins).toFixed(1):null};
}
for(const policy of policies) {
    const result=simulate(policy);
    console.log(JSON.stringify(result));
    if(args.includes('--strict')&&(result.stalled||result.capped))process.exitCode=1;
}
