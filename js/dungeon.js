// 地形・部屋・通路・敵とアイテムの初期配置

// 直前のフロアと同じ座標を避け、8方向移動でも近すぎない位置を選ぶ。
function selectFloorEndpoints() {
    const cells = [];
    for (let y = 1; y < gameState.gridSize - 1; y++) {
        for (let x = 1; x < gameState.gridSize - 1; x++) {
            cells.push({ x, y });
        }
    }

    const samePosition = (a, b) => b && a.x === b.x && a.y === b.y;
    const pick = candidates => candidates[Math.floor(Math.random() * candidates.length)];
    const minDistance = Math.floor((gameState.gridSize - 2) / 2);
    const starts = cells.filter(cell => !samePosition(cell, gameState.entrance));
    const start = pick(starts);
    const exits = cells.filter(cell =>
        !samePosition(cell, gameState.stairs) &&
        Math.max(Math.abs(cell.x - start.x), Math.abs(cell.y - start.y)) >= minDistance
    );
    return { start, end: pick(exits) };
}

// 部屋と通路によるダンジョン生成。最初は全マスを壁にし、必要な部分だけ掘る。
function resetDungeonGrid() {
    const n = gameState.gridSize;
    gameState.grid = Array.from({ length: n }, () => Array(n).fill('wall'));
    gameState.visibilityMap = Array.from({ length: n }, () => Array(n).fill(false));
    gameState.memoryMap = Array.from({ length: n }, () => Array(n).fill(null));
    gameState.rooms = [];
    gameState.roomConnections = [];
    gameState.traps = [];
    gameState.secretRoom = null;
    gameState.floorEvent = null;
}

// 内周13マスに幅2〜3、間隔1以上の4区画を配置する。
// 座標抽選済みの入口・出口を両方含められる区画列の中から選ぶ。
const roomBandCache = new Map();
function chooseRoomBands(a, b, simple) {
    const n = gameState.gridSize;
    if (!roomBandCache.has(n)) {
        const layouts = [];
        function enumerate(next, bands) {
            if (bands.length === 4) {
                layouts.push(bands);
                return;
            }
            const remaining = 3 - bands.length;
            for (let pos = next; pos < n - 1; pos++) {
                for (const size of [2, 3]) {
                    if (pos + size - 1 + remaining * 3 >= n - 1) continue;
                    enumerate(pos + size + 1, [...bands, { pos, size }]);
                }
            }
        }
        enumerate(1, []);
        roomBandCache.set(n, layouts);
    }
    const covers = (bands, coord) => bands.some(band =>
        band.pos <= coord && coord < band.pos + band.size);
    const candidates = roomBandCache.get(n).filter(bands => covers(bands, a) && covers(bands, b));
    return simple ? candidates[0] : candidates[Math.floor(Math.random() * candidates.length)];
}

function roomTargetCount() {
    return gameState.currentFloor >= 6 ? 15 : 8;
}

