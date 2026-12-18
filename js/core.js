// ゲーム状態・定数・出現率

// ゲームバランス: レベルアップに必要な経験値と固定成長量
const levelUpStats = { hp: 4, attack: 1, defense: 1 };

function xpForNextLevel(level) {
    return 8 + (level - 1) * 3;
}

function createPlayer() {
    return {
        x: 0, y: 0,
        hp: 20, maxHp: 20, attack: 5, defense: 2,
        level: 1, xp: 0,
        equipment: { weapon: null, armor: null },
        inventory: []
    };
}

// ゲーム全体の状態
const gameState = {
    grid: [],
    gridSize: 15,
    visibilityMap: [], // 可視性マップ（現在の視界）
    memoryMap: [],     // 観測済みの地形・アイテムのスナップショット
    rooms: [],         // 部屋の矩形情報
    roomConnections: [], // 部屋同士を接続する通路
    player: createPlayer(),
    monsters: [],
    items: [],
    traps: [],
    secretRoom: null,
    floorEvent: null,
    runStats: null,
    currentFloor: 1,
    maxFloor: 10,
    entrance: null, // 現在のフロアの開始位置
    stairs: { x: 0, y: 0 },
    currentMonster: null,
    isDefending: false,
    mode: 'explore', // explore / inventory / battle / dead / won
    battlePhase: null,
    combatTactics: null, // 戦闘中のみ。セーブ対象外
    bossDefeated: false
};

// モンスターの種類とレベルごとの基本ステータス
const monsterTypes = [
    { name: "スライム", baseHp: 8, baseAttack: 3, baseDefense: 1, symbol: "S" },
    { name: "ゴブリン", baseHp: 12, baseAttack: 4, baseDefense: 2, symbol: "G" },
    { name: "オーク", baseHp: 18, baseAttack: 6, baseDefense: 3, symbol: "O" },
    { name: "スケルトン", baseHp: 15, baseAttack: 7, baseDefense: 2, symbol: "K" },
    { name: "ゾンビ", baseHp: 22, baseAttack: 5, baseDefense: 4, symbol: "Z" },
    { name: "バンパイア", baseHp: 25, baseAttack: 8, baseDefense: 3, symbol: "V" },
    { name: "レヴナント", baseHp: 88, baseAttack: 21, baseDefense: 10, symbol: "R" }, // 最終ボスは階層補正なし
    { name:"骸骨の隊長",baseHp:23,baseAttack:8,baseDefense:3,symbol:"M" },
    { name:"血の司祭",baseHp:36,baseAttack:12,baseDefense:5,symbol:"N" },
    { name:"黒鉄の番人",baseHp:48,baseAttack:15,baseDefense:7,symbol:"Q" }
];

// アイテムの種類
const itemTypes = [
    { type: "heal", name: "回復薬", value: 10, symbol: "H" },
    { type: "heal", name: "上級回復薬", value: 25, symbol: "H" },
    { type: "weapon", name: "短剣", attackBonus: 2, symbol: "W" },
    { type: "weapon", name: "長剣", attackBonus: 4, symbol: "W" },
    { type: "armor", name: "革の鎧", defenseBonus: 2, symbol: "A" },
    { type: "armor", name: "鉄の鎧", defenseBonus: 3, symbol: "A" },
    { type: "armor", name: "プレートアーマー", defenseBonus: 5, symbol: "A" },
    { type: "weapon", name: "戦斧", attackBonus: 6, symbol: "W" }
];

// 各階層での通常モンスター抽選率（%）：S, G, O, K, Z, V
// レヴナントは通常抽選に含めず、最終階層に専用配置する。
const monsterSpawnWeights = [
    [100, 0, 0, 0, 0, 0],
    [65, 35, 0, 0, 0, 0],
    [40, 55, 5, 0, 0, 0],
    [25, 45, 30, 0, 0, 0],
    [15, 30, 40, 15, 0, 0],
    [5, 25, 40, 25, 5, 0],
    [0, 15, 30, 35, 20, 0],
    [0, 10, 25, 30, 25, 10],
    [0, 5, 20, 25, 30, 20],
    [0, 0, 15, 25, 30, 30]
];

// 階層帯別のランダム枠の抽選率（%）：回復薬、上級回復薬、短剣、長剣、
// 革の鎧、鉄の鎧、プレートアーマー、戦斧。確定配置枠は含まない。
const itemSpawnWeights = [
    [50, 0, 30, 0, 20, 0, 0, 0], // 1-2F
    [40, 10, 15, 15, 15, 5, 0, 0], // 3-4F
    [30, 15, 5, 20, 10, 15, 0, 5], // 5-6F
    [20, 25, 0, 15, 0, 20, 10, 10], // 7-8F
    [15, 30, 0, 10, 0, 15, 15, 15] // 9-10F
];

function sampleWeightedIndex(weights) {
    const total = weights.reduce((sum, weight) => sum + weight, 0);
    let roll = Math.random() * total;
    for (let i = 0; i < weights.length; i++) {
        if (roll < weights[i]) return i;
        roll -= weights[i];
    }
    throw new Error('抽選確率の設定が不正です。');
}

function sampleMonsterType(floor) {
    return sampleWeightedIndex(monsterSpawnWeights[floor - 1]);
}

function itemWeightsForFloor(floor) {
    return itemSpawnWeights[Math.floor((floor - 1) / 2)];
}

function sampleItemType(floor) {
    return sampleWeightedIndex(itemWeightsForFloor(floor));
}

const playerVisionRadius = 2;
const cardinalDirections = [[1, 0], [-1, 0], [0, 1], [0, -1]];

// 通常敵の索敵距離（チェビシェフ距離）、徘徊率、追跡率、記憶ターン。
// スライムは第4段階と同じ。能力値・出現率には影響しない。
const monsterBehaviors = [
    { vision: 4, wander: 0.35, chase: 0.75, memory: 4 }, // S 基準
    { vision: 4, wander: 0.45, chase: 0.75, memory: 3 }, // G 活発な徘徊
    { vision: 4, wander: 0.25, chase: 0.90, memory: 4 }, // O 猛追
    { vision: 4, wander: 0.35, chase: 0.75, memory: 5 }, // K 捜索持続
    { vision: 3, wander: 0.20, chase: 0.55, memory: 5 }, // Z 鈍足
    { vision: 5, wander: 0.40, chase: 0.85, memory: 5 }  // V 広い索敵
];

function monsterBehavior(monster) {
    return monsterBehaviors[monster.type] || monsterBehaviors[0];
}
