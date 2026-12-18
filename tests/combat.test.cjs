const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createGame, key, findPath } = require('./game-test-harness.cjs');

function beginFight(game, monster = game.state.monsters[0]) {
    game.state.monsters = game.state.monsters.filter(Boolean);
    game.run(`initBattle(gameState.monsters[${game.state.monsters.indexOf(monster)}])`);
    assert.equal(game.state.mode, 'battle');
    assert.equal(game.state.battlePhase, 'ready');
    return monster;
}

function assertButtons(game, disabled) {
    for (const id of ['attack-btn', 'defend-btn', 'flee-btn']) {
        assert.equal(game.document.getElementById(id).disabled, disabled, id);
    }
}

function spamInputs(game) {
    for (let i = 0; i < 10; i++) {
        game.click('attack-btn');
        game.click('defend-btn');
        game.click('flee-btn');
        game.keydown('f');
        game.keydown('g');
        game.keydown('r');
        game.keydown('f', true);
    }
    game.keydown('w');
    game.keydown('x');
    game.keydown('i');
    game.click('move-n');
    game.click('move-wait');
    game.click('inventory-btn');
}

test('One attack and one counterattack per turn; mouse/keyboard are locked through animations', () => {
    const game = createGame(1);
    const monster = beginFight(game);
    monster.hp = monster.maxHp = 10;
    monster.attack = 6;
    monster.defense = 1;
    const { player } = game.state;
    const start = key(player);
    game.run('Math.random = () => 0');
    assertButtons(game, false);
    // Native keyboard auto-repeat is ignored even during the input-ready phase.
    game.keydown('f', true);
    assert.equal(monster.hp, 10);
    game.click('attack-btn');
    assert.equal(monster.hp, 6);
    assertButtons(game, true);
    assert.equal(game.state.battlePhase, 'resolving');
    assert.equal(game.clock.pending(), 1);
    spamInputs(game);
    assert.equal(monster.hp, 6);
    assert.equal(player.hp, 20);
    assert.equal(key(player), start);
    assert.equal(game.clock.pending(), 1);
    game.clock.advance(799);
    assert.equal(player.hp, 20);
    game.clock.advance(1);
    assert.equal(player.hp, 16);
    assertButtons(game, true);
    spamInputs(game);
    game.clock.advance(499);
    assert.equal(game.state.battlePhase, 'resolving');
    game.clock.advance(1);
    assert.equal(game.state.battlePhase, 'ready');
    assertButtons(game, false);
    assert.equal(player.hp, 16);
    assert.equal(monster.hp, 6);
    assert.equal(game.clock.pending(), 0);
});

test('Miss, defense, evasion and failed escape each consume just one turn', () => {
    const game = createGame(2);
    const monster = beginFight(game);
    monster.hp = monster.maxHp = 20;
    monster.attack = 8;
    monster.defense = 1;
    game.run('Math.random = () => 0.99');
    game.keydown('f');
    game.clock.advance(1300);
    assert.equal(monster.hp, 20);
    assert.equal(game.state.player.hp, 20);
    assert.equal(game.state.battlePhase, 'ready');
    game.keydown('g'); // enemy misses
    game.clock.advance(1000);
    assert.equal(game.state.isDefending, false);
    assert.equal(game.state.player.hp, 20);
    game.run('Math.random = () => 0');
    game.keydown('g');
    spamInputs(game);
    game.clock.advance(1000);
    assert.equal(game.state.player.hp, 17); // (8 - 2) / 2
    assert.equal(game.state.isDefending, false);
    assertButtons(game, false);
    game.run('Math.random = () => 0.75');
    game.click('flee-btn'); // fail (<0.7 succeeds), enemy hits (<0.85)
    spamInputs(game);
    game.clock.advance(1000);
    assert.equal(game.state.player.hp, 11);
    assert.equal(game.state.currentMonster, monster);
    assert.equal(game.state.battlePhase, 'ready');
    assertButtons(game, false);
});

