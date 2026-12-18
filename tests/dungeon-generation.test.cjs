const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createGame, key, findPath } = require('./game-test-harness.cjs');

function verifyFloor(game, previous) {
    const { state, document } = game;
    const { grid, gridSize, player, entrance, stairs, currentFloor, maxFloor } = state;
    const symbol = currentFloor === maxFloor ? 'crown' : 'stairs';
    for (const { x, y } of [entrance, stairs]) {
        assert(x > 0 && x < gridSize - 1);
        assert(y > 0 && y < gridSize - 1);
    }
    assert.equal(key(player), key(entrance));
    assert(Math.max(Math.abs(player.x - stairs.x), Math.abs(player.y - stairs.y)) >= 6);
    if (previous) {
        assert.notEqual(key(entrance), previous.start);
        assert.notEqual(key(stairs), previous.end);
    }
    assert.equal(grid[player.y][player.x], 'player');
    assert.equal(grid[stairs.y][stairs.x], symbol);
    assert.equal(grid.flat().filter(c => c === 'player').length, 1);
    assert.equal(grid.flat().filter(c => c === 'stairs' || c === 'crown').length, 1);
    assert(!grid.flat().includes('path'));
    for (let i = 0; i < gridSize; i++) {
        assert.equal(grid[0][i], 'wall');
        assert.equal(grid[gridSize - 1][i], 'wall');
        assert.equal(grid[i][0], 'wall');
        assert.equal(grid[i][gridSize - 1], 'wall');
    }
    // Check room geometry and corridor connectivity independently of validatePath().
    const { rooms, roomConnections } = state;
    assert.equal(rooms.length, currentFloor >= 6 ? 15 : 8);
    const contains = (room, point) => point.x >= room.x && point.x < room.x + room.width &&
        point.y >= room.y && point.y < room.y + room.height;
    assert(contains(rooms[0], entrance));
    assert(contains(rooms[1], stairs));
    const hidden=state.secretRoom&&!state.secretRoom.opened?state.secretRoom.roomIndex:-1;
    for (const [i, room] of rooms.entries()) {
        assert(room.width >= 2 && room.width <= 3 && room.height >= 2 && room.height <= 3);
        assert(room.x >= 1 && room.y >= 1 && room.x + room.width < gridSize && room.y + room.height < gridSize);
        for (const other of rooms.slice(i + 1)) {
            assert(room.x + room.width < other.x || other.x + other.width < room.x ||
                room.y + room.height < other.y || other.y + other.height < room.y);
        }
        for (let y = room.y; y < room.y + room.height; y++) {
            for (let x = room.x; x < room.x + room.width; x++) assert.equal(grid[y][x]==='wall',i===hidden);
        }
    }
    assert.equal(roomConnections.filter(c => !c.extra).length, rooms.length - 1);
    for (const connection of roomConnections) {
        assert(contains(rooms[connection.from], connection.cells[0]));
        assert(contains(rooms[connection.to], connection.cells.at(-1)));
        assert(Math.abs(rooms[connection.from].row - rooms[connection.to].row) +
            Math.abs(rooms[connection.from].col - rooms[connection.to].col) === 1);
        assert(connection.cells.every(c => c.x === connection.cells[0].x) ||
            connection.cells.every(c => c.y === connection.cells[0].y));
        for (const [i, cell] of connection.cells.entries()) {
            assert.notEqual(key(cell), key(stairs), 'Corridor doors must not use the exit tile');
            assert(!rooms.some((r, index) => index !== connection.from && index !== connection.to && contains(r, cell)));
            const sealed=(connection.from===hidden&&i<connection.cells.length-1)||(connection.to===hidden&&i>0);
            assert.equal(grid[cell.y][cell.x]==='wall',sealed);
            if (i) {
                const previous = connection.cells[i - 1];
                assert.equal(Math.abs(previous.x - cell.x) + Math.abs(previous.y - cell.y), 1);
            }
        }
    }
    const reachable = new Set([key(entrance)]);
    const queue = [entrance];
    for (let i = 0; i < queue.length; i++) {
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const next = { x: queue[i].x + dx, y: queue[i].y + dy };
            if (!grid[next.y]?.[next.x] || grid[next.y][next.x] === 'wall' || reachable.has(key(next))) continue;
            reachable.add(key(next));
            queue.push(next);
        }
    }
    assert.equal(reachable.size, grid.flat().filter(c => c !== 'wall').length);
    assert.equal(state.monsters.length, 5 + Math.floor(currentFloor / 2));
    assert.equal(state.items.length, 3 + Math.floor(currentFloor / 3));
    const occupied = new Set([key(entrance), key(stairs)]);
    for (const [entities, tile] of [[state.monsters, 'monster'], [state.items, 'item']]) {
        for (const entity of entities) {
            assert(!occupied.has(key(entity)));
            occupied.add(key(entity));
            assert.equal(grid[entity.y][entity.x], tile);
            if (tile === 'monster') {
                assert(Math.max(Math.abs(entity.x - player.x), Math.abs(entity.y - player.y)) >= 3);
            }
        }
    }
    assert(findPath(grid, entrance, stairs), 'Entrance and exit must be connected');
    const bosses = state.monsters.filter(m => m.symbol === 'R' || m.isBoss);
    assert.equal(bosses.length, currentFloor === maxFloor ? 1 : 0);
    assert.equal(state.bossDefeated, false);
    const blocked = new Set([key(stairs), ...bosses.map(key)]);
    for (const entity of [...state.items, ...state.monsters.filter(m => !m.isBoss)]) {
        assert(findPath(grid, entrance, entity, blocked), 'Resources and regular enemies must be reachable before the crown');
    }
    assert(state.items.some(i => i.type === 'heal'), 'Every generated floor must have a recovery item');
    if (currentFloor === 1 || currentFloor === 2) {
        const name = currentFloor === 1 ? '短剣' : '革の鎧';
        assert(state.items.some(i => i.name === name &&
            Math.max(Math.abs(i.x - entrance.x), Math.abs(i.y - entrance.y)) <= 1),
            'Starter equipment must spawn near the entrance');
    }
    if (bosses.length) {
        const boss = bosses[0];
        assert.equal(boss.symbol, 'R');
        assert.equal(boss.isBoss, true);
        assert.equal(Math.abs(boss.x - stairs.x) + Math.abs(boss.y - stairs.y), 1);
        assert(findPath(grid, entrance, boss, new Set([key(stairs)])),
            'The boss must be reachable without crossing the sealed crown');
    }
    assert.equal(Number(document.getElementById('current-floor').textContent), currentFloor);
    return { start: key(entrance), end: key(stairs) };
}