// 4×4の区画格子から、入口・出口を含む連結した8/15部屋を選ぶ。
// 座標を区画に固定せず、区画の位置と幅そのものも毎階変える。
function chooseCompactRooms(start, end, simple) {
    const columns = chooseRoomBands(start.x, end.x, simple);
    const rows = chooseRoomBands(start.y, end.y, simple);
    const slots = rows.flatMap((row, r) => columns.map((column, c) => ({
        x: column.pos, y: row.pos, width: column.size, height: row.size,
        row: r, col: c
    })));
    const slotAt = point => slots.find(slot =>
        point.x >= slot.x && point.x < slot.x + slot.width &&
        point.y >= slot.y && point.y < slot.y + slot.height);
    const first = slotAt(start), last = slotAt(end);
    const pick = options => simple ? options[0] : options[Math.floor(Math.random() * options.length)];
    const neighbors = slot => slots.filter(other =>
        Math.abs(slot.row - other.row) + Math.abs(slot.col - other.col) === 1);
    const distance = (a, b) => Math.abs(a.row - b.row) + Math.abs(a.col - b.col);
    const chosen = new Set([first, last]);
    let slot = first;
    while (slot !== last) {
        slot = pick(neighbors(slot).filter(next => distance(next, last) < distance(slot, last)));
        chosen.add(slot);
    }
    const target = roomTargetCount();
    // 序盤も必ず迂回路の候補が残るよう、入口・出口を結ぶ経路と
    // 重なる2×2の区画を選ぶ（最長経路7部屋でも8部屋以内に収まる）。
    if (target === 8) {
        const squares = [];
        for (let r = 0; r < 3; r++) {
            for (let c = 0; c < 3; c++) {
                const square = slots.filter(s => s.row >= r && s.row <= r + 1 &&
                    s.col >= c && s.col <= c + 1);
                if (square.some(s => chosen.has(s)) && new Set([...chosen, ...square]).size <= target) {
                    squares.push(square);
                }
            }
        }
        for (const s of pick(squares)) chosen.add(s);
    }
    while (chosen.size < target) {
        const frontier = slots.filter(s => !chosen.has(s) && neighbors(s).some(n => chosen.has(n)));
        chosen.add(pick(frontier));
    }
    return [...chosen];
}

function carveRoom(room) {
    for (let y = room.y; y < room.y + room.height; y++) {
        for (let x = room.x; x < room.x + room.width; x++) gameState.grid[y][x] = 'empty';
    }
}

// 隣接区画の向かい合う壁を1マス幅の直線通路で結ぶ。
// 階段/王冠のマスを出入口に使わないので、そのマスが通行を遮らない。
function corridorPath(from, to, end, simple) {
    const horizontal = from.row === to.row;
    const origin = horizontal ? from.y : from.x;
    const size = horizontal ? from.height : from.width;
    const choices = Array.from({ length: size }, (_, i) => origin + i)
        .filter(coord => {
            const doorOnEnd = room => end.x >= room.x && end.x < room.x + room.width &&
                end.y >= room.y && end.y < room.y + room.height &&
                coord === (horizontal ? end.y : end.x);
            return !doorOnEnd(from) && !doorOnEnd(to);
        });
    const coord = simple ? choices[0] : choices[Math.floor(Math.random() * choices.length)];
    const forward = horizontal ? from.x < to.x : from.y < to.y;
    let n = horizontal
        ? (forward ? from.x + from.width - 1 : from.x)
        : (forward ? from.y + from.height - 1 : from.y);
    const last = horizontal
        ? (forward ? to.x : to.x + to.width - 1)
        : (forward ? to.y : to.y + to.height - 1);
    const cells = [];
    while (true) {
        cells.push(horizontal ? { x: n, y: coord } : { x: coord, y: n });
        if (n === last) break;
        n += forward ? 1 : -1;
    }
    return cells;
}

function carveConnection(from, to, cells, extra = false) {
    for (const { x, y } of cells) gameState.grid[y][x] = 'empty';
    gameState.roomConnections.push({ from, to, extra, cells });
}

function connectRooms(rooms, end, simple) {
    // 隣接区画同士の短い通路をPrim法で連結し、未使用の辺を迂回路にする。
    const edges = [];
    for (let from = 0; from < rooms.length; from++) {
        for (let to = from + 1; to < rooms.length; to++) {
            const a = rooms[from], b = rooms[to];
            if (Math.abs(a.row - b.row) + Math.abs(a.col - b.col) !== 1) continue;
            edges.push({ from, to, cells: corridorPath(a, b, end, simple) });
        }
    }
    const connected = new Set([0]);
    const remaining = [...edges];
    const pick = options => simple ? options[0] : options[Math.floor(Math.random() * options.length)];
    const carve = (edge, extra = false) => {
        carveConnection(edge.from, edge.to, edge.cells, extra);
        remaining.splice(remaining.indexOf(edge), 1);
    };
    while (connected.size < rooms.length) {
        const candidates = remaining.filter(e => connected.has(e.from) !== connected.has(e.to));
        const shortest = Math.min(...candidates.map(e => e.cells.length));
        const edge = pick(candidates.filter(e => e.cells.length === shortest));
        connected.add(edge.from);
        connected.add(edge.to);
        carve(edge);
    }
    // 予備生成でも同数の部屋を使う。通常生成では迂回路を追加する。
    if (simple) return;
    const extraCount = gameState.currentFloor >= 6 ? 2 : 1;
    for (let i = 0; i < extraCount && remaining.length; i++) {
        carve(pick(remaining), true);
    }
}

