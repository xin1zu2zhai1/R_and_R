/*
 * Monte Carlo resource/combat economy model using the game's actual generation,
 * battle, item and growth functions (DOM/animations are stubbed).
 * This is NOT a full map-navigation bot or an observed player win rate.
 */
const { readFileSync } = require('node:fs');
const { createGame, key } = require('../tests/game-test-harness.cjs');

const args = process.argv.slice(2);
const count = Number(args.find(a => a.startsWith('--runs='))?.split('=')[1] || 1000);
const inputPath = args.find(a => a.startsWith('--html='))?.slice(7);
const seedBase = Number(args.find(a => a.startsWith('--seed='))?.split('=')[1] || 20261218);
if (!Number.isSafeInteger(count) || count < 1) throw Error('Use a positive integer --runs');
if (!Number.isSafeInteger(seedBase)) throw Error('Use an integer --seed');
const html = inputPath ? readFileSync(inputPath, 'utf8') : undefined;
const policies = [
    { name: 'rush', encounterFraction: 0.20, itemFraction: 0.45 },
    { name: 'standard', encounterFraction: 0.55, itemFraction: 0.75 },
    { name: 'thorough', encounterFraction: 1, itemFraction: 1 }
];

function rng(initial) {
    let n = initial >>> 0;
    return () => (n = (Math.imul(1664525, n) + 1013904223) >>> 0) / 2 ** 32;
}
function shuffle(arr, random) {
    const result = [...arr];
    for (let i = result.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
}

// Reachable tiles before unlocking the crown; normal enemies can be defeated.
// Phase 4 forbids corner clipping; older input HTML retains its original movement.
function reachable(state, blockCorners) {
    const seen = new Set([key(state.player)]);
    const queue = [{ x: state.player.x, y: state.player.y }];
    const boss = state.monsters.find(m => m.isBoss);
    for (let i = 0; i < queue.length; i++) {
        const { x, y } = queue[i];
        for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
            if (!dx && !dy) continue;
            if (blockCorners && dx && dy &&
                (state.grid[y]?.[x + dx] === 'wall' || state.grid[y + dy]?.[x] === 'wall')) continue;
            const next = { x: x + dx, y: y + dy };
            const cell = state.grid[next.y]?.[next.x];
            if (!['empty', 'player', 'monster', 'item'].includes(cell) ||
                (boss && key(next) === key(boss)) || seen.has(key(next))) continue;
            seen.add(key(next));
            queue.push(next);
        }
    }
    return seen;
}