test('Every pair of interior coordinates can be included in the compact room bands', () => {
    const game = createGame(8031);
    for (let a = 1; a <= 13; a++) {
        for (let b = 1; b <= 13; b++) {
            for (const simple of [false, true]) {
                const bands = game.run(`chooseRoomBands(${a},${b},${simple})`);
                assert.equal(bands.length, 4);
                for (const coord of [a, b]) {
                    assert(bands.some(({ pos, size }) => coord >= pos && coord < pos + size));
                }
                for (const [i, band] of bands.entries()) {
                    assert(band.size >= 2 && band.size <= 3);
                    assert(band.pos >= 1 && band.pos + band.size <= 14);
                    if (i) assert(bands[i-1].pos + bands[i-1].size < band.pos);
                }
            }
        }
    }
});

test('100 seeded 10-floor games: random, distinct and reachable endpoints', () => {
    const game = createGame(123456);
    const starts = new Set();
    const ends = new Set();
    const layouts = Array.from({ length: 10 }, () => new Set());
    for (let run = 0; run < 100; run++) {
        game.run('initGame()');
        let previous;
        for (let floor = 1; floor <= 10; floor++) {
            if (floor > 1) {
                game.state.currentFloor = floor;
                game.run('generateFloor()');
            }
            previous = verifyFloor(game, previous);
            starts.add(previous.start);
            ends.add(previous.end);
            layouts[floor-1].add(game.state.grid.map(row => row.map(c => c === 'wall' ? '#' : '.').join('')).join(''));
            assert.equal(game.state.roomConnections.filter(c => c.extra).length, floor >= 6 ? 2 : 1);
        }
    }
    assert(layouts.every(layout => layout.size >= 95), "Layouts should vary across games");
    assert(starts.size > 100, 'Entrance should vary across the map');
    assert(ends.size > 100, 'Exit should vary across the map');
    console.log(`1,000 floors: ${starts.size} distinct entrance coordinates, ${ends.size} distinct exit coordinates`);
});