function buildDungeonLayout(start, end, simple = false) {
    resetDungeonGrid();
    const rooms = chooseCompactRooms(start, end, simple);
    gameState.rooms = rooms;
    rooms.forEach(carveRoom);
    connectRooms(rooms, end, simple);
    gameState.player.x = start.x;
    gameState.player.y = start.y;
    gameState.stairs = { ...end };
    gameState.grid[start.y][start.x] = 'player';
    gameState.grid[end.y][end.x] = gameState.currentFloor === gameState.maxFloor ? 'crown' : 'stairs';
    placeSecretRoom();
    placeMonsters();
    placeItems();
}

// 通常生成と予備生成は同じランダムな入口・出口を使う。
function generateGrid(start, end) {
    buildDungeonLayout(start, end);
}

// 通常敵の階層補正を緩やかにし、ボスは専用ステータスを使う。
function createMonster(typeIndex, x, y, isBoss = false) {
    const monsterType = monsterTypes[typeIndex];
    const depth = isBoss || isMidBoss({type:typeIndex}) ? 0 : gameState.currentFloor - 1;
    const hp = isBoss ? monsterType.baseHp : Math.floor(monsterType.baseHp * (1 + depth * 0.17));
    return {
        x, y, type: typeIndex, name: monsterType.name,
        hp, maxHp: hp,
        attack: isBoss ? monsterType.baseAttack : Math.floor(monsterType.baseAttack * (1 + depth * 0.17)),
        defense: isBoss ? monsterType.baseDefense : Math.floor(monsterType.baseDefense * (1 + depth * 0.13)),
        symbol: monsterType.symbol,
        isBoss,
        aiState: 'wander',
        lastSeenPlayer: null,
        searchTurns: 0
    };
}

// 王冠を通らずに入口から到達できる、王冠の隣の空きマスを探す。
// 通常敵・アイテムより先に配置するので候補を他の配置が奪わない。
function placeBoss() {
    const { grid, gridSize, player, stairs } = gameState;
    const visited = new Set([`${player.x},${player.y}`]);
    const queue = [{ x: player.x, y: player.y }];
    const candidates = [];
    const directions = [[1, 0], [-1, 0], [0, 1], [0, -1]];

    for (let i = 0; i < queue.length; i++) {
        const { x, y } = queue[i];
        if (grid[y][x] === 'empty' &&
            Math.abs(x - stairs.x) + Math.abs(y - stairs.y) === 1) {
            candidates.push({ x, y });
        }
        for (const [dx, dy] of directions) {
            const nx = x + dx;
            const ny = y + dy;
            const key = `${nx},${ny}`;
            if (nx > 0 && ny > 0 && nx < gridSize - 1 && ny < gridSize - 1 &&
                !visited.has(key) && grid[ny][nx] === 'empty') {
                visited.add(key);
                queue.push({ x: nx, y: ny });
            }
        }
    }

    // 入口から王冠までの4方向経路は通常生成・予備生成とも確保済み。
    // 王冠の手前には必ず到達可能な空きマスがある。
    if (candidates.length === 0) {
        throw new Error('王冠に到達できるボス配置候補がありません。');
    }
    const { x, y } = candidates[Math.floor(Math.random() * candidates.length)];
    const bossType = monsterTypes.findIndex(type => type.symbol === 'R');
    gameState.monsters.push(createMonster(bossType, x, y, true));
    grid[y][x] = 'monster';
}

