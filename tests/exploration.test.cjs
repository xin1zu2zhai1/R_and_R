const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createGame, key, findPath } = require('./game-test-harness.cjs');

function fixture(playerX = 3, playerY = 3) {
    const game = createGame(314159);
    game.run(`
        resetDungeonGrid();
        gameState.monsters = [];
        gameState.items = [];
        gameState.mode = 'explore';
        for (let y = 1; y < 14; y++) for (let x = 1; x < 14; x++) gameState.grid[y][x] = 'empty';
        gameState.player.x = ${playerX}; gameState.player.y = ${playerY};
        gameState.grid[${playerY}][${playerX}] = 'player';
        Math.random = () => 0;
        updateVisibility(); renderGrid();
    `);
    return game;
}
function putPlayer(game, x, y) {
    const { player, grid } = game.state;
    grid[player.y][player.x] = 'empty';
    player.x = x; player.y = y;
    grid[y][x] = 'player';
}
function addMonster(game, x, y, boss = false) {
    const monster = game.run(`createMonster(${boss ? 6 : 0}, ${x}, ${y}, ${boss})`);
    game.state.monsters.push(monster);
    game.state.grid[y][x] = 'monster';
    return monster;
}
function cell(game, x, y) {
    return game.document.getElementById('game-grid').children[y * game.state.gridSize + x];
}

test('Sight stops at the first wall, respects corner occlusion and the 5×5 player radius', () => {
    const game = fixture();
    // Reset memory so the fixture cannot reveal tiles before placing the wall.
    game.state.memoryMap.forEach(row => row.fill(null));
    game.state.grid[3][4] = 'wall';
    game.run('updateVisibility(); renderGrid()');
    assert.equal(cell(game, 4, 3).textContent, '#');
    assert.equal(cell(game, 5, 3).textContent, '?');
    assert.equal(cell(game, 4, 4).textContent, '?');
    assert.equal(cell(game, 3, 6).textContent, '?');
    assert.equal(cell(game, 3, 5).textContent, '.');
    assert.equal(game.run('hasLineOfSight(3,3,5,3)'), false);
    assert.equal(game.run('hasLineOfSight(5,3,3,3)'), false);
    assert.equal(game.run('hasLineOfSight(3,3,3,5)'), true);
});

test('Diagonal movement cannot cut a wall corner; valid diagonals still work', () => {
    const game = fixture();
    game.state.grid[3][4] = 'wall';
    const monster = addMonster(game, 6, 3);
    assert.equal(game.run('movePlayer(1,1)'), false);
    assert.equal(key(game.state.player), '3,3');
    assert.equal(key(monster), '6,3', 'A rejected step must not consume an enemy turn');
    game.state.monsters = [];
    game.state.grid[3][6] = 'empty';
    game.state.grid[3][4] = 'empty';
    assert.equal(game.run('movePlayer(1,1)'), true);
    assert.equal(key(game.state.player), '4,4');
    assert.equal(game.run('movePlayer(2,0)'), false);
});

test('Memory keeps last observed static terrain/items but never reveals unseen enemies', () => {
    const game = fixture();
    const monster = addMonster(game, 3, 4);
    game.state.grid[2][3] = 'item';
    game.state.items.push({ x: 3, y: 2, symbol: 'H' });
    game.state.grid[3][2] = 'stairs';
    game.state.grid[1][3] = 'wall';
    game.run('updateVisibility(); renderGrid()');
    assert.equal(cell(game, 3, 4).textContent, monster.symbol);
    assert.equal(cell(game, 3, 2).textContent, 'H');
    putPlayer(game, 10, 10);
    game.state.grid[2][3] = 'empty';
    game.state.items = [];
    game.state.grid[4][3] = 'empty';
    monster.x = 2; monster.y = 2;
    game.state.grid[2][2] = 'monster';
    game.run('updateVisibility(); renderGrid()');
    for (const [x,y,symbol] of [[3,4,'.'],[2,2,'.'],[3,2,'H'],[2,3,'>'],[3,1,'#'],[3,3,'.']]) {
        assert.equal(cell(game,x,y).textContent,symbol);
        assert(cell(game,x,y).classList.contains('remembered'));
    }
    assert.equal(cell(game, 6, 6).textContent, '?');
    putPlayer(game, 3, 3);
    game.run('updateVisibility(); renderGrid()');
    assert.equal(cell(game, 3, 2).textContent, '.');
    assert.equal(cell(game, 2, 2).textContent, monster.symbol);
    assert(!cell(game, 3, 2).classList.contains('remembered'));
    game.state.currentFloor = 2;
    game.run('generateFloor()');
    assert(game.state.memoryMap.every((row,y) => row.every((v,x) => v === null || game.state.visibilityMap[y][x])));
});

