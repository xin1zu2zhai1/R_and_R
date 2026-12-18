// 初期化・入力イベント

// ゲームの初期化
function initGame() {
    finishBattle('explore');
    inventoryModal.style.display = 'none';
    deathModal.style.display = 'none';
    winModal.style.display = 'none';
    battleResultEl.textContent = '';
    battleResultEl.style.color = '';
    gameState.bossDefeated = false;

    // プレイヤーの初期化
    gameState.player = createPlayer();
    gameState.runStats = newRunStats();
    renderScores();

    gameState.currentFloor = 1;
    gameState.entrance = null;
    gameState.stairs = { x: 0, y: 0 };

    // 可視性・記憶はフロア生成時に初期化する。
    // UIの更新
    updatePlayerStats();

    // 最初のフロアを生成
    generateFloor();
}

moveNWBtn.addEventListener('click', () => movePlayer(-1, -1));
moveNBtn.addEventListener('click', () => movePlayer(0, -1));
moveNEBtn.addEventListener('click', () => movePlayer(1, -1));
moveWBtn.addEventListener('click', () => movePlayer(-1, 0));
moveWaitBtn.addEventListener('click', waitTurn);
document.getElementById('search-btn').addEventListener('click', searchSecret);
moveEBtn.addEventListener('click', () => movePlayer(1, 0));
moveSWBtn.addEventListener('click', () => movePlayer(-1, 1));
moveSBtn.addEventListener('click', () => movePlayer(0, 1));
moveSEBtn.addEventListener('click', () => movePlayer(1, 1));

// インベントリボタン
inventoryBtn.addEventListener('click', showInventory);
closeInventoryBtn.addEventListener('click', closeInventory);

// 戦闘ボタン
attackBtn.addEventListener('click', playerAttack);
defendBtn.addEventListener('click', playerDefend);
fleeBtn.addEventListener('click', tryFlee);

// リスタートボタン
restartBtn.addEventListener('click', () => {
    if (gameState.mode === 'dead') initGame();
});

// 勝利リスタートボタン
winRestartBtn.addEventListener('click', () => {
    if (gameState.mode === 'won') initGame();
});

// キーボード操作の拡張
document.addEventListener('keydown', (e) => {
    if (gameState.mode === 'battle') {
        // キー長押しによる自動リピートも行動として受け付けない。
        if (['f', 'g', 'r'].includes(e.key.toLowerCase())) {
            e.preventDefault();
            if (e.repeat) return;
        }
        switch (e.key) {
            case 'f':
            case 'F':
                playerAttack();
                break;
            case 'g':
            case 'G':
                playerDefend();
                break;
            case 'r':
            case 'R':
                tryFlee();
                break;
        }
        return; // 戦闘中は移動キーを無効化
    }
    if (gameState.mode === 'inventory') {
        if (e.key === 'Escape' || (!e.repeat && e.key.toLowerCase() === 'i')) {
            e.preventDefault();
            closeInventory();
        }
        return;
    }
    if (gameState.mode !== 'explore') return;

    // 通常の移動操作
    switch (e.key) {
        case 'ArrowUp':
        case 'w':
            movePlayer(0, -1);
            break;
        case 'ArrowDown':
        case 's':
            movePlayer(0, 1);
            break;
        case 'ArrowLeft':
        case 'a':
            movePlayer(-1, 0);
            break;
        case 'ArrowRight':
        case 'd':
            movePlayer(1, 0);
            break;
        case 'q':
            movePlayer(-1, -1);
            break;
        case 'e':
            movePlayer(1, -1);
            break;
        case 'z':
            movePlayer(-1, 1);
            break;
        case 'c':
            movePlayer(1, 1);
            break;
        case 'x':
            waitTurn();
            break;
        case 'p':
        case 'P':
            if(!e.repeat) searchSecret();
            break;
        case 'i':
        case 'I':
            // インベントリ表示
            if (!e.repeat) showInventory();
            break;
    }
});

// セーブ・ロード（探索中のみ保存。終了画面でも保存から再開できる）
document.getElementById('save-btn').addEventListener('click', saveGame);
for (const id of ['load-btn', 'death-load-btn', 'win-load-btn']) {
    document.getElementById(id).addEventListener('click', () => loadGame(true));
}

// ゲーム開始
initGame();