// モンスターの配置
function placeMonsters() {
    gameState.monsters = [];
    if (gameState.currentFloor === gameState.maxFloor) {
        placeBoss();
    }

    // 到達可能な空きマスから重複なく抽選する。入口周辺は安全地帯。
    const monsterCount = 5 + Math.floor(gameState.currentFloor / 2);
    const cells = reachableEmptyCells().filter(c =>
        Math.max(Math.abs(c.x - gameState.player.x), Math.abs(c.y - gameState.player.y)) >= 3
    );
    const midType = midBossFloors[gameState.currentFloor];
    if (midType) {
        // Optional encounter: if the monster tile is excluded, every other tile
        // remains connected, so the mid-boss is never a mandatory bottleneck.
        const candidate = cells.find(q => {
            gameState.grid[q.y][q.x]='wall';
            const connected=validatePath();
            gameState.grid[q.y][q.x]='empty';
            return connected;
        });
        if(candidate) {
            cells.splice(cells.indexOf(candidate),1);
            gameState.monsters.push(createMonster(midType,candidate.x,candidate.y));
            gameState.grid[candidate.y][candidate.x]='monster';
        }
    }
    while (gameState.monsters.length < monsterCount && cells.length) {
        const index = Math.floor(Math.random() * cells.length);
        const { x, y } = cells.splice(index, 1)[0];
        const typeIndex = sampleMonsterType(gameState.currentFloor);
        gameState.monsters.push(createMonster(typeIndex, x, y));
        gameState.grid[y][x] = 'monster';
    }
}

// 入口から王冠・階段を通らずに到達できる空きマスを列挙する。
// 通常敵は撃破可能だが、ボスの向こうには回復・装備を保証しない。
function reachableEmptyCells(includeItems = false) {
    const { grid, gridSize, player, monsters } = gameState;
    const boss = monsters.find(m => m.isBoss);
    const queue = [{ x: player.x, y: player.y }];
    const visited = new Set([`${player.x},${player.y}`]);
    const cells = [];
    const directions = [[1,0],[-1,0],[0,1],[0,-1]];
    for (let i = 0; i < queue.length; i++) {
        const { x, y } = queue[i];
        if (grid[y][x] === 'empty') cells.push({ x, y });
        for (const [dx, dy] of directions) {
            const nx = x + dx, ny = y + dy, key = `${nx},${ny}`;
            if (nx <= 0 || ny <= 0 || nx >= gridSize - 1 || ny >= gridSize - 1 ||
                visited.has(key) || (boss && boss.x === nx && boss.y === ny)) continue;
            if (grid[ny][nx] !== 'empty' && grid[ny][nx] !== 'monster' && !(includeItems && grid[ny][nx]==='item')) continue;
            visited.add(key);
            queue.push({ x: nx, y: ny });
        }
    }
    return cells;
}

function placeItems() {
    gameState.items = [];
    const floor = gameState.currentFloor;
    const itemCount = 3 + Math.floor(floor / 3);
    const cells = reachableEmptyCells();

    // 候補を使うたびに除外し、他のアイテムとの重複を防止する。
    function placeItem(definition, nearEntrance = false) {
        if (!cells.length) return false;
        const near = nearEntrance ? cells.filter(c =>
            Math.max(Math.abs(c.x - gameState.player.x), Math.abs(c.y - gameState.player.y)) <= 1
        ) : [];
        const pool = near.length ? near : cells;
        const cell = pool[Math.floor(Math.random() * pool.length)];
        cells.splice(cells.indexOf(cell), 1);
        gameState.items.push({ ...definition, ...cell });
        gameState.grid[cell.y][cell.x] = 'item';
        return true;
    }

    // 序盤では装備が極端に運頼みにならないよう、入口付近に短剣・革の鎧を各1個保証。
    if (floor === 1) placeItem(itemTypes[2], true);
    if (floor === 2) placeItem(itemTypes[4], true);

    // 毎階層、最低1個の回復アイテムを確保できる。
    const weights = itemWeightsForFloor(floor);
    placeItem(itemTypes[sampleWeightedIndex(weights.slice(0, 2))]);

    while (gameState.items.length < itemCount && cells.length) {
        placeItem(optionalLoot(floor));
    }
    // Guaranteed equipment/healing stays recognisable. One optional item is a chest.
    const guaranteed = floor <= 2 ? 2 : 1;
    if (gameState.items.length > guaranteed) gameState.items.at(-1).chest = true;
}