test('Lethal attack cannot be queued repeatedly, and rewards are applied exactly once', () => {
    const game = createGame(3);
    game.state.currentFloor = 10;
    game.run('generateFloor()');
    const monster = beginFight(game, game.state.monsters.find(m => !m.isBoss));
    monster.hp = 1;
    monster.defense = 0;
    game.run(`
        Math.random = () => 0;
        let rewardsCalls = 0;
        const originalRewards = getMonsterRewards;
        getMonsterRewards = monster => { rewardsCalls++; return originalRewards(monster); };
        gameState.player.xp = xpForNextLevel(1) - 1;
    `);
    game.click('attack-btn');
    assert.equal(monster.hp, 0);
    assert.equal(game.state.battlePhase, 'victory-pending');
    spamInputs(game);
    assert.equal(game.clock.pending(), 1);
    game.clock.advance(600);
    assert.equal(game.run('rewardsCalls'), 1);
    assert.equal(game.state.player.hp, 24);
    assert.equal(game.state.player.maxHp, 24);
    assert.equal(game.state.player.attack, 6);
    assert.equal(game.state.player.defense, 3);
    assert.equal(game.state.player.level, 2);
    assert.equal(game.state.player.xp, 1 + monster.type);
    assert.equal(game.state.grid[monster.y][monster.x], 'empty');
    assert(!game.state.monsters.includes(monster));
    assert.equal(game.state.bossDefeated, false, 'regular enemies must not unlock the crown');
    assert.equal(game.state.battlePhase, 'victory');
    assertButtons(game, true);
    spamInputs(game);
    game.run('monsterDefeated()');
    game.clock.advance(1999);
    assert.equal(game.state.mode, 'battle');
    game.clock.advance(1);
    assert.equal(game.state.mode, 'explore');
    assert.equal(game.state.currentMonster, null);
    assert.equal(game.run('rewardsCalls'), 1);
    assert.equal(game.state.player.hp, 24);
});

test('Successful escape closes the battle once and preserves enemy damage on re-encounter', () => {
    const game = createGame(4);
    const monster = beginFight(game);
    monster.hp = monster.maxHp = 10;
    monster.defense = 1;
    game.run('Math.random = () => 0');
    game.click('attack-btn');
    game.clock.advance(1300);
    assert.equal(monster.hp, 6);
    const hp = game.state.player.hp;
    game.click('flee-btn');
    assert.equal(game.state.battlePhase, 'flee');
    spamInputs(game);
    game.clock.advance(999);
    assert.equal(game.state.mode, 'battle');
    game.clock.advance(1);
    assert.equal(game.state.mode, 'explore');
    assert.equal(game.state.player.hp, hp);
    assert.equal(game.state.currentMonster, null);
    assert.equal(game.state.grid[monster.y][monster.x], 'monster');
    beginFight(game, monster);
    assert.equal(game.state.currentMonster.hp, 6);
    assert.equal(Number(game.document.getElementById('battle-monster-hp').textContent), 6);
});

test('Death locks all input until retry and updates HP and result state correctly', () => {
    const game = createGame(5);
    const monster = beginFight(game);
    monster.attack = 8;
    game.state.player.hp = 1;
    game.run('Math.random = () => 0.75');
    game.click('flee-btn');
    game.clock.advance(500);
    assert.equal(game.state.player.hp, 0);
    assert.equal(game.state.battlePhase, 'defeat-pending');
    spamInputs(game);
    game.clock.advance(500);
    assert.equal(game.state.battlePhase, 'defeat');
    assert.equal(game.document.getElementById('battle-result').textContent, 'YOU DIED...');
    spamInputs(game);
    game.clock.advance(2000);
    assert.equal(game.state.mode, 'dead');
    assert.equal(game.state.currentMonster, null);
    assert.equal(game.document.getElementById('death-modal').style.display, 'flex');
    const start = key(game.state.player);
    spamInputs(game);
    assert.equal(key(game.state.player), start);
    assert.equal(game.state.mode, 'dead');
    assertButtons(game, true);
    game.click('restart-btn');
    assert.equal(game.state.mode, 'explore');
    assert.equal(game.state.currentFloor, 1);
    assert.equal(game.state.player.hp, 20);
    assert.equal(game.state.bossDefeated, false);
    assert.equal(game.clock.pending(), 0);
    assert.equal(game.document.getElementById('battle-result').style.color, '');
});

test('Restart invalidates pending combat timers even if a turn was already queued', () => {
    const game = createGame(6);
    const monster = beginFight(game);
    monster.hp = 100;
    game.run('Math.random = () => 0; playerAttack()');
    assert.equal(game.clock.pending(), 1);
    game.run('initGame()');
    game.clock.advance(10000);
    assert.equal(game.state.currentFloor, 1);
    assert.equal(game.state.player.hp, 20);
    assert.equal(game.state.mode, 'explore');
    assert.equal(game.state.currentMonster, null);
    assert.equal(game.clock.pending(), 0);
});

