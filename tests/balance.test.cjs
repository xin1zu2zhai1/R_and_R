const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createGame } = require('./game-test-harness.cjs');

test('Spawn weight tables are valid and sampling respects exact weights, including zero weights', () => {
    const game = createGame(123);
    const counts = game.run(`
        (() => {
            const actualMonsters = [], actualItems = [];
            for (let floor = 1; floor <= 10; floor++) {
                const monsters = Array(6).fill(0), items = Array(8).fill(0);
                for (let n = 0; n < 100; n++) {
                    Math.random = () => (n + 0.5) / 100;
                    monsters[sampleMonsterType(floor)]++;
                    items[sampleItemType(floor)]++;
                }
                actualMonsters.push(monsters);
                actualItems.push(items);
            }
            return JSON.stringify({
                actualMonsters, actualItems, expectedMonsters: monsterSpawnWeights,
                expectedItems: Array.from({length:10}, (_, i) => itemWeightsForFloor(i + 1))
            });
        })()
    `);
    const result = JSON.parse(counts);
    for (const row of [...result.expectedMonsters, ...result.expectedItems]) {
        assert(row.every(w => Number.isInteger(w) && w >= 0));
        assert.equal(row.reduce((a,b) => a+b,0), 100);
    }
    assert.deepEqual(result.actualMonsters, result.expectedMonsters);
    assert.deepEqual(result.actualItems, result.expectedItems);
    assert.deepEqual(result.actualMonsters[3], [25,45,30,0,0,0]);
    assert(result.actualItems[9][6] > 0); // plate armor
    assert(result.actualItems[9][7] > 0); // battle axe
});

test('All fifteen items and six regular plus three mid-boss species spawn in generated floors', () => {
    const game = createGame(2026);
    const itemNames = new Set(), monsterNames = new Set();
    for (let run = 0; run < 20; run++) {
        game.run('initGame()');
        for (let floor = 1; floor <= 10; floor++) {
            if (floor > 1) {
                game.state.currentFloor = floor;
                game.run('generateFloor()');
            }
            for (const item of game.state.items) itemNames.add(item.name);
            for (const enemy of game.state.monsters) if (!enemy.isBoss) monsterNames.add(enemy.name);
        }
    }
    assert.equal(itemNames.size, 15);
    assert.equal(monsterNames.size, 9);
    assert(itemNames.has('プレートアーマー'));
    assert(itemNames.has('戦斧'));
    assert(!monsterNames.has('レヴナント'));
});

test('Equipment swaps replace bonuses, return old gear and never stack duplicates', () => {
    const game = createGame(3);
    const p = game.state.player;
    game.run(`
        pickupItem({type:'weapon', name:'短剣', attackBonus:2});
        pickupItem({type:'weapon', name:'短剣', attackBonus:2});
        pickupItem({type:'weapon', name:'長剣', attackBonus:4});
        pickupItem({type:'armor', name:'革の鎧', defenseBonus:2});
        showInventory();
        useItem(0);
    `);
    assert.equal(p.attack, 7);
    assert.equal(p.equipment.weapon.name, '短剣');
    game.run('useItem(0)');
    assert.equal(p.attack, 7); // duplicate swap
    game.run('useItem(0)'); // long sword
    assert.equal(p.attack, 9);
    assert.equal(p.equipment.weapon.name, '長剣');
    assert(p.inventory.some(i => i.name === '短剣'));
    game.run('useItem(0)'); // armor
    assert.equal(p.defense, 4);
    assert.equal(p.equipment.armor.name, '革の鎧');
    assert.equal(p.attack, 9);
    assert.equal(game.document.getElementById('equipped-weapon').textContent, '長剣（攻+4）／不死系へのダメージ+2');

    // Growth belongs to the character, not the equipment; swapping to a weaker weapon
    // after leveling must retain that growth.
    game.run('closeInventory(); gameState.player.xp = xpForNextLevel(1) - 1');
    const monster = game.state.monsters[0];
    monster.hp = 1; monster.defense = 0;
    game.run('Math.random = () => 0; initBattle(gameState.monsters[0]); playerAttack()');
    game.clock.advance(2600);
    assert.equal(p.level, 2);
    assert.equal(p.attack, 10);
    assert.equal(p.defense, 5);
    assert.equal(p.maxHp, 24);
    assert.equal(p.hp, 24);
    game.run('showInventory(); useItem(gameState.player.inventory.findIndex(i => i.name === "短剣"))');
    assert.equal(p.attack, 8); // level bonus remains; sword +4 -> dagger +2
    assert(p.inventory.some(i => i.name === '長剣'));
    game.run('initGame()');
    assert.equal(game.state.player.level, 1);
    assert.equal(game.state.player.xp, 0);
    assert.equal(game.state.player.attack, 5);
    assert.equal(game.state.player.defense, 2);
    assert.equal(game.state.player.equipment.weapon, null);
    assert.equal(game.state.player.equipment.armor, null);
    assert.equal(game.state.player.inventory.length, 0);
});