function simulate(policy) {
    const game = createGame(123, html);
    game.run(`
        renderGrid = () => {};
        addMessage = () => {};
        addBattleLog = () => {};
        updateVisibility = () => {};
        updatePlayerStats = () => {};
        showInventory = () => {
            if (gameState.mode === 'explore' || gameState.mode === 'inventory') gameState.mode = 'inventory';
        };
    `);
    const api = game.run('({ initGame, generateFloor, initBattle, playerAttack, pickupItem, showInventory, useItem, closeInventory })');
    const { state, clock } = game;
    const blockCorners = game.run('typeof canStep === "function"');
    const reached = Array(10).fill(0), passed = Array(10).fill(0);
    let wins = 0, totalBossRounds = 0, winningBossRounds = 0, bossFights = 0, winsHP = 0;
    const bossLevels = [];
    function use(index) {
        api.showInventory();
        api.useItem(index);
        api.closeInventory();
    }
    function equipBest() {
        // Old rules stack bonuses; new slot rules keep the strongest item per slot.
        for (const slot of ['weapon', 'armor']) {
            const bonus = slot === 'weapon' ? 'attackBonus' : 'defenseBonus';
            while (true) {
                const p = state.player;
                const current = p.equipment?.[slot]?.[bonus] || 0;
                const i = p.inventory.reduce((best, item, idx) => item.type === slot &&
                    item[bonus] > current && (best < 0 || item[bonus] > p.inventory[best][bonus]) ? idx : best, -1);
                if (i < 0) break;
                use(i);
            }
        }
    }
    function heal(beforeBoss = false) {
        // Outside combat, conserve potions until their full value is useful.
        // Before the boss, use any remaining potions to maximize current HP.
        while (state.player.hp < state.player.maxHp) {
            const deficit = state.player.maxHp - state.player.hp;
            const i = state.player.inventory.reduce((best, item, idx) => {
                if (item.type !== 'heal' || (!beforeBoss && item.value > deficit)) return best;
                if (best < 0) return idx;
                const current = state.player.inventory[best];
                return Math.min(item.value, deficit) > Math.min(current.value, deficit) ||
                    (Math.min(item.value, deficit) === Math.min(current.value, deficit) && item.value < current.value) ? idx : best;
            }, -1);
            if (i < 0) break;
            use(i);
        }
    }
    function pickup(item) {
        api.pickupItem(item);
        state.grid[item.y][item.x] = 'empty';
        state.items = state.items.filter(i => i !== item);
        equipBest();
        heal();
    }
    function fight(monster) {
        api.initBattle(monster);
        let rounds = 0;
        while (state.mode === 'battle') {
            if (++rounds > 1000) throw Error('Combat did not terminate');
            api.playerAttack();
            clock.advance(3000);
        }
        if (monster.isBoss) {
            totalBossRounds += rounds;
            bossFights++;
            if (state.mode !== 'dead') winningBossRounds += rounds;
        }
        return state.mode !== 'dead';
    }
    for (let run = 0; run < count; run++) {
        // Identical initial seeds for every version and policy; RNG call counts can differ.
        game.resetRandom(seedBase + Math.imul(run, 2654435761));
        const random = rng((seedBase ^ 1205) + Math.imul(run, 1597334677));
        api.initGame();
        for (let floor = 1; floor <= 10; floor++) {
            reached[floor - 1]++;
            if (floor > 1) {
                state.currentFloor = floor;
                api.generateFloor();
            }
            const monsters = Array.from(state.monsters);
            const boss = monsters.find(m => m.isBoss);
            const available = reachable(state, blockCorners);
            const normal = monsters.filter(m => !m.isBoss && available.has(key(m)));
            const selectedMonsters = shuffle(normal, random).slice(0, Math.ceil(normal.length * policy.encounterFraction));
            const items = Array.from(state.items).filter(item => available.has(key(item)));
            // All items within the initial cleared 3x3 area are collected first, then a
            // random subset of the others up to the policy's item quota.
            const near = items.filter(i => Math.max(Math.abs(i.x - state.player.x), Math.abs(i.y - state.player.y)) <= 1);
            for (const item of near) pickup(item);
            const far = items.filter(i => !near.includes(i));
            const selectedItems = shuffle(far, random).slice(0, Math.max(0, Math.ceil(items.length * policy.itemFraction) - near.length));
            // Interleave encounters and remaining finds randomly; no navigation, chasing,
            // strategic escape/re-entry, or access to additional resources is simulated.
            const events = shuffle([...selectedMonsters.map(monster => ({ monster })), ...selectedItems.map(item => ({ item }))], random);
            for (const event of events) {
                if (event.item) pickup(event.item);
                else if (event.monster) {
                    heal();
                    if (!fight(event.monster)) break;
                }
            }
            if (state.mode === 'dead') break;
            if (boss) {
                heal(true);
                bossLevels.push(state.player.level || null);
                if (!fight(boss)) break;
                if (!state.bossDefeated) throw Error('Boss victory did not unlock crown');
            }
            passed[floor - 1]++;
            if (floor === 10) {
                wins++;
                winsHP += state.player.hp;
            }
        }
    }
    return { policy: policy.name, runs: count, seed: seedBase, reached, passed, wins,
        clearRate: +(100 * wins / count).toFixed(1), bossFights,
        avgWinningBossRounds: wins ? +(winningBossRounds / wins).toFixed(1) : null,
        avgBossRounds: bossFights ? +(totalBossRounds / bossFights).toFixed(1) : null,
        avgWinnerHP: wins ? +(winsHP / wins).toFixed(1) : null,
        avgBossEntryLevel: bossLevels.length && bossLevels[0] !== null ? +(bossLevels.reduce((a,b)=>a+b,0)/bossLevels.length).toFixed(1) : null };
}
for (const policy of policies) console.log(JSON.stringify(simulate(policy)));