function walk(game, path) {
    assert(path && path.length > 0);
    for (let i = 1; i < path.length; i++) {
        game.run(`movePlayer(${path[i].x - path[i - 1].x}, ${path[i].y - path[i - 1].y})`);
    }
}

test('Stationary boss guards the crown; only defeating it and reaching the crown wins', () => {
    const game = createGame(7);
    game.state.currentFloor = 10;
    game.run('generateFloor()');
    const { state } = game;
    const boss = state.monsters.find(m => m.isBoss);
    assert.equal(boss.symbol, 'R');
    assert.equal(boss.hp, 88);
    assert.equal(boss.attack, 21);
    assert.equal(boss.defense, 10);
    assert.equal(state.monsters.filter(m => m.isBoss).length, 1);
    for (const entity of [...state.monsters.filter(m => m !== boss), ...state.items]) {
        state.grid[entity.y][entity.x] = 'empty';
    }
    state.monsters = [boss];
    state.items = [];
    const bossKey = key(boss);
    for (let i = 0; i < 20; i++) game.click('move-wait');
    assert.equal(key(boss), bossKey);
    const blocked = new Set([key(state.stairs), key(boss)]);
    const neighbors = [];
    for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
            if (dx || dy) neighbors.push({ x: state.stairs.x + dx, y: state.stairs.y + dy });
        }
    }
    const approach = neighbors.filter(p => state.grid[p.y]?.[p.x] === 'empty')
        .map(p => findPath(state.grid, state.player, p, blocked))
        .find(Boolean);
    walk(game, approach);
    const adjacent = key(state.player);
    game.run(`movePlayer(${state.stairs.x - state.player.x}, ${state.stairs.y - state.player.y})`);
    game.run('winGame()');
    assert.equal(key(state.player), adjacent);
    assert.equal(state.mode, 'explore');
    assert.notEqual(game.document.getElementById('win-modal').style.display, 'flex');
    assert.equal(state.bossDefeated, false);
    // Approach the boss without crossing the crown, then defeat it.
    walk(game, findPath(state.grid, state.player, boss, new Set([key(state.stairs)])));
    assert.equal(state.currentMonster, boss);
    state.player.attack = 200;
    game.run('Math.random = () => 0');
    game.click('attack-btn');
    game.clock.advance(600);
    assert.equal(state.bossDefeated, true);
    assert.equal(state.mode, 'battle');
    spamInputs(game);
    game.clock.advance(2000);
    assert.equal(state.mode, 'explore');
    assert(!state.monsters.includes(boss));
    walk(game, findPath(state.grid, state.player, state.stairs));
    assert.equal(state.mode, 'won');
    assert.equal(game.document.getElementById('win-modal').style.display, 'flex');
    assert.equal(state.currentFloor, 10);
    const victoryPosition = key(state.player);
    spamInputs(game);
    assert.equal(key(state.player), victoryPosition);
    assert.equal(state.mode, 'won');
    game.click('win-restart-btn');
    assert.equal(state.mode, 'explore');
    assert.equal(state.currentFloor, 1);
    assert.equal(state.bossDefeated, false);
    assert(!state.monsters.some(m => m.isBoss));
});

test('Inventory mode blocks exploration but permits item use and closing', () => {
    const game = createGame(8);
    const { state } = game;
    const start = key(state.player);
    const originalMonsters = state.monsters.map(key);
    state.player.inventory.push({ type: 'weapon', name: '短剣', attackBonus: 2 });
    game.keydown('i');
    assert.equal(state.mode, 'inventory');
    game.keydown('i', true);
    game.keydown('w');
    game.keydown('x');
    game.click('move-n');
    game.click('move-wait');
    assert.equal(key(state.player), start);
    assert.equal(state.mode, 'inventory');
    assert.deepEqual(state.monsters.map(key), originalMonsters);
    game.run('useItem(0)');
    assert.equal(state.player.attack, 7);
    assert.equal(state.player.inventory.length, 0);
    game.click('close-inventory-btn');
    assert.equal(state.mode, 'explore');
    game.click('inventory-btn');
    game.keydown('Escape');
    assert.equal(state.mode, 'explore');
});
