// Combat action planning and equipment rules. Transient combat state is never saved.
const ordinaryAttack = Object.freeze({ name: '通常攻撃', bonus: 0, special: false, description: '通常の物理攻撃' });
const enemyTechniques = [
    { interval: 5, action: { name: '酸液', bonus: 0, status: 'poison', duration: 2, description: '毒を2ターン付与' } },
    { interval: 4, action: { name: '連続斬り', bonus: 2, description: '通常より2ダメージ増加' } },
    { interval: 3, action: { name: '豪腕の強打', bonus: 3, description: '通常より3ダメージ増加' } },
    { interval: 4, action: { name: '骨砕き', bonus: 0, status: 'paralysis', duration: 1, description: '次の攻撃を麻痺で封じる' } },
    { interval: 4, action: { name: '腐毒の爪', bonus: 0, status: 'poison', duration: 2, description: '毒を2ターン付与' } },
    { interval: 4, action: { name: '吸血', bonus: 0, drain: 3, description: '与えたダメージから最大3HP回復' } }
];
const bossJudgment = { name: '王の断罪', bonus: 4, description: '強力な一撃（+4ダメージ）' };
const bossCurse = { name: '亡国の呪詛', bonus: 1, status: 'curse', duration: 2, description: '攻撃力を2ターン低下' };
const bossFinal = { name: '終焉の一撃', bonus: 5, description: '強力な一撃（+5ダメージ）' };
const statusNames = { poison: '毒', paralysis: '麻痺', curse: '呪い' };

// Equipment effects are derived from canonical names rather than serialized stat
// bonuses. Phase-5 item records and the persistent save schema are unchanged.
const equipmentEffects = Object.freeze({
    '短剣': '命中率95%',
    '長剣': '不死系へのダメージ+2',
    '戦斧': '命中85%、命中時20%で追加3ダメージ',
    '革の鎧': '毒ダメージ-1',
    '鉄の鎧': '麻痺無効',
    'プレートアーマー': '呪い無効'
});
function equipmentEffect(item) {
    return item ? equipmentEffects[item.name] || '' : '';
}

function freshCombatTactics() {
    return { turn: 0, intent: ordinaryAttack, statuses: { poison: 0, paralysis: 0, curse: 0 }, riposte: false };
}

// Plan only when the player can choose their action, never after their attack.
function planEnemyAction(monster, nextTurn) {
    if (monster.isBoss) {
        // Enraged below half HP. Announce the new intent next turn, not mid-turn.
        if (monster.hp <= monster.maxHp / 2) {
            if (nextTurn % 2 === 0) {
                return { ...(nextTurn % 4 === 0 ? bossCurse : bossFinal), special: true };
            }
        } else if (nextTurn % 3 === 0) {
            return { ...bossJudgment, special: true };
        }
        return ordinaryAttack;
    }
    const technique = enemyTechniques[monster.type];
    return technique && nextTurn % technique.interval === 0
        ? { ...technique.action, special: true } : ordinaryAttack;
}

function statusImmunity(status) {
    const armor = gameState.player.equipment.armor?.name;
    return (status === 'paralysis' && armor === '鉄の鎧') ||
        (status === 'curse' && armor === 'プレートアーマー');
}

// Apply status counters once per accepted player action. Poison deals damage
// before the action (including guard/flee). No stack beyond maximum duration.
function resolvePlayerStatuses() {
    const tactics = gameState.combatTactics;
    const active = { ...tactics.statuses };
    for (const status of Object.keys(active)) {
        tactics.statuses[status] = Math.max(0, active[status] - 1);
    }
    if (active.poison) {
        const damage = gameState.player.equipment.armor?.name === '革の鎧' ? 1 : 2;
        gameState.player.hp = Math.max(0, gameState.player.hp - damage);
        addBattleLog(`毒で${damage}ダメージを受けた！`);
        updateBattleHealth();
    }
    updateBattleTactics();
    return { paralyzed: active.paralysis > 0, cursed: active.curse > 0 };
}

function inflictStatus(status, duration) {
    if (!status) return;
    if (statusImmunity(status)) {
        addBattleLog(`装備の効果で${statusNames[status]}を防いだ！`);
        return;
    }
    const counters = gameState.combatTactics.statuses;
    counters[status] = Math.max(counters[status], duration);
    addBattleLog(`${statusNames[status]}になった！（${counters[status]}ターン）`);
}

function weaponHitChance() {
    const name = gameState.player.equipment.weapon?.name;
    return name === '短剣' ? 0.95 : name === '戦斧' ? 0.85 : 0.9;
}

function weaponAttackDamage(monster, cursed) {
    const name = gameState.player.equipment.weapon?.name;
    const base = Math.max(1, gameState.player.attack - (cursed ? 2 : 0) - monster.defense);
    let bonus = 0;
    if (name === '長剣' && [3, 4, 5, 6].includes(monster.type)) {
        bonus += 2;
        addBattleLog('長剣の対不死効果！');
    }
    if (name === '戦斧' && Math.random() < 0.2) {
        bonus += 3;
        addBattleLog('戦斧の会心の一撃！');
    }
    if (gameState.combatTactics.riposte) {
        bonus += 5;
        gameState.combatTactics.riposte = false;
        addBattleLog('防御からの反撃！');
    }
    return base + bonus;
}