// One visible, avoidable trap from floor 3. No extra rooms or blocked passageways.
function placeTrap() {
    gameState.traps = [];
    if (gameState.currentFloor < 3) return;
    const candidates = [];
    const { player, grid, rooms } = gameState;
    for (const r of rooms.slice(2)) {
        for (let y = r.y; y < r.y + r.height; y++) {
            for (let x = r.x; x < r.x + r.width; x++) {
                if (grid[y][x] === 'empty' &&
                    Math.abs(x-player.x)+Math.abs(y-player.y) > 2) candidates.push({x,y});
            }
        }
    }
    // Temporarily exclude the candidate from the connectivity test, including the exit.
    while (candidates.length) {
        const [q] = candidates.splice(Math.floor(Math.random()*candidates.length), 1);
        grid[q.y][q.x] = 'wall';
        const avoidable = validatePath();
        grid[q.y][q.x] = 'empty';
        if (avoidable) {
            gameState.traps.push(q);
            return;
        }
    }
}

// 4方向で全ての非壁マスにつながることを検証する。
// 斜めの角抜けを禁止しても入口・出口、部屋・アイテムに到達できる。
function validatePath() {
    const { player, grid, stairs } = gameState;
    const queue = [{ x: player.x, y: player.y }];
    const visited = new Set([`${player.x},${player.y}`]);
    for (let i = 0; i < queue.length; i++) {
        const { x, y } = queue[i];
        for (const [dx, dy] of cardinalDirections) {
            const nx = x + dx, ny = y + dy, key = `${nx},${ny}`;
            if (!isWall(nx, ny) && !visited.has(key)) {
                visited.add(key);
                queue.push({ x: nx, y: ny });
            }
        }
    }
    return visited.has(`${stairs.x},${stairs.y}`) &&
        queue.length === grid.flat().filter(tile => tile !== 'wall').length;
}

// 予備生成も部屋・通路型。単純な連結木で確実に接続する。
function generateSimpleGrid(start, end) {
    buildDungeonLayout(start, end, true);
}

// フロア生成関数の拡張（経路検証を追加）
function generateFloor() {
    gameState.bossDefeated = false;
    // 再生成や予備マップでも同じ入口・出口を使用する
    const { start, end } = selectFloorEndpoints();
    let pathExists = false;
    let attempts = 0;
    const maxAttempts = 5; // 最大試行回数

    while (!pathExists && attempts < maxAttempts) {
        generateGrid(start, end);
        pathExists = validatePath();
        attempts++;
    }

    // 全ての試行で経路が作成できなかった場合、確実に経路が存在するシンプルなマップを生成
    if (!pathExists) {
        generateSimpleGrid(start, end);
    }

    gameState.entrance = start;
    placeTrap();
    placeFloorEvent();
    updatePlayerStats(); // 階層表示も即時更新
    updateVisibility(); // 可視性を更新
    renderGrid();
    addMessage(`フロア ${gameState.currentFloor} に入りました。`);
    if (gameState.currentFloor === gameState.maxFloor) {
        addMessage('レヴナントが王冠を守っている。倒して王冠を取り戻そう！');
    }
}
