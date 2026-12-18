const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createGame } = require('./game-test-harness.cjs');
const saveKey = 'ruins-and-revenant.save';

const getState = game => JSON.parse(game.run('JSON.stringify(makeSaveSnapshot().state)'));

test('Save restores actual floor, HP, equipment, inventory, memory, and wounded searching enemies', () => {
    const g = createGame(794);
    g.state.currentFloor = 6;
    g.run(`
        generateFloor();
        gameState.player.hp = 11;
        gameState.player.xp = 3;
        gameState.player.inventory.push({...itemTypes[2]}, {...itemTypes[0]}, {...itemTypes[4]});
        showInventory(); useItem(0); useItem(1); closeInventory();
        const m = gameState.monsters[0];
        m.hp -= 1; m.aiState = 'search'; m.searchTurns = 2;
        m.lastSeenPlayer = {...gameState.entrance};
        updateVisibility();
    `);
    const expected = getState(g);
    g.click('save-btn');
    assert(g.storage.getItem(saveKey));
    assert.match(g.document.getElementById('save-status').textContent, /保存しました/);
    // A new VM represents a refreshed page with the same browser's persisted slot.
    const refreshed = createGame(69);
    refreshed.storage.setItem(saveKey, g.storage.getItem(saveKey));
    refreshed.click('load-btn');
    assert.deepEqual(getState(refreshed), expected);
    assert.equal(refreshed.state.mode, 'explore');
    assert.equal(refreshed.state.currentMonster, null);
    assert.equal(refreshed.document.getElementById('current-floor').textContent, 6);
    assert.equal(refreshed.state.player.equipment.weapon.name, '短剣');
    assert.equal(refreshed.state.player.equipment.armor.name, '革の鎧');
    assert.equal(refreshed.state.player.inventory.length, 1);
});

test('Boss defeated state survives reload and crown is still available', () => {
    const g = createGame(795);
    g.state.currentFloor = 10;
    g.run(`
        generateFloor();
        const boss = gameState.monsters.find(m=>m.isBoss);
        gameState.grid[boss.y][boss.x] = 'empty';
        gameState.monsters = gameState.monsters.filter(m=>!m.isBoss);
        gameState.bossDefeated = true;
        updateVisibility();
    `);
    assert.equal(g.run('saveGame()'), true);
    g.run('initGame()');
    assert.equal(g.run('loadGame()'), true);
    assert.equal(g.state.currentFloor, 10);
    assert.equal(g.state.bossDefeated, true);
    assert(!g.state.monsters.some(m=>m.isBoss));
    assert.equal(g.state.grid[g.state.stairs.y][g.state.stairs.x], 'crown');
});

test('Invalid version, malformed JSON and inconsistent entities are rejected without mutation', () => {
    const g = createGame(796);
    assert.equal(g.run('saveGame()'), true);
    const raw = g.storage.getItem(saveKey);
    g.run('initGame()');
    const current = getState(g);
    const stored = JSON.parse(raw);
    const badPlayer = JSON.parse(raw);
    badPlayer.state.grid[badPlayer.state.player.y][badPlayer.state.player.x] = 'wall';
    const badEnemy = JSON.parse(raw);
    badEnemy.state.monsters[0].hp = -1;
    const badItem = JSON.parse(raw);
    badItem.state.items[0].name = 'unknown';
    for (const bad of ['{broken', JSON.stringify({...stored,version:999}),
        JSON.stringify(badPlayer), JSON.stringify(badEnemy), JSON.stringify(badItem)]) {
        g.storage.setItem(saveKey,bad);
        assert.equal(g.run('loadGame()'),false);
        assert.deepEqual(getState(g),current);
        assert.match(g.document.getElementById('save-status').textContent,/読み込めません/);
        assert.equal(g.storage.getItem(saveKey),bad);
    }
});

test('No save, cancelled reload, and browser storage failure leave the active game intact', () => {
    const g = createGame(797);
    assert.equal(g.run('loadGame()'),false);
    assert.equal(g.run('saveGame()'),true);
    const saved = g.storage.getItem(saveKey);
    g.run('initGame(); window.confirm = () => false');
    const before = getState(g);
    g.click('load-btn');
    assert.deepEqual(getState(g),before);
    g.run('window.localStorage.setItem = () => { throw Error("storage full") }');
    assert.equal(g.run('saveGame()'),false);
    assert.equal(g.storage.getItem(saveKey),saved);
    g.run('window.localStorage.getItem = () => { throw Error("disabled") }');
    assert.equal(g.run('loadGame()'),false);
    assert.deepEqual(getState(g),before);
});

test('Save/load reject battle and inventory; death-screen load resumes the previous snapshot', () => {
    const g = createGame(798);
    assert.equal(g.run('saveGame()'),true);
    const saved = g.storage.getItem(saveKey), expected = getState(g);
    g.run('showInventory()');
    assert.equal(g.run('saveGame()'),false);
    assert.equal(g.run('loadGame()'),false);
    g.run('closeInventory(); initBattle(gameState.monsters[0]); playerAttack()');
    assert.equal(g.run('saveGame()'),false);
    assert.equal(g.run('loadGame()'),false);
    assert.equal(g.storage.getItem(saveKey),saved);
    assert.equal(g.state.mode,'battle');
    g.run('finishBattle("dead"); gameState.player.hp=0; deathModal.style.display="flex"');
    g.click('death-load-btn');
    assert.equal(g.state.mode,'explore');
    assert.equal(g.document.getElementById('death-modal').style.display,'none');
    assert.deepEqual(getState(g),expected);
    g.clock.advance(10000);
    assert.deepEqual(getState(g),expected);
});
