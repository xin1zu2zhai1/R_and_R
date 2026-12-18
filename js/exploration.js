// 視線・記憶・移動・敵AI

function inBounds(x, y) {
    return x >= 0 && y >= 0 && x < gameState.gridSize && y < gameState.gridSize;
}

function isWall(x, y) {
    return !inBounds(x, y) || gameState.grid[y][x] === 'wall';
}

// マスの中心同士を結ぶ視線。格子の境界を順にたどる（supercover）。
// 最初にぶつかった壁自体は見えるが、その先や壁の角を抜けた先は見えない。
function hasLineOfSight(fromX, fromY, toX, toY) {
    if (!inBounds(fromX, fromY) || !inBounds(toX, toY)) return false;
    const nx = Math.abs(toX - fromX), ny = Math.abs(toY - fromY);
    const sx = Math.sign(toX - fromX), sy = Math.sign(toY - fromY);
    let x = fromX, y = fromY, ix = 0, iy = 0;
    while (ix < nx || iy < ny) {
        const horizontal = (1 + 2 * ix) * ny;
        const vertical = (1 + 2 * iy) * nx;
        if (horizontal === vertical) {
            // 斜めの角をまたぐ場合、両側に遮蔽物がないことを確認する。
            if (isWall(x + sx, y) || isWall(x, y + sy)) return false;
            x += sx; y += sy; ix++; iy++;
        } else if (horizontal < vertical) {
            x += sx; ix++;
        } else {
            y += sy; iy++;
        }
        if (x === toX && y === toY) return true;
        if (isWall(x, y)) return false;
    }
    return true;
}

// 壁越しの斜め移動を禁止する。部屋の出入口や狭い通路を利用して移動する。
function canStep(fromX, fromY, dx, dy) {
    if (!Number.isInteger(dx) || !Number.isInteger(dy) ||
        Math.abs(dx) > 1 || Math.abs(dy) > 1 || (!dx && !dy) ||
        isWall(fromX + dx, fromY + dy)) return false;
    if (dx && dy && (isWall(fromX + dx, fromY) || isWall(fromX, fromY + dy))) return false;
    return true;
}

// 観測時の情報だけを記憶する。見えない敵やプレイヤーの移動は記憶に残さない。
function rememberTile(x, y) {
    const tile = gameState.grid[y][x];
    if (tile === 'item') {
        const item = gameState.items.find(i => i.x === x && i.y === y);
        return item ? `item:${(item.chest || item.secretReward) ? "B" : item.symbol}` : 'empty';
    }
    if (tile === 'wall') return secretDoorAt(x,y) ? 'wall:crack' : 'wall';
    if (tile === 'stairs' || tile === 'crown') return tile;
    if (gameState.traps.some(t => t.x === x && t.y === y)) return 'trap';
    const event=gameState.floorEvent;
    if(event&&!event.used&&event.x===x&&event.y===y)return 'event:'+event.kind;
    return 'empty';
}

function updateVisibility() {
    const { player, visibilityMap, memoryMap } = gameState;
    for (const row of visibilityMap) row.fill(false);
    for (let dy = -playerVisionRadius; dy <= playerVisionRadius; dy++) {
        for (let dx = -playerVisionRadius; dx <= playerVisionRadius; dx++) {
            const x = player.x + dx, y = player.y + dy;
            if (inBounds(x, y) && hasLineOfSight(player.x, player.y, x, y)) {
                visibilityMap[y][x] = true;
                memoryMap[y][x] = rememberTile(x, y);
            }
        }
    }
}

// プレイヤーの移動処理
function movePlayer(dx, dy) {
    if (gameState.mode !== 'explore' || gameState.player.hp <= 0) return false;
    const newX = gameState.player.x + dx;
    const newY = gameState.player.y + dy;

    // 壁・外周に加え、斜めの壁角抜けも禁止する。
    if (!canStep(gameState.player.x, gameState.player.y, dx, dy)) return false;

    gameState.runStats.turns++;
    // 移動先のタイプに応じた処理
    switch (gameState.grid[newY][newX]) {
        case 'wall':
            // 壁には移動できない
            return false;

        case 'monster':
            // モンスターとの戦闘
            const monster = gameState.monsters.find(m => m.x === newX && m.y === newY);
            if (monster) {
                initBattle(monster);
            }
            return false;

        case 'item':
            // アイテムの取得
            const item = gameState.items.find(i => i.x === newX && i.y === newY);
            if (item) {
                pickupItem(item);
                gameState.grid[newY][newX] = 'empty';
                gameState.items = gameState.items.filter(i => i.x !== newX || i.y !== newY);
            }
            break;

        case 'stairs':
            if (gameState.currentFloor < gameState.maxFloor) {
                gameState.currentFloor++;
                generateFloor();
            }
            return false;

        case 'crown':
            if (!gameState.bossDefeated) {
                addMessage('王冠はレヴナントに守られている。先に倒そう！');
                return false;
            }
            winGame();
            return false;
    }

    // 元の位置を空にする
    gameState.grid[gameState.player.y][gameState.player.x] = 'empty';

    // 新しい位置に移動
    gameState.player.x = newX;
    gameState.player.y = newY;
    gameState.grid[newY][newX] = 'player';

    // Traps are map overlays; enemies can walk over them, but only the player triggers them.
    const trap = gameState.traps.findIndex(t => t.x === newX && t.y === newY);
    if (trap >= 0) {
        gameState.traps.splice(trap, 1);
        const damage = gameState.currentFloor >= 6 ? 3 : 2;
        gameState.player.hp = Math.max(0, gameState.player.hp - damage);
        addMessage(`罠が発動！ HP-${damage}（罠は解除された）`);
        updatePlayerStats();
        if (gameState.player.hp === 0) {
            finishBattle('dead');
            deathFloorEl.textContent = gameState.currentFloor;
            deathModal.style.display = 'flex';
            updateVisibility();
            renderGrid();
            return true;
        }
    }

    triggerFloorEvent();

    // 視界の更新
    updateVisibility();

    // モンスターの移動
    moveMonsters();

    // 敵が動いた後の視界・表示を更新する。
    updateVisibility();
    renderGrid();

    return true;
}