test('Healing is stored, consumable outside battle, capped at max HP and not wasted at full HP', () => {
    const game = createGame(4);
    const p = game.state.player;
    game.run(`
        pickupItem({type:'heal', name:'回復薬', value:10});
        pickupItem({type:'heal', name:'上級回復薬', value:25});
        showInventory();
        useItem(0);
    `);
    assert.equal(p.hp, 20);
    assert.equal(p.inventory.length, 2, 'full HP must not consume a potion');
    p.hp = 13;
    game.run('useItem(0)');
    assert.equal(p.hp, 20);
    assert.equal(p.inventory.length, 1);
    assert(game.document.getElementById('message-log').children.some(c => c.textContent.includes('HPが7回復')));
    p.hp = 3;
    game.run('closeInventory(); useItem(0)');
    assert.equal(p.hp, 3, 'cannot consume outside inventory');
    assert.equal(p.inventory.length, 1);
    game.run('showInventory(); useItem(0)');
    assert.equal(p.hp, 20);
    assert.equal(p.inventory.length, 0);
});

test('Experience is guaranteed, rolls over across levels and grants only the configured growth', () => {
    const game = createGame(5);
    const reward = type => JSON.parse(game.run(`JSON.stringify(getMonsterRewards({type:${type}}))`));
    assert.deepEqual(reward(0), {xpEarned:2,nextLevel:1,nextXp:2,hp:0,attack:0,defense:0});
    game.state.player.xp = 7;
    assert.deepEqual(reward(2), {xpEarned:4,nextLevel:2,nextXp:3,hp:4,attack:1,defense:1});
    // Rewards are a pure calculation, so previews can't mutate live stats.
    assert.equal(game.state.player.xp, 7);
    assert.equal(game.state.player.level, 1);
    const stats = JSON.parse(game.run(`
        JSON.stringify([1, 4, 10].map(floor => {
            gameState.currentFloor = floor;
            return createMonster(1, 1, 1);
        }))
    `));
    assert.deepEqual(stats.map(m => m.hp), [12,18,30]);
    assert.deepEqual(stats.map(m => m.attack), [4,6,10]);
    assert.deepEqual(stats.map(m => m.defense), [2,2,4]);
});

test('Item base strengths stay distinct and independent of the floor', () => {
    const game = createGame(6);
    const items = JSON.parse(game.run('JSON.stringify(allItemTypes)'));
    assert.deepEqual(items.filter(i=>i.type==='heal').map(i=>i.value), [10,25]);
    assert.deepEqual(items.filter(i=>i.type==='weapon').map(i=>i.attackBonus), [2,4,6,3,5]);
    assert.deepEqual(items.filter(i=>i.type==='armor').map(i=>i.defenseBonus), [2,3,5,3,4]);
    for (let floor=1; floor<=10; floor++) {
        game.state.currentFloor = floor;
        game.run('generateFloor()');
        for (const item of game.state.items) {
            const def = items.find(i => i.name === item.name);
            assert(def);
            if(item.type==='heal') assert.equal(item.value,def.value);
            if(item.type==='weapon') assert.equal(item.attackBonus,def.attackBonus);
            if(item.type==='armor') assert.equal(item.defenseBonus,def.defenseBonus);
        }
    }
});
