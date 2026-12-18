// バージョン付き手動セーブ。信頼できない保存データは検証してから反映する。
const saveKey = 'ruins-and-revenant.save';
const saveVersion = 1;
const savedFields = [
    'grid', 'memoryMap', 'rooms', 'roomConnections', 'player', 'monsters',
    'items', 'traps', 'secretRoom', 'floorEvent', 'runStats', 'currentFloor', 'entrance', 'stairs', 'bossDefeated'
];

function saveFeedback(message) {
    for (const id of ['save-status', 'death-save-status', 'win-save-status']) {
        document.getElementById(id).textContent = message;
    }
}

function makeSaveSnapshot() {
    return {
        version: saveVersion,
        savedAt: new Date().toISOString(),
        gridSize: gameState.gridSize,
        maxFloor: gameState.maxFloor,
        state: Object.fromEntries(savedFields.map(key => [key, gameState[key]]))
    };
}

// 検証中に現在のゲーム状態を書き換えない。
function validateSave(snapshot) {
    const fail = () => { throw new Error('Invalid save data'); };
    const check = condition => { if (!condition) fail(); };
    const integer = (n, min, max) => Number.isSafeInteger(n) && n >= min && n <= max;
    const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
    check(record(snapshot) && snapshot.version === saveVersion &&
        snapshot.gridSize === gameState.gridSize && snapshot.maxFloor === gameState.maxFloor &&
        typeof snapshot.savedAt === 'string' && Number.isFinite(Date.parse(snapshot.savedAt)));
    const s = snapshot.state;
    check(record(s));
    const n = snapshot.gridSize, maxFloor = snapshot.maxFloor;
    const point = p => record(p) && integer(p.x, 1, n - 2) && integer(p.y, 1, n - 2);
    const key = p => p.x + ',' + p.y;
    const matrix = (m, allowed) => Array.isArray(m) && m.length === n &&
        m.every(row => Array.isArray(row) && row.length === n && row.every(v => allowed.includes(v)));
    const tile = p => s.grid[p.y][p.x];
    check(integer(s.currentFloor, 1, maxFloor) && typeof s.bossDefeated === 'boolean');
    check(matrix(s.grid, ['wall','empty','player','monster','item','stairs','crown']));
    check(matrix(s.memoryMap, [null,'wall','empty','stairs','crown','item:H','item:W','item:A','item:B','item:P','trap','wall:crack','event:spring','event:altar','event:library']));
    for (let i = 0; i < n; i++) {
        check(s.grid[0][i] === 'wall' && s.grid[n-1][i] === 'wall' &&
            s.grid[i][0] === 'wall' && s.grid[i][n-1] === 'wall');
    }
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        const remembered = s.memoryMap[y][x], actual = s.grid[y][x];
        if (remembered !== null) {
            check((['wall','wall:crack'].includes(remembered)) === (actual === 'wall'));
            if (remembered === 'stairs' || remembered === 'crown') check(remembered === actual);
        }
    }
    check(point(s.entrance) && point(s.stairs) &&
        Math.max(Math.abs(s.entrance.x-s.stairs.x), Math.abs(s.entrance.y-s.stairs.y)) >= 6);
    const exit = s.currentFloor === maxFloor ? 'crown' : 'stairs';
    check(tile(s.entrance) !== 'wall' && tile(s.stairs) === exit);
    check(s.grid.flat().filter(c => c === 'stairs' || c === 'crown').length === 1);

    // 装備・消耗品は既知の定義と一致し、能力値は成長と装備から整合すること。
    const validItem = item => record(item) && allItemTypes.some(def =>
        Object.keys(def).every(k => item[k] === def[k]));
    const p = s.player;
    check(point(p) && tile(p) === 'player' && s.grid.flat().filter(c => c === 'player').length === 1);
    check(integer(p.level, 1, 100) && integer(p.xp, 0, xpForNextLevel(p.level)-1));
    check(record(p.equipment) && Array.isArray(p.inventory) && p.inventory.length <= n*n*maxFloor &&
        p.inventory.every(validItem));
    for (const slot of ['weapon','armor']) {
        check(p.equipment[slot] === null || (validItem(p.equipment[slot]) && p.equipment[slot].type === slot));
    }
    check(p.maxHp === 20 + (p.level-1)*levelUpStats.hp && integer(p.hp, 1, p.maxHp));
    check(p.attack === 5 + (p.level-1)*levelUpStats.attack + (p.equipment.weapon?.attackBonus || 0));
    check(p.defense === 2 + (p.level-1)*levelUpStats.defense + (p.equipment.armor?.defenseBonus || 0));

    const occupied = new Set([key(p), key(s.stairs)]);
    const validateEntity = (entity, kind) => {
        check(point(entity) && tile(entity) === kind && !occupied.has(key(entity)));
        occupied.add(key(entity));
    };
    check(Array.isArray(s.monsters) && s.monsters.length <= 5 + Math.floor(s.currentFloor/2));
    let bossCount = 0, midCount = 0;
    for (const m of s.monsters) {
        validateEntity(m, 'monster');
        check(integer(m.type, 0, monsterTypes.length-1) && m.isBoss === (m.type === 6));
        const def = monsterTypes[m.type], depth = m.isBoss || isMidBoss(m) ? 0 : s.currentFloor-1;
        check(m.name === def.name && m.symbol === def.symbol &&
            m.maxHp === Math.floor(def.baseHp*(1+depth*0.17)) &&
            m.attack === Math.floor(def.baseAttack*(1+depth*0.17)) &&
            m.defense === Math.floor(def.baseDefense*(1+depth*0.13)) && integer(m.hp,1,m.maxHp));
        check(['wander','chase','search'].includes(m.aiState) &&
            integer(m.searchTurns,0,monsterBehavior(m).memory));
        check(m.aiState === 'wander'
            ? m.lastSeenPlayer === null && m.searchTurns === 0
            : point(m.lastSeenPlayer) && tile(m.lastSeenPlayer) !== 'wall');
        if(isMidBoss(m)){
            midCount++;check(m.type===midBossFloors[s.currentFloor]&&m.aiState==='wander');
        }
        if (m.isBoss) {
            bossCount++;
            check(Math.abs(m.x-s.stairs.x)+Math.abs(m.y-s.stairs.y) === 1 && m.aiState === 'wander');
        }
    }
    check(bossCount === (s.currentFloor === maxFloor && !s.bossDefeated ? 1 : 0));
    check(!s.bossDefeated || s.currentFloor === maxFloor);
    check(midCount<=1);
    check(Array.isArray(s.items) && s.items.length <= 3 + Math.floor(s.currentFloor/3) + (s.secretRoom?.opened===true ? 1 : 0));
    for (const item of s.items) {
        validateEntity(item, 'item');
        check(validItem(item) && (item.chest === undefined || typeof item.chest === "boolean") &&
            (item.secretReward===undefined||typeof item.secretReward==='boolean'));
    }
    check(s.grid.flat().filter(c=>c==='monster').length===s.monsters.length &&
        s.grid.flat().filter(c=>c==='item').length===s.items.length);

    // Phase-5 v1 saves have no traps field. Do not regenerate hazards when loading.
    const traps = s.traps === undefined ? [] : s.traps;
    check(Array.isArray(traps) && traps.length <= (s.currentFloor >= 3 ? 1 : 0));
    for (const t of traps) check(point(t) && ['empty','monster'].includes(tile(t)) &&
        key(t) !== key(s.entrance));
    check(s.items.filter(i => i.chest).length <= 1);

    // 部屋のメタデータと接続を保つ。全非壁マスも独立に連結性を検証する。
    check(Array.isArray(s.rooms) && s.rooms.length === (s.currentFloor >= 6 ? 15 : 8));
    const secretRoom=s.secretRoom===undefined?null:s.secretRoom;
    const floorEvent=s.floorEvent===undefined?null:s.floorEvent;
    check(secretRoom===null||(record(secretRoom)&&s.currentFloor>=3&&
        integer(secretRoom.roomIndex,2,s.rooms.length-1)&&typeof secretRoom.opened==='boolean'&&
        secretRoom.rewardName===secretRewardNames[s.currentFloor]));
    const contains = (r,q) => q.x >= r.x && q.x < r.x+r.width && q.y >= r.y && q.y < r.y+r.height;
    for (const r of s.rooms) {
        check(point(r) && integer(r.width,2,3) && integer(r.height,2,3) &&
            r.x+r.width < n && r.y+r.height < n && integer(r.row,0,3) && integer(r.col,0,3));
        for (let y=r.y; y<r.y+r.height; y++) for(let x=r.x;x<r.x+r.width;x++) {
            check((s.grid[y][x] === 'wall') === Boolean(secretRoom&&!secretRoom.opened&&s.rooms[secretRoom.roomIndex]===r));
        }
    }
    check(contains(s.rooms[0],s.entrance) && contains(s.rooms[1],s.stairs));
    check(Array.isArray(s.roomConnections) && s.roomConnections.length >= s.rooms.length-1 &&
        s.roomConnections.length <= s.rooms.length+1);
    for (const c of s.roomConnections) {
        check(record(c) && integer(c.from,0,s.rooms.length-1) && integer(c.to,0,s.rooms.length-1) &&
            c.from !== c.to && typeof c.extra === 'boolean' && Array.isArray(c.cells) &&
            c.cells.length >= 3 && c.cells.length <= n && c.cells.every(q => point(q)));
        check(contains(s.rooms[c.from],c.cells[0]) && contains(s.rooms[c.to],c.cells.at(-1)));
        check(Math.abs(s.rooms[c.from].row-s.rooms[c.to].row)+Math.abs(s.rooms[c.from].col-s.rooms[c.to].col)===1);
        check(c.cells.every(q=>q.x===c.cells[0].x)||c.cells.every(q=>q.y===c.cells[0].y));
        check(c.cells.every(q=>key(q)!==key(s.stairs)&&!s.rooms.some((r,i)=>i!==c.from&&i!==c.to&&contains(r,q))));
        check(c.cells.slice(1,-1).every(q=>!s.rooms.some(r=>contains(r,q))));
        check(new Set(c.cells.map(key)).size===c.cells.length);
        for(let i=1;i<c.cells.length;i++) check(Math.abs(c.cells[i].x-c.cells[i-1].x)+Math.abs(c.cells[i].y-c.cells[i-1].y)===1);
    }
    const geometry=secretRoom?secretGeometry(s.rooms,s.roomConnections,secretRoom.roomIndex):{sealed:[],doors:[]};
    const sealed=new Set(geometry.sealed.map(key));
    const doorKeys=new Set(geometry.doors.map(key));
    if(secretRoom){
        check(geometry.doors.length>0);
        for(const q of geometry.sealed)check((tile(q)==='wall')===!secretRoom.opened);
        // No corridor metadata may grant permission to carve a different ordinary room.
        for(const q of geometry.sealed)check(!s.rooms.some((r,i)=>i!==secretRoom.roomIndex&&contains(r,q)));
    }
    for(const c of s.roomConnections)for(const q of c.cells)check(
        (tile(q)==='wall')===Boolean(secretRoom&&!secretRoom.opened&&sealed.has(key(q))));
    for(let y=0;y<n;y++)for(let x=0;x<n;x++)if(s.memoryMap[y][x]==='wall:crack')
        check(secretRoom&&!secretRoom.opened&&doorKeys.has(x+','+y));
    const rewards=s.items.filter(i=>i.secretReward);
    check(rewards.length<=1&&rewards.every(i=>secretRoom?.opened&&i.name===secretRoom.rewardName&&
        i.x===s.rooms[secretRoom.roomIndex].x&&i.y===s.rooms[secretRoom.roomIndex].y));
    check(floorEvent===null||(record(floorEvent)&&point(floorEvent)&&
        floorEvent.kind===eventFloors[s.currentFloor]&&typeof floorEvent.used==='boolean'&&
        ['empty','monster','player'].includes(tile(floorEvent))&&key(floorEvent)!==key(s.entrance)&&
        !traps.some(t=>key(t)===key(floorEvent))));
    const runStats=s.runStats===undefined?null:s.runStats;
    check(runStats===null||(record(runStats)&&typeof runStats.id==='string'&&runStats.id.length>0&&
        runStats.id.length<=100&&typeof runStats.partial==='boolean'&&
        ['turns','defeats','midBosses','secrets','events','consumables'].every(k=>integer(runStats[k],0,10000000))&&
        runStats.midBosses<=runStats.defeats&&runStats.secrets<=10&&runStats.events<=10));
    const seen = new Set([key(p)]), queue = [p];
    for(let i=0;i<queue.length;i++) {
        for(const [dx,dy] of cardinalDirections) {
            const q = {x:queue[i].x+dx,y:queue[i].y+dy};
            if(point(q) && tile(q)!=='wall' && !seen.has(key(q))) {
                seen.add(key(q)); queue.push(q);
            }
        }
    }
    check(seen.size === s.grid.flat().filter(c=>c!=='wall').length);
    return { ...s, traps, secretRoom, floorEvent, runStats };
}

