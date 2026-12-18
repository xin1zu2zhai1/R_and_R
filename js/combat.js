// 戦闘ターン・タイマー・成長・終了処理

// 戦闘進行のタイマーは常に1件。終了・リトライ時に無効化する。
let battleTimer = null;
let battleSequence = 0;

function setBattlePhase(phase) {
    gameState.battlePhase = phase;
    const ready = gameState.mode === 'battle' && phase === 'ready';
    if (ready) {
        const tactics = gameState.combatTactics;
        tactics.intent = planEnemyAction(gameState.currentMonster, tactics.turn + 1);
    }
    updateBattleTactics();
    for (const button of [attackBtn, defendBtn, fleeBtn]) {
        button.disabled = !ready;
    }
    battleStatusEl.textContent = ready ? '行動を選択してください。'
        : phase === 'resolving' ? 'ターン処理中…'
        : phase ? '戦闘終了処理中…' : '';
}

function beginBattleAction() {
    if (gameState.mode !== 'battle' || gameState.battlePhase !== 'ready' ||
        !gameState.currentMonster || gameState.currentMonster.hp <= 0 ||
        gameState.player.hp <= 0) return false;
    setBattlePhase('resolving');
    const effects = resolvePlayerStatuses();
    if (gameState.player.hp <= 0) {
        setBattlePhase('defeat-pending');
        scheduleBattleStep(gameOver, 500);
        return false;
    }
    return effects;
}

function scheduleBattleStep(callback, delay) {
    if (battleTimer !== null) clearTimeout(battleTimer);
    const sequence = battleSequence;
    battleTimer = setTimeout(() => {
        if (sequence !== battleSequence || gameState.mode !== 'battle') return;
        battleTimer = null;
        callback();
    }, delay);
}

function finishBattle(nextMode = 'explore') {
    if (battleTimer !== null) clearTimeout(battleTimer);
    battleTimer = null;
    battleSequence++;
    gameState.currentMonster = null;
    gameState.combatTactics = null;
    gameState.isDefending = false;
    gameState.mode = nextMode;
    setBattlePhase(null);
    battleModal.style.display = 'none';
}

// 戦闘の初期化
function initBattle(monster) {
    if (gameState.mode !== 'explore' || gameState.player.hp <= 0 ||
        !gameState.monsters.includes(monster) || monster.hp <= 0) return;
    gameState.mode = 'battle';
    battleSequence++;
    // マップ上と同じ個体を参照する。逃走しても敵の消耗は保持する。
    gameState.currentMonster = monster;
    gameState.combatTactics = freshCombatTactics();
    gameState.isDefending = false;
    setBattlePhase('ready');

    playBattleSound('init');

    // 戦闘UI更新
    battlePlayerHpEl.textContent = gameState.player.hp;
    battlePlayerMaxHpEl.textContent = gameState.player.maxHp;
    battlePlayerAttackEl.textContent = gameState.player.attack;
    battlePlayerDefenseEl.textContent = gameState.player.defense;

    battleMonsterNameEl.textContent = monster.name;
    battleMonsterHpEl.textContent = monster.hp;
    battleMonsterMaxHpEl.textContent = monster.maxHp;
    battleMonsterAttackEl.textContent = monster.attack;
    battleMonsterDefenseEl.textContent = monster.defense;

    // モンスター画像を表示
    const monsterType = getMonsterTypeFromSymbol(monster.symbol);
    const monsterImageContainer = document.getElementById('monster-image-container');
    monsterImageContainer.innerHTML = monsterSVGs[monsterType] || '';

    // 戦闘ログクリア
    battleLogEl.innerHTML = '';
    battleResultEl.textContent = '';
    battleResultEl.style.color = '';

    // ログの初期メッセージ
    addBattleLog(`${monster.name}が現れた！`);

    // 戦闘モーダルを表示
    battleModal.style.display = 'flex';
}

// 戦闘ログにメッセージを追加
function addBattleLog(message) {
    const logEntry = document.createElement('div');
    logEntry.textContent = message;
    logEntry.style.marginBottom = "4px";
    logEntry.style.borderBottom = "1px solid #333";
    logEntry.style.paddingBottom = "2px";
    battleLogEl.appendChild(logEntry);
    battleLogEl.scrollTop = battleLogEl.scrollHeight;
}

