// ETERNIA · Item-Daten. Serverseitig erzeugt (server/src/config.js: makeItem).
using System;
using UnityEngine;

namespace Eternia.Data
{
    public enum ItemSlot { Weapon, Armor, Amulet }

    public enum Rarity { Common, Uncommon, Rare, Epic, Legendary, Mythic }

    [Serializable]
    public class ItemData
    {
        public string itemId;
        public string displayName;
        public ItemSlot slot;
        public Rarity rarity;
        public int itemLevel;
        public float damage;
        public int health;
        public int armor;
        public int mana;
        public float crit;

        public static Color RarityColor(Rarity r) => r switch
        {
            Rarity.Common => new Color(0.73f, 0.75f, 0.79f),
            Rarity.Uncommon => new Color(0.29f, 0.87f, 0.50f),
            Rarity.Rare => new Color(0.38f, 0.65f, 0.98f),
            Rarity.Epic => new Color(0.75f, 0.52f, 0.99f),
            Rarity.Legendary => new Color(0.98f, 0.75f, 0.14f),
            Rarity.Mythic => new Color(1.00f, 0.42f, 0.21f),
            _ => Color.white
        };
    }
}
