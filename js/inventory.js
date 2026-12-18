// アイテム・装備・インベントリ

// 回復アイテムも保存し、探索中のインベントリから任意の時点で使用する。
function pickupItem(item) {
    addMessage(item.type === 'heal'
        ? `${item.name}を拾いました。インベントリ [I] から使用できます。`
        : `${item.name}を拾いました。`);
    if (item.chest) addMessage(`宝箱から${item.name}を発見しました！`);
    const { chest, secretReward, ...carried } = item;
    gameState.player.inventory.push(carried);
}

function equipmentBonus(item) {
    return item ? (item.type === 'weapon' ? item.attackBonus : item.defenseBonus) : 0;
}

function equipmentLabel(item) {
    if (!item) return 'なし';
    const stat = item.type === 'weapon' ? '攻' : '防';
    const effect = equipmentEffect(item);
    return `${item.name}（${stat}+${equipmentBonus(item)}）${effect ? "／" + effect : ""}`;
}

// インベントリのアイテムを使用・交換
function useItem(index) {
    if (gameState.mode !== 'inventory') return;
    const player = gameState.player;
    const item = player.inventory[index];
    if (!item) return;

    if (item.type === 'heal') {
        const recovered = Math.min(item.value, player.maxHp - player.hp);
        if (recovered <= 0) return; // HP満タン時は消費しない
        player.inventory.splice(index, 1);
        player.hp += recovered;
        gameState.runStats.consumables++;
        addMessage(`${item.name}を使用しました。HPが${recovered}回復しました。`);
    } else if (item.type === 'weapon' || item.type === 'armor') {
        const previous = player.equipment[item.type];
        const difference = equipmentBonus(item) - equipmentBonus(previous);
        const stat = item.type === 'weapon' ? 'attack' : 'defense';
        const label = item.type === 'weapon' ? '攻撃力' : '防御力';
        // 新旧装備の差分だけ反映する。レベルによる成長は保持する。
        player[stat] += difference;
        player.inventory.splice(index, 1);
        player.equipment[item.type] = item;
        if (previous) player.inventory.push(previous);
        addMessage(`${item.name}を装備しました。${label} ${difference >= 0 ? '+' : ''}${difference}。`);
    } else {
        return;
    }

    updatePlayerStats();
    showInventory();
}

// インベントリを表示
function showInventory() {
    if (gameState.mode !== 'explore' && gameState.mode !== 'inventory') return;
    gameState.mode = 'inventory';
    inventoryList.innerHTML = '';
    equippedWeaponEl.textContent = equipmentLabel(gameState.player.equipment.weapon);
    equippedArmorEl.textContent = equipmentLabel(gameState.player.equipment.armor);

    if (gameState.player.inventory.length === 0) {
        const emptyItem = document.createElement('div');
        emptyItem.className = 'inventory-item';
        emptyItem.textContent = 'インベントリは空です';
        inventoryList.appendChild(emptyItem);
    } else {
        gameState.player.inventory.forEach((item, index) => {
            const itemElement = document.createElement('div');
            itemElement.className = 'inventory-item';

            let description;
            if (item.type === 'heal') {
                description = `${item.name} (HP+${item.value})`;
            } else if (item.type === 'consumable') {
                description = `${item.name}（${itemDescription(item)}・戦闘用）`;
            } else if (item.type === 'weapon' || item.type === 'armor') {
                const difference = equipmentBonus(item) - equipmentBonus(gameState.player.equipment[item.type]);
                description = `${equipmentLabel(item)}　交換差分 ${difference >= 0 ? '+' : ''}${difference}`;
            }

            const itemText = document.createElement('div');
            itemText.textContent = description;
            itemText.style.color = "#eee";

            const useButton = document.createElement('button');
            useButton.className = 'use-btn';
            useButton.textContent = item.type === 'consumable' ? '戦闘用' : item.type === 'heal' ? '使用' : '装備';
            useButton.disabled = item.type === 'consumable' || (item.type === 'heal' && gameState.player.hp === gameState.player.maxHp);
            useButton.addEventListener('click', () => useItem(index));

            itemElement.appendChild(itemText);
            itemElement.appendChild(useButton);

            inventoryList.appendChild(itemElement);
        });
    }

    inventoryModal.style.display = 'flex';
}

function closeInventory() {
    if (gameState.mode !== 'inventory') return;
    inventoryModal.style.display = 'none';
    gameState.mode = 'explore';
}