test('Forced fallback keeps the selected endpoints and connects all 10 floors', () => {
    const game = createGame(654321);
    game.run(`
        const originalGenerateGrid = generateGrid;
        const originalGenerateSimpleGrid = generateSimpleGrid;
        let selected = null;
        let fallbackCalls = 0;
        let generateCalls = 0;
        validatePath = () => false;
        generateGrid = (start, end) => {
            if (selected === null) selected = JSON.stringify({ start, end });
            if (selected !== JSON.stringify({ start, end })) throw new Error('Endpoints changed on retry');
            generateCalls++;
            originalGenerateGrid(start, end);
        };
        generateSimpleGrid = (start, end) => {
            if (selected !== JSON.stringify({ start, end })) throw new Error('Endpoints changed in fallback');
            fallbackCalls++;
            originalGenerateSimpleGrid(start, end);
            selected = null;
        };
    `);
    for (let run = 0; run < 10; run++) {
        game.run('initGame()');
        let previous;
        for (let floor = 1; floor <= 10; floor++) {
            if (floor > 1) {
                game.state.currentFloor = floor;
                game.run('generateFloor()');
            }
            previous = verifyFloor(game, previous);
        }
    }
    assert.equal(game.run('fallbackCalls'), 100);
    assert.equal(game.run('generateCalls'), 500);
});

test('Walking onto stairs advances through all ten floors; final crown requires boss defeat', () => {
    const game = createGame(987654);
    game.state.player.hp = 17;
    let previous;
    for (let floor = 1; floor <= 10; floor++) {
        assert.equal(game.state.currentFloor, floor);
        assert.equal(game.state.player.hp, 17);
        previous = verifyFloor(game, previous);
        const { grid, monsters, items, entrance, stairs, traps } = game.state;
        // Remove regular encounters to isolate real movement/transition logic.
        const boss = monsters.find(m => m.isBoss);
        for (const entity of [...monsters.filter(m => !m.isBoss), ...items]) {
            grid[entity.y][entity.x] = 'empty';
        }
        game.state.monsters = boss ? [boss] : [];
        game.state.items = [];
        game.state.floorEvent = null; // isolate transition from healing/rewards
        if (boss) {
            // Reach and engage the real boss, then defeat it using the real battle functions.
            const approach = findPath(grid, entrance, boss, new Set([key(stairs), ...traps.map(key)]));
            for (let i = 1; i < approach.length; i++) {
                game.run(`movePlayer(${approach[i].x - approach[i - 1].x}, ${approach[i].y - approach[i - 1].y})`);
            }
            assert.equal(game.state.currentMonster, boss);
            // A high attack stat isolates transition/clear logic from balance testing.
            game.state.player.attack = 1000;
            game.run('Math.random = () => 0; playerAttack()');
            game.clock.advance(2600);
            assert.equal(game.state.bossDefeated, true);
        }
        const path = findPath(grid, game.state.player, stairs, new Set(traps.map(key)));
        for (let i = 1; i < path.length; i++) {
            const dx = path[i].x - path[i - 1].x;
            const dy = path[i].y - path[i - 1].y;
            game.run(`movePlayer(${dx}, ${dy})`);
        }
    }
    assert.equal(game.document.getElementById('win-modal').style.display, 'flex');
    assert.equal(game.state.currentFloor, 10);
});
