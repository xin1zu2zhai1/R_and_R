// 描画・DOM参照・効果音

// --- サウンド管理 (Web Audio API) ---
const SoundManager = {
    audioCtx: null,

    init: function() {
        if (!this.audioCtx) {
            const AudioContext = window.AudioContext || window.webkitAudioContext;
            if (!AudioContext) return false;
            this.audioCtx = new AudioContext();
        }
        if (this.audioCtx.state === 'suspended') {
            this.audioCtx.resume().catch(() => {});
        }
        return true;
    },

    // 攻撃ヒット音（ザシュッ！）
    playHit: function() {
        if (!this.init()) return;
        const t = this.audioCtx.currentTime;

        // オシレーター（音源）
        const osc = this.audioCtx.createOscillator();
        const gain = this.audioCtx.createGain();

        // ノコギリ波で鋭い音に
        osc.type = 'sawtooth';

        // 周波数を急激に下げて打撃感を出す
        osc.frequency.setValueAtTime(150, t);
        osc.frequency.exponentialRampToValueAtTime(0.01, t + 0.1);

        // 音量エンベロープ（アタックとリリース）
        gain.gain.setValueAtTime(0.3, t);
        gain.gain.exponentialRampToValueAtTime(0.01, t + 0.1);

        osc.connect(gain);
        gain.connect(this.audioCtx.destination);

        osc.start(t);
        osc.stop(t + 0.1);

        // 低音の衝撃音も重ねる
        const osc2 = this.audioCtx.createOscillator();
        const gain2 = this.audioCtx.createGain();
        osc2.type = 'square';
        osc2.frequency.setValueAtTime(50, t);
        osc2.frequency.exponentialRampToValueAtTime(0.01, t + 0.1);
        gain2.gain.setValueAtTime(0.3, t);
        gain2.gain.exponentialRampToValueAtTime(0.01, t + 0.1);
        osc2.connect(gain2);
        gain2.connect(this.audioCtx.destination);
        osc2.start(t);
        osc2.stop(t + 0.1);
    },

    // 攻撃ミス音（ヒュンッ！）
    playMiss: function() {
        if (!this.init()) return;
        const t = this.audioCtx.currentTime;

        const osc = this.audioCtx.createOscillator();
        const gain = this.audioCtx.createGain();

        // 三角波で風切り音っぽく
        osc.type = 'triangle';

        // 高い音から急降下
        osc.frequency.setValueAtTime(800, t);
        osc.frequency.exponentialRampToValueAtTime(200, t + 0.15);

        // 音量は控えめに
        gain.gain.setValueAtTime(0.1, t);
        gain.gain.linearRampToValueAtTime(0, t + 0.15);

        osc.connect(gain);
        gain.connect(this.audioCtx.destination);

        osc.start(t);
        osc.stop(t + 0.15);
    }
};