// プレイヤーの攻撃（命中率の導入）
function playerAttack() {
    const effects = beginBattleAction();
    if (!effects) return;
    if (effects.paralyzed) {
        addBattleLog('麻痺で攻撃できなかった！');
        scheduleBattleStep(monsterAttack, 800);
        return;
    }

    const hitChance = weaponHitChance();
    const isHit = Math.random() < hitChance;

    if (isHit) {
        // 命中時の処理
        const damage = weaponAttackDamage(gameState.currentMonster, effects.cursed);
        gameState.currentMonster.hp = Math.max(0, gameState.currentMonster.hp - damage);

        // ヒット音再生
        playBattleSound('playHit');

        // ログ表示
        addBattleLog(`あなたの攻撃！${gameState.currentMonster.name}に${damage}ダメージ！`);

        // モンスターのHPを更新
        updateBattleHealth();
        updateBattleTactics();

        // 攻撃アニメーション
        playMonsterHitAnimation();

        // モンスターが倒れたか確認
        if (gameState.currentMonster.hp <= 0) {
            setBattlePhase('victory-pending');
            scheduleBattleStep(monsterDefeated, 600);
            return; // 倒した場合は反撃なし
        }
    } else {
        // ミス時の処理
        // ミス音再生
        playBattleSound('playMiss');

        // 回避アニメーション
        playMonsterDodgeAnimation();

        addBattleLog(`攻撃は${gameState.currentMonster.name}にかわされた！`);
    }

    // モンスターの反撃（ヒットしてもミスしても反撃は来る）
    scheduleBattleStep(monsterAttack, 800);
}

// 防御
function playerDefend() {
    if (!beginBattleAction()) return;
    gameState.isDefending = true;
    addBattleLog('防御の構えをとった！(被ダメージ半減)');

    // モンスターの攻撃
    scheduleBattleStep(monsterAttack, 500);
}

// 逃げる
function tryFlee() {
    if (!beginBattleAction()) return;
    // 逃げる成功確率（70%）
    if (Math.random() < 0.7) {
        playBattleSound('playMiss'); // 逃走時もスウィッシュ音
        addBattleLog('うまく逃げ出した！');

        setBattlePhase('flee');
        scheduleBattleStep(() => finishBattle(), 1000);
    } else {
        addBattleLog('逃げられない！');

        // モンスターの攻撃（逃げ失敗ペナルティ）
        scheduleBattleStep(monsterAttack, 500);
    }
}

// モンスターの攻撃（こちらも命中率を導入）
function monsterAttack() {
    if (gameState.mode !== 'battle' || gameState.battlePhase !== 'resolving' ||
        !gameState.currentMonster || gameState.currentMonster.hp <= 0 ||
        gameState.player.hp <= 0) return;

    const tactics = gameState.combatTactics;
    const intent = tactics.intent;
    const monster = gameState.currentMonster;
    const player = gameState.player;
    const guarding = gameState.isDefending;
    gameState.isDefending = false;
    tactics.turn++;

    playMonsterAttackAnimation();
    if (Math.random() < 0.85) {
        let damage = Math.max(1, monster.attack - player.defense) + intent.bonus;
        if (guarding) {
            damage = Math.max(1, Math.floor(damage / 2));
            addBattleLog('ガード成功！ダメージを軽減した！');
        }
        playBattleSound('playHit');
        const before = player.hp;
        player.hp = Math.max(0, player.hp - damage);
        const taken = before - player.hp;
        addBattleLog(intent.special
            ? `${monster.name}の「${intent.name}」！${taken}のダメージ！`
            : `${monster.name}の攻撃！${taken}のダメージを受けた！`);

        if (intent.special && guarding && player.hp > 0) {
            tactics.riposte = true;
            addBattleLog('特殊攻撃を防いだ！ 次の命中攻撃で反撃ダメージ+5。');
        } else if (intent.special && player.hp > 0) {
            inflictStatus(intent.status, intent.duration);
            if (intent.drain) {
                const healed = Math.min(intent.drain, taken, monster.maxHp - monster.hp);
                monster.hp += healed;
                if (healed > 0) addBattleLog(`${monster.name}が吸血でHPを${healed}回復した！`);
            }
        }
        updateBattleHealth();
        updateBattleTactics();
        if (player.hp <= 0) {
            setBattlePhase('defeat-pending');
            scheduleBattleStep(gameOver, 500);
            return;
        }
    } else {
        playBattleSound('playMiss');
        addBattleLog(`${monster.name}の${intent.name}を回避した！`);
        // Defense also prepares a counter when the telegraphed special misses.
        if (guarding && intent.special) {
            tactics.riposte = true;
            addBattleLog('特殊攻撃に備えた！ 次の命中攻撃で反撃ダメージ+5。');
        }
    }
    // 敵の攻撃アニメーションが終わるまで次の入力を許可しない。
    scheduleBattleStep(() => setBattlePhase('ready'), 500);
}

