const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');

const script = readFileSync(join(__dirname, '..', 'index.html'), 'utf8')
    .match(/<script>([\s\S]*?)<\/script>/)[1];

// Run the actual game script with a minimal DOM stub and a reproducible RNG.
function createGame(seed) {
    const elements = new Map();
    const createElement = () => ({
        style: {},
        classList: { add() {}, remove() {} },
        addEventListener() {},
        appendChild() {}
    });
    const document = {
        getElementById(id) {
            if (!elements.has(id)) elements.set(id, createElement());
            return elements.get(id);
        },
        createElement,
        addEventListener() {}
    };
    const math = Object.create(Math);
    math.random = () => {
        seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
        return seed / 2 ** 32;
    };
    const context = vm.createContext({ document, Math: math });
    vm.runInContext(script, context);
    return {
        context,
        document,
        state: vm.runInContext('gameState', context),
        run: code => vm.runInContext(code, context)
    };
}

const key = ({ x, y }) => `${x},${y}`;

// Independent four-direction BFS: stricter than the game's eight-direction BFS.
function findPath(grid, start, end) {
    const queue = [[start]];
    const seen = new Set([key(start)]);
    for (let i = 0; i < queue.length; i++) {
        const path = queue[i];
        const current = path.at(-1);
        if (key(current) === key(end)) return path;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const next = { x: current.x + dx, y: current.y + dy };
            if (!grid[next.y]?.[next.x] || grid[next.y][next.x] === 'wall' || seen.has(key(next))) continue;
            seen.add(key(next));
            queue.push([...path, next]);
        }
    }
    return null;
}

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
    assert.equal(Number(document.getElementById('current-floor').textContent), currentFloor);
    return { start: key(entrance), end: key(stairs) };
}

test('100 seeded 10-floor games: random, distinct and reachable endpoints', () => {
    const game = createGame(123456);
    const starts = new Set();
    const ends = new Set();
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
        }
    }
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

test('Walking onto stairs advances to a new floor; final crown wins', () => {
    const game = createGame(987654);
    game.state.player.hp = 17;
    let previous;
    for (let floor = 1; floor <= 10; floor++) {
        assert.equal(game.state.currentFloor, floor);
        assert.equal(game.state.player.hp, 17);
        previous = verifyFloor(game, previous);
        const { grid, monsters, items, entrance, stairs } = game.state;
        // Remove encounters to isolate the real movement/transition logic.
        for (const entity of [...monsters, ...items]) grid[entity.y][entity.x] = 'empty';
        game.state.monsters = [];
        game.state.items = [];
        const path = findPath(grid, entrance, stairs);
        for (let i = 1; i < path.length; i++) {
            const dx = path[i].x - path[i - 1].x;
            const dy = path[i].y - path[i - 1].y;
            game.run(`movePlayer(${dx}, ${dy})`);
        }
    }
    assert.equal(game.document.getElementById('win-modal').style.display, 'flex');
    assert.equal(game.state.currentFloor, 10);
});