test('Enemy wanders without detection and detects the player only within unobstructed range', () => {
    const game = fixture(3, 3);
    const monster = addMonster(game, 9, 3);
    game.run('moveMonsters()');
    assert.equal(monster.aiState, 'wander');
    assert.equal(key(monster), '10,3');
    game.state.grid[3][10] = 'empty';
    monster.x = 7; monster.y = 3;
    game.state.grid[3][7] = 'monster';
    game.state.grid[3][5] = 'wall';
    assert.equal(game.run('monsterSeesPlayer(gameState.monsters[0])'), false);
    game.state.grid[3][5] = 'empty';
    game.run('moveMonsters()');
    assert.equal(monster.aiState, 'chase');
    assert.equal(key(monster), '6,3');
    assert.equal(key(monster.lastSeenPlayer), '3,3');
    assert.equal(monster.searchTurns, 4);
    game.run('moveMonsters(); updateVisibility(); renderGrid()');
    assert(cell(game,5,3).classList.contains('alerted'));
});

test('Pursuit BFS finds a shortest path around obstacles and does not trample resources', () => {
    const game = fixture(3, 3);
    const monster = addMonster(game, 6, 3);
    game.state.grid[3][5] = 'item';
    game.state.grid[2][6] = 'stairs';
    game.state.grid[3][7] = 'crown';
    game.run('moveMonsters()');
    // Direct shortest step is blocked by an item; only the route from below is possible.
    assert.equal(key(monster), '6,4');
    assert.equal(monster.aiState, 'chase');
    assert.equal(game.state.grid[3][5], 'item');
    assert.equal(game.state.grid[2][6], 'stairs');
    assert.equal(game.state.grid[3][7], 'crown');
    game.state.grid[4][5] = 'wall';
    game.state.grid[5][6] = 'wall';
    game.state.grid[4][7] = 'wall';
    game.state.grid[3][6] = 'wall';
    assert.equal(game.run('findMonsterStep(gameState.monsters[0], gameState.player)'), null);
});

test('Once sight is lost, enemy searches only the last known location for at most four turns', () => {
    const game = fixture(3, 3);
    const monster = addMonster(game, 7, 3);
    game.run('Math.random = () => 0.99; moveMonsters()');
    assert.equal(monster.aiState, 'chase');
    putPlayer(game, 12, 12);
    for (let turn = 1; turn <= 4; turn++) {
        game.run('moveMonsters()');
        assert.equal(monster.aiState, 'search');
        assert.equal(key(monster.lastSeenPlayer), '3,3');
        assert.equal(monster.searchTurns, 4-turn);
    }
    game.run('moveMonsters()');
    assert.equal(monster.aiState, 'wander');
    assert.equal(monster.lastSeenPlayer, null);
});

test('Enemy contact starts exactly one battle without overwriting the player; boss stays still', () => {
    const game = fixture(3, 3);
    const boss = addMonster(game, 3, 2, true);
    const first = addMonster(game, 4, 3);
    const second = addMonster(game, 2, 3);
    game.run('waitTurn()');
    assert.equal(game.state.mode, 'battle');
    assert.equal(game.state.currentMonster, first);
    assert.equal(key(boss), '3,2');
    assert.equal(key(first), '4,3');
    assert.equal(key(second), '2,3');
    assert.equal(game.state.grid[3][3], 'player');
    assert.equal(game.state.grid[3][4], 'monster');
    assert.equal(game.state.grid[3][2], 'monster');
    game.run('moveMonsters(); waitTurn()');
    assert.equal(game.state.currentMonster, first);
    assert.equal(second.aiState, 'wander');
});