// モンスターを倒した
function monsterDefeated() {
    const monster = gameState.currentMonster;
    if (gameState.mode !== 'battle' || gameState.battlePhase !== 'victory-pending' ||
        !monster || monster.hp > 0 || !gameState.monsters.includes(monster)) return;
    setBattlePhase('victory'); // 報酬処理は一度だけ

    // 撃破アニメーション
    playMonsterDefeatAnimation();

    addBattleLog(`${monster.name}を倒した！`);

    // 報酬決定
    const rewards = getMonsterRewards(monster);

    const player = gameState.player;
    player.xp = rewards.nextXp;
    player.level = rewards.nextLevel;
    addBattleLog(`経験値を${rewards.xpEarned}獲得！`);
    if (rewards.hp > 0) {
        player.maxHp += rewards.hp;
        // 最大HPの増加分だけ現在HPも増やす。全回復はしない。
        player.hp = Math.min(player.maxHp, player.hp + rewards.hp);
        player.attack += rewards.attack;
        player.defense += rewards.defense;
        addBattleLog(`レベル${player.level}に上昇！ HP+${rewards.hp} 攻撃+${rewards.attack} 防御+${rewards.defense}`);
    }

    // UIの更新
    updatePlayerStats();

    // 勝利表示
    battleResultEl.textContent = 'YOU WIN!';

    // モンスターをマップから削除
    gameState.grid[monster.y][monster.x] = 'empty';
    gameState.monsters = gameState.monsters.filter(m => m !== monster);
    if (monster.isBoss && gameState.currentFloor === gameState.maxFloor) {
        gameState.bossDefeated = true;
        addBattleLog('王冠の封印が解けた！');
    }

    // グリッドを再描画
    renderGrid();

    // 戦闘終了（アニメーションの後に）
    scheduleBattleStep(() => {
        finishBattle();
        addMessage(`${monster.name}を倒しました！`);
        if (monster.isBoss) addMessage('王冠を取り戻せるようになった！');
    }, 2000);
}

// 撃破報酬は運任せの能力値上昇から、確定経験値と段階的なレベルアップに変更。
function getMonsterRewards(monster) {
    const xpEarned = 2 + monster.type;
    let nextLevel = gameState.player.level;
    let nextXp = gameState.player.xp + xpEarned;
    let levels = 0;
    while (nextXp >= xpForNextLevel(nextLevel)) {
        nextXp -= xpForNextLevel(nextLevel);
        nextLevel++;
        levels++;
    }
    return {
        xpEarned, nextLevel, nextXp,
        hp: levels * levelUpStats.hp,
        attack: levels * levelUpStats.attack,
        defense: levels * levelUpStats.defense
    };
}

// ゲームオーバー
function gameOver() {
    if (gameState.mode !== 'battle' || gameState.battlePhase !== 'defeat-pending' ||
        gameState.player.hp > 0) return;
    setBattlePhase('defeat');
    battleResultEl.textContent = 'YOU DIED...';
    battleResultEl.style.color = "#e25a4a";

    // 少し待ってからゲームオーバーモーダルを表示
    scheduleBattleStep(() => {
        finishBattle('dead');
        deathFloorEl.textContent = gameState.currentFloor;
        deathModal.style.display = 'flex';
    }, 2000);
}

// ゲームクリア
function winGame() {
    if (gameState.mode !== 'explore' || gameState.player.hp <= 0 ||
        gameState.currentFloor !== gameState.maxFloor || !gameState.bossDefeated) return;
    gameState.mode = 'won';
    winFloorEl.textContent = gameState.currentFloor;
    winModal.style.display = 'flex';
}