// モンスターSVGを格納するオブジェクト
const monsterSVGs = {
    slime: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
        <path d="M8 18 L8 22 L10 24 L22 24 L24 22 L24 18 L20 14 L12 14 Z" fill="#5D9CEC" />
        <path d="M11 16 L13 16 L13 18 L11 18 Z" fill="#89B9FF" />
        <path d="M19 16 L21 16 L21 18 L19 18 Z" fill="#89B9FF" />
        <circle cx="12" cy="19" r="1.5" fill="black" />
        <circle cx="20" cy="19" r="1.5" fill="black" />
        <path d="M14 21 L18 21 L18 22 L14 22 Z" fill="#3A5696" />
    </svg>`,

    goblin: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
        <path d="M14 22 L14 24 L18 24 L18 22 L19 22 L20 20 L20 16 L12 16 L12 20 L13 22 Z" fill="#8CC152" />
        <path d="M12 16 L12 12 L14 10 L18 10 L20 12 L20 16 Z" fill="#8CC152" />
        <path d="M12 14 L10 12 L10 14 Z" fill="#8CC152" />
        <path d="M20 14 L22 12 L22 14 Z" fill="#8CC152" />
        <path d="M12 16 L10 18 L8 18 L8 20 L10 20 L12 18 Z" fill="#8CC152" />
        <path d="M20 16 L22 18 L24 18 L24 20 L22 20 L20 18 Z" fill="#8CC152" />
        <rect x="13" y="13" width="2" height="2" fill="#E9573F" />
        <rect x="17" y="13" width="2" height="2" fill="#E9573F" />
        <path d="M15 17 L17 17 L17 19 L15 19 Z" fill="#656D78" />
        <path d="M15 17 L15 18 L16 18 Z" fill="white" />
        <path d="M17 17 L17 18 L16 18 Z" fill="white" />
    </svg>`,

    orc: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
        <path d="M10 24 L22 24 L22 20 L24 16 L24 12 L20 8 L12 8 L8 12 L8 16 L10 20 Z" fill="#A0D468" />
        <path d="M12 24 L12 16 L14 14 L18 14 L20 16 L20 24 Z" fill="#656D78" />
        <path d="M12 20 L20 20 L20 22 L12 22 Z" fill="#8C7757" />
        <circle cx="13" cy="12" r="1.5" fill="#FC6E51" />
        <circle cx="19" cy="12" r="1.5" fill="#FC6E51" />
        <path d="M14 15 L18 15 L18 17 L14 17 Z" fill="#656D78" />
        <path d="M14 15 L14 16 L15 16 Z" fill="white" />
        <path d="M18 15 L18 16 L17 16 Z" fill="white" />
        <path d="M14 8 L18 8 L20 10 L12 10 Z" fill="#656D78" />
        <path d="M24 20 L28 16 L26 14 L22 18 Z" fill="#CCD1D9" />
        <path d="M22 18 L24 20 L24 24 L22 22 Z" fill="#967ADC" />
    </svg>`,

    skeleton: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
        <path d="M12 8 L20 8 L22 10 L22 14 L20 16 L12 16 L10 14 L10 10 Z" fill="#F5F7FA" />
        <rect x="12" y="12" width="3" height="2" fill="black" />
        <rect x="17" y="12" width="3" height="2" fill="black" />
        <rect x="15" y="14" width="2" height="1" fill="black" />
        <path d="M12 22 L20 22 L20 24 L16 26 L12 24 Z" fill="#F5F7FA" />
        <path d="M14 16 L18 16 L18 22 L14 22 Z" fill="#F5F7FA" />
        <path d="M14 18 L18 18" stroke="#E6E9ED" stroke-width="1" />
        <path d="M14 20 L18 20" stroke="#E6E9ED" stroke-width="1" />
        <path d="M14 16 L10 20 L8 24" stroke="#F5F7FA" stroke-width="2" fill="none" />
        <path d="M18 16 L22 20 L24 24" stroke="#F5F7FA" stroke-width="2" fill="none" />
        <path d="M14 24 L12 28" stroke="#F5F7FA" stroke-width="2" fill="none" />
        <path d="M18 24 L20 28" stroke="#F5F7FA" stroke-width="2" fill="none" />
        <path d="M24 24 L28 20 L26 18 L22 22 Z" fill="#CCD1D9" />
        <path d="M22 22 L24 24 L24 26 L22 24 Z" fill="#AAB2BD" />
    </svg>`,

    zombie: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
        <path d="M10 16 L10 20 L12 22 L12 24 L20 24 L20 22 L22 20 L22 16 L20 14 L12 14 L10 16 Z" fill="#A0D468" />
        <path d="M12 8 L20 8 L22 10 L22 14 L20 16 L12 16 L10 14 L10 10 Z" fill="#A0D468" />
        <circle cx="14" cy="12" r="1.5" fill="white" />
        <circle cx="18" cy="12" r="1.5" fill="white" />
        <circle cx="14" cy="12" r="0.75" fill="black" />
        <circle cx="18" cy="12" r="0.75" fill="black" />
        <path d="M14 14 L18 14 L18 15 L14 15 Z" fill="#ED5565" />
        <path d="M10 16 L8 18 L6 20 L6 22 L8 22 L10 20 Z" fill="#A0D468" />
        <path d="M22 16 L24 18 L26 20 L26 22 L24 22 L22 20 Z" fill="#A0D468" />
        <path d="M16 8 L16 10" stroke="#ED5565" stroke-width="1" />
        <path d="M20 12 L22 12" stroke="#ED5565" stroke-width="1" />
        <path d="M10 22 L12 22" stroke="#ED5565" stroke-width="1" />
        <path d="M12 16 L12 20 L14 20 L14 18 L16 18 L16 20 L18 20 L18 18 L20 18 L20 16 Z" fill="#656D78" />
    </svg>`,

    vampire: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
        <path d="M8 16 L8 24 L12 28 L20 28 L24 24 L24 16 L28 20 L28 12 L24 8 L8 8 L4 12 L4 20 Z" fill="#656D78" />
        <rect x="12" y="16" width="8" height="8" fill="#ED5565" />
        <path d="M12 8 L12 16 L20 16 L20 8 Z" fill="#FFCE54" />
        <path d="M12 8 L20 8 L20 10 L12 10 Z" fill="black" />
        <path d="M12 8 L12 12 L10 10 Z" fill="black" />
        <path d="M20 8 L20 12 L22 10 Z" fill="black" />
        <circle cx="14" cy="12" r="1" fill="#FC6E51" />
        <circle cx="18" cy="12" r="1" fill="#FC6E51" />
        <path d="M14 14 L18 14 L18 15 L14 15 Z" fill="#FC6E51" />
        <path d="M14 14 L14 16 L15 15 Z" fill="white" />
        <path d="M18 14 L18 16 L17 15 Z" fill="white" />
        <path d="M12 16 L8 16 L8 20 L10 20 L12 18 Z" fill="#FFCE54" />
        <path d="M20 16 L24 16 L24 20 L22 20 L20 18 Z" fill="#FFCE54" />
    </svg>`,

    revenant: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
        <path d="M10 16 L10 24 L12 26 L20 26 L22 24 L22 16 L20 14 L12 14 Z" fill="#656D78" />
        <path d="M10 16 L8 14 L8 18 L10 20 Z" fill="#AAB2BD" />
        <path d="M22 16 L24 14 L24 18 L22 20 Z" fill="#AAB2BD" />
        <path d="M12 8 L20 8 L22 10 L22 14 L20 16 L12 16 L10 14 L10 10 Z" fill="#AAB2BD" />
        <path d="M12 8 L10 6 L12 4 L14 6 Z" fill="#AAB2BD" />
        <path d="M20 8 L22 6 L20 4 L18 6 Z" fill="#AAB2BD" />
        <circle cx="14" cy="12" r="1.5" fill="#AC92EC" />
        <circle cx="18" cy="12" r="1.5" fill="#AC92EC" />
        <path d="M14 14 L18 14 L16 15 Z" fill="black" />
        <path d="M10 20 L8 22 L8 26 L10 24 Z" fill="#656D78" />
        <path d="M22 20 L24 22 L24 26 L22 24 Z" fill="#656D78" />
        <path d="M6 14 L8 12 L6 10" stroke="#AC92EC" stroke-width="1" fill="none" />
        <path d="M26 14 L24 12 L26 10" stroke="#AC92EC" stroke-width="1" fill="none" />
        <path d="M12 4 L14 2 L16 4 L18 2 L20 4" stroke="#AC92EC" stroke-width="1" fill="none" />
        <path d="M8 26 L6 28 L4 26 L6 24 Z" fill="#CCD1D9" />
        <path d="M6 24 L8 26 L8 28 L6 26 Z" fill="#AAB2BD" />
    </svg>`
};

// DOM要素
const gameGrid = document.getElementById('game-grid');
const messageLog = document.getElementById('message-log');
const playerHpEl = document.getElementById('player-hp');
const playerLevelEl = document.getElementById('player-level');
const playerXpEl = document.getElementById('player-xp');
const playerNextXpEl = document.getElementById('player-next-xp');
const playerMaxHpEl = document.getElementById('player-max-hp');
const playerAttackEl = document.getElementById('player-attack');
const playerDefenseEl = document.getElementById('player-defense');
const currentFloorEl = document.getElementById('current-floor');
const deathModal = document.getElementById('death-modal');
const deathFloorEl = document.getElementById('death-floor');
const restartBtn = document.getElementById('restart-btn');
const winModal = document.getElementById('win-modal');
const winFloorEl = document.getElementById('win-floor');
const winRestartBtn = document.getElementById('win-restart-btn');
const inventoryBtn = document.getElementById('inventory-btn');
const inventoryModal = document.getElementById('inventory-modal');
const inventoryList = document.getElementById('inventory-list');
const equippedWeaponEl = document.getElementById('equipped-weapon');
const equippedArmorEl = document.getElementById('equipped-armor');
const closeInventoryBtn = document.getElementById('close-inventory-btn');
const battleModal = document.getElementById('battle-modal');
const battlePlayerHpEl = document.getElementById('battle-player-hp');
const battlePlayerMaxHpEl = document.getElementById('battle-player-max-hp');
const battlePlayerAttackEl = document.getElementById('battle-player-attack');
const battlePlayerDefenseEl = document.getElementById('battle-player-defense');
const battleMonsterNameEl = document.getElementById('battle-monster-name');
const battleMonsterHpEl = document.getElementById('battle-monster-hp');
const battleMonsterMaxHpEl = document.getElementById('battle-monster-max-hp');
const battleMonsterAttackEl = document.getElementById('battle-monster-attack');
const battleMonsterDefenseEl = document.getElementById('battle-monster-defense');
const battleLogEl = document.getElementById('battle-log');
const attackBtn = document.getElementById('attack-btn');
const defendBtn = document.getElementById('defend-btn');
const fleeBtn = document.getElementById('flee-btn');
const battleResultEl = document.getElementById('battle-result');
const battleStatusEl = document.getElementById('battle-status');

// 移動ボタン
const moveNWBtn = document.getElementById('move-nw');
const moveNBtn = document.getElementById('move-n');
const moveNEBtn = document.getElementById('move-ne');
const moveWBtn = document.getElementById('move-w');
const moveWaitBtn = document.getElementById('move-wait');
const moveEBtn = document.getElementById('move-e');
const moveSWBtn = document.getElementById('move-sw');
const moveSBtn = document.getElementById('move-s');
const moveSEBtn = document.getElementById('move-se');

// モンスターのシンボルからタイプ名に変換する関数
function getMonsterTypeFromSymbol(symbol) {
    switch(symbol) {
        case 'S': return 'slime';
        case 'G': return 'goblin';
        case 'O': return 'orc';
        case 'K': return 'skeleton';
        case 'Z': return 'zombie';
        case 'V': return 'vampire';
        case 'R': return 'revenant';
        case 'M': return 'skeleton';
        case 'N': return 'vampire';
        case 'Q': return 'revenant';
        default: return 'slime'; // デフォルト
    }
}

// 戦闘の状態・予告はテキストで明示する（色だけに依存しない）。
function updateBattleHealth() {
    battlePlayerHpEl.textContent = gameState.player.hp;
    playerHpEl.textContent = gameState.player.hp;
    if (gameState.currentMonster) battleMonsterHpEl.textContent = gameState.currentMonster.hp;
}

function updateBattleTactics() {
    const tactics = gameState.combatTactics;
    const intentEl = document.getElementById('battle-intent');
    const effectsEl = document.getElementById('battle-effects');
    if (!tactics || !gameState.currentMonster) {
        intentEl.textContent = '';
        effectsEl.textContent = '';
        return;
    }
    const intent = tactics.intent;
    intentEl.textContent = intent.special
        ? `⚠ 次の敵行動：${intent.name}（${intent.description}）／防御が有効`
        : '次の敵行動：通常攻撃';
    const statuses = Object.entries(tactics.statuses).filter(([, turns]) => turns > 0)
        .map(([status, turns]) => `${statusNames[status]}：残り${turns}ターン`);
    if (tactics.riposte) statuses.push(`反撃準備：次の命中攻撃+${riposteBonus()}`);
    effectsEl.textContent = statuses.length ? statuses.join(' ／ ') : '状態異常なし';
}

// プレイヤーのステータス更新
function updatePlayerStats() {
    playerHpEl.textContent = gameState.player.hp;
    playerMaxHpEl.textContent = gameState.player.maxHp;
    playerAttackEl.textContent = gameState.player.attack;
    playerDefenseEl.textContent = gameState.player.defense;
    playerLevelEl.textContent = gameState.player.level;
    playerXpEl.textContent = gameState.player.xp;
    playerNextXpEl.textContent = xpForNextLevel(gameState.player.level);
    currentFloorEl.textContent = gameState.currentFloor;
    const themes = [
        ['外縁の廃墟', '#776951'], ['骨の回廊', '#8b9298'],
        ['地下墓所', '#6e9b82'], ['呪われた聖堂', '#9f79ad'], ['王の霊廟', '#ca9e53']
    ];
    const [theme, color] = themes[Math.floor((gameState.currentFloor-1)/2)];
    document.getElementById('floor-theme').textContent = theme;
    gameGrid.style.borderColor = color;
}

// メッセージログにメッセージを追加
function addMessage(message) {
    const messageElement = document.createElement('div');
    messageElement.textContent = message;
    messageElement.style.marginBottom = "4px";
    messageLog.appendChild(messageElement);
    messageLog.scrollTop = messageLog.scrollHeight;
}

// 現在見えるセルと、観測済みセルの描画を分離する。
function renderKnownTile(cell, tile) {
    switch (tile) {
        case 'wall':
            cell.classList.add('wall');
            cell.textContent = '#';
            break;
        case 'wall:crack':
            cell.classList.add('wall','secret-clue');
            cell.textContent='≋';
            cell.title='ひび割れた壁：隣で調べる[P]';
            break;
        case 'stairs':
            cell.classList.add('stairs');
            cell.textContent = '>';
            break;
        case 'trap':
            cell.classList.add('trap');
            cell.textContent = '!';
            cell.title = '罠：迂回可能';
            break;
        case 'crown':
            cell.classList.add('crown');
            cell.textContent = 'C';
            break;
        default:
            if(tile.startsWith('event:')) {
                const def=floorEventDefs[tile.slice(6)];
                cell.classList.add('floor-event'); cell.textContent=def.symbol; cell.title=def.name+'：'+def.description;
            } else if (tile.startsWith('item:')) {
                cell.classList.add('item');
                cell.textContent = tile.slice(5);
            } else {
                cell.textContent = '.';
            }
            break;
    }
}

function renderGrid() {
    gameGrid.innerHTML = '';
    for (let y = 0; y < gameState.gridSize; y++) {
        for (let x = 0; x < gameState.gridSize; x++) {
            const cell = document.createElement('div');
            cell.className = 'cell';
            if (gameState.visibilityMap[y][x]) {
                const tile = gameState.grid[y][x];
                if (tile === 'player') {
                    cell.classList.add('player');
                    cell.textContent = '@';
                } else if (tile === 'monster') {
                    const monster = gameState.monsters.find(m => m.x === x && m.y === y);
                    cell.classList.add('monster');
                    cell.textContent = monster ? monster.symbol : 'M';
                    if(monster && isMidBoss(monster)) {cell.classList.add('mid-boss');cell.title='中ボス：'+monster.name;}
                    if (monster && !monster.isBoss && monster.aiState !== 'wander') {
                        cell.classList.add('alerted');
                        cell.title = monster.aiState === 'chase' ? '追跡中' : '捜索中';
                    }
                } else {
                    renderKnownTile(cell, rememberTile(x, y));
                }
            } else if (gameState.memoryMap[y][x] !== null) {
                // 未観測の変化を現在のグリッドから読み取らない。
                renderKnownTile(cell, gameState.memoryMap[y][x]);
                cell.classList.add('remembered');
            } else {
                cell.classList.add('hidden');
                cell.textContent = '?';
            }
            gameGrid.appendChild(cell);
        }
    }
}

// モンスターの攻撃アニメーション
function playMonsterAttackAnimation() {
    const monsterContainer = document.getElementById('monster-image-container');
    const svg = monsterContainer.querySelector('svg');

    if (svg) {
        svg.classList.add('monster-attack');

        // アニメーション終了後にクラスを削除
        setTimeout(() => {
            svg.classList.remove('monster-attack');
        }, 500);
    }
}

// モンスターへの攻撃アニメーション
function playMonsterHitAnimation() {
    const monsterContainer = document.getElementById('monster-image-container');
    const svg = monsterContainer.querySelector('svg');

    if (svg) {
        svg.classList.add('monster-hit');

        // アニメーション終了後にクラスを削除
        setTimeout(() => {
            svg.classList.remove('monster-hit');
        }, 500);
    }
}

// モンスター回避アニメーション（新規追加）
function playMonsterDodgeAnimation() {
    const monsterContainer = document.getElementById('monster-image-container');
    const svg = monsterContainer.querySelector('svg');

    if (svg) {
        svg.classList.add('monster-dodge');

        setTimeout(() => {
            svg.classList.remove('monster-dodge');
        }, 500);
    }
}

// モンスター撃破アニメーション
function playMonsterDefeatAnimation() {
    const monsterContainer = document.getElementById('monster-image-container');
    const svg = monsterContainer.querySelector('svg');

    if (svg) {
        svg.classList.add('monster-defeat');
    }
}

// サウンドの再生失敗が戦闘処理を止めないようにする。
function playBattleSound(action) {
    try {
        SoundManager[action]();
    } catch (error) {
        // Web Audioが利用できなくても戦闘は継続する。
    }
}