function saveGame() {
    if (gameState.mode !== 'explore' || gameState.player.hp <= 0) {
        saveFeedback('セーブは探索中のみ可能です。');
        return false;
    }
    try {
        const snapshot = makeSaveSnapshot();
        validateSave(snapshot);
        window.localStorage.setItem(saveKey, JSON.stringify(snapshot));
        saveFeedback(`第${gameState.currentFloor}階層のデータを保存しました。`);
        return true;
    } catch (error) {
        saveFeedback('保存できませんでした。ブラウザの保存設定を確認してください。');
        return false;
    }
}

function loadGame(confirmReplace = false) {
    if (!['explore','dead','won'].includes(gameState.mode)) {
        saveFeedback('戦闘中・インベントリ表示中はロードできません。');
        return false;
    }
    let snapshot, data;
    try {
        const raw = window.localStorage.getItem(saveKey);
        if (raw === null) { saveFeedback('保存データがありません。'); return false; }
        if (raw.length > 131072) throw new Error('Oversized save');
        snapshot = JSON.parse(raw);
        data = validateSave(snapshot);
    } catch (error) {
        saveFeedback('保存データを読み込めません。破損・非対応形式、またはブラウザの保存設定を確認してください。');
        return false;
    }
    if (confirmReplace && gameState.mode === 'explore' && typeof window.confirm === 'function' &&
        !window.confirm('保存時点に戻ります。現在の未保存の進行は失われます。よろしいですか？')) return false;

    // タイマーやモーダルを初期化してから、検証済みデータだけを反映。
    finishBattle('explore');
    inventoryModal.style.display = 'none';
    deathModal.style.display = 'none';
    winModal.style.display = 'none';
    battleResultEl.textContent = '';
    battleResultEl.style.color = '';
    for (const field of savedFields) gameState[field] = data[field];
    if(!gameState.runStats)gameState.runStats=newRunStats(true);
    renderScores();
    gameState.visibilityMap = Array.from({length:gameState.gridSize},()=>Array(gameState.gridSize).fill(false));
    updateVisibility();
    updatePlayerStats();
    renderGrid();
    messageLog.innerHTML = '';
    addMessage(`第${gameState.currentFloor}階層から再開しました。`);
    saveFeedback(`第${gameState.currentFloor}階層のデータを読み込みました。`);
    return true;
}