test('Real navigation through ten floors with active AI maintains entity/grid integrity', () => {
    const game = createGame(86420);
    game.state.player.maxHp = game.state.player.hp = 10000;
    game.state.player.attack = 1000;
    game.state.player.defense = 1000;
    let battles = 0;
    for (let turn = 0; turn < 1000 && game.state.mode !== 'won'; turn++) {
        const s = game.state;
        if (game.document.getElementById('win-modal').style.display === 'flex') break;
        assert.equal(s.grid.flat().filter(c => c === 'player').length, 1);
        assert.equal(s.grid[s.player.y][s.player.x], 'player');
        assert.equal(s.grid.flat().filter(c => c === 'monster').length, s.monsters.length);
        assert.equal(s.grid.flat().filter(c => c === 'item').length, s.items.length);
        const occupied = new Set([key(s.player),key(s.stairs)]);
        for (const entity of [...s.monsters, ...s.items]) {
            assert(!occupied.has(key(entity)));
            occupied.add(key(entity));
            assert.equal(s.grid[entity.y][entity.x], s.monsters.includes(entity) ? 'monster' : 'item');
        }
        if (s.mode === 'battle') {
            battles++;
            game.run('playerAttack()');
            game.clock.advance(3000);
            continue;
        }
        assert.equal(s.mode, 'explore');
        const boss = s.monsters.find(m => m.isBoss);
        const target = boss || s.stairs;
        const path = findPath(s.grid, s.player, target, boss ? new Set([key(s.stairs)]) : new Set());
        assert(path && path.length > 1);
        game.run(`movePlayer(${path[1].x-s.player.x},${path[1].y-s.player.y})`);
    }
    assert.equal(game.document.getElementById('win-modal').style.display, 'flex');
    assert(battles > 1);
    console.log(`Active AI navigation: ${battles} battles, ten floors cleared`);
});

test('Species have distinct line-of-sight ranges, movement probabilities and memory durations', () => {
    const game = fixture(3,3);
    const vampire = game.run('createMonster(5,8,3)');
    const zombie = game.run('createMonster(4,7,3)');
    game.state.monsters = [vampire,zombie];
    game.state.grid[3][8]='monster';
    game.state.grid[3][7]='monster';
    assert.equal(game.run('monsterSeesPlayer(gameState.monsters[0])'),true);
    assert.equal(game.run('monsterSeesPlayer(gameState.monsters[1])'),false);
    game.state.grid[3][5]='wall';
    assert.equal(game.run('monsterSeesPlayer(gameState.monsters[0])'),false);
    game.state.grid[3][5]='empty';
    game.state.grid[3][8]='empty';
    game.state.grid[3][7]='empty';
    const orc=game.run('createMonster(2,6,3)');
    game.state.monsters=[orc,zombie];
    zombie.x=3; zombie.y=6;
    game.state.grid[3][6]='monster';
    game.state.grid[6][3]='monster';
    game.run('Math.random=()=>0.7; moveMonsters()');
    assert.equal(key(orc),'5,3');
    assert.equal(key(zombie),'3,6');
    assert.equal(orc.searchTurns,4);
    assert.equal(zombie.searchTurns,5);
});

test('All eight movement buttons dispatch the original directions after script splitting', () => {
    const game=fixture();
    game.run('const calledMoves=[]; movePlayer=(dx,dy)=>calledMoves.push([dx,dy])');
    for(const direction of ['nw','n','ne','w','e','sw','s','se'])game.click('move-'+direction);
    assert.deepEqual(JSON.parse(game.run('JSON.stringify(calledMoves)')),
        [[-1,-1],[0,-1],[1,-1],[-1,0],[1,0],[-1,1],[0,1],[1,1]]);
});