// 敵の移動は4方向。壁、アイテム、階段、王冠、他の敵は通過できない。
function monsterCanEnter(x, y, target) {
    if (!inBounds(x, y)) return false;
    const tile = gameState.grid[y][x];
    return tile === 'empty' || (tile === 'player' && x === target.x && y === target.y);
}

// BFSで現在の通行可能なマスから目標までの最短経路の最初の1歩を求める。
function findMonsterStep(monster, target) {
    const queue = [{ x: monster.x, y: monster.y, first: null }];
    const visited = new Set([`${monster.x},${monster.y}`]);
    for (let i = 0; i < queue.length; i++) {
        const current = queue[i];
        if (current.x === target.x && current.y === target.y) return current.first;
        for (const [dx, dy] of cardinalDirections) {
            const x = current.x + dx, y = current.y + dy, key = `${x},${y}`;
            if (visited.has(key) || !monsterCanEnter(x, y, target)) continue;
            visited.add(key);
            queue.push({ x, y, first: current.first || { x, y } });
        }
    }
    return null;
}

function forgetPlayer(monster) {
    monster.aiState = 'wander';
    monster.lastSeenPlayer = null;
    monster.searchTurns = 0;
}

function monsterSeesPlayer(monster) {
    const player = gameState.player;
    return Math.max(Math.abs(player.x - monster.x), Math.abs(player.y - monster.y)) <= monsterBehavior(monster).vision &&
        hasLineOfSight(monster.x, monster.y, player.x, player.y);
}

function moveMonsters() {
    if (gameState.mode !== 'explore') return;
    const player = gameState.player;
    for (const monster of gameState.monsters) {
        if (monster.isBoss || isMidBoss(monster)) continue; // 王冠の番人は移動しない
        const behavior = monsterBehavior(monster);
        let step = null;
        if (monsterSeesPlayer(monster)) {
            if (monster.aiState === 'wander' && gameState.visibilityMap[monster.y][monster.x]) {
                addMessage(`${monster.name}がこちらに気づいた！`);
            }
            monster.aiState = 'chase';
            monster.lastSeenPlayer = { x: player.x, y: player.y };
            monster.searchTurns = behavior.memory;
        } else if (monster.lastSeenPlayer && monster.searchTurns > 0) {
            monster.aiState = 'search';
            monster.searchTurns--;
            if (monster.x === monster.lastSeenPlayer.x && monster.y === monster.lastSeenPlayer.y) {
                forgetPlayer(monster);
            }
        } else {
            forgetPlayer(monster);
        }

        if (monster.aiState === 'chase' || monster.aiState === 'search') {
            // 追跡・捜索時は種類ごとの確率で1歩進む。見失っても現在位置を透視しない。
            if (Math.random() < behavior.chase) step = findMonsterStep(monster, monster.lastSeenPlayer);
        } else if (Math.random() < behavior.wander) {
            // 未発見・捜索終了後の徘徊。空きマスだけを選ぶ。
            const candidates = cardinalDirections.map(([dx, dy]) => ({
                x: monster.x + dx, y: monster.y + dy
            })).filter(c => inBounds(c.x, c.y) && gameState.grid[c.y][c.x] === 'empty');
            if (candidates.length) step = candidates[Math.floor(Math.random() * candidates.length)];
        }

        if (!step) continue;
        if (step.x === player.x && step.y === player.y) {
            // 敵が接触してきた場合も戦闘開始。接触後は他の敵を動かさない。
            addMessage(`${monster.name}が襲いかかってきた！`);
            initBattle(monster);
            break;
        }
        if (gameState.grid[step.y][step.x] !== 'empty') continue;
        gameState.grid[monster.y][monster.x] = 'empty';
        monster.x = step.x;
        monster.y = step.y;
        gameState.grid[monster.y][monster.x] = 'monster';
    }
}

function waitTurn() {
    if (gameState.mode !== 'explore' || gameState.player.hp <= 0) return;
    gameState.runStats.turns++;
    addMessage('その場で待機...');
    moveMonsters();
    updateVisibility();
    renderGrid();
}
