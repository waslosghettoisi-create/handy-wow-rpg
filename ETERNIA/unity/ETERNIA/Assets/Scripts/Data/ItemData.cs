// ============================================================================
// ETERNIA · ItemData.cs
// Spiegel des Server-Itemmodells (server/src/items.js).
// WICHTIG: Der Client erzeugt NIEMALS Items. Er bekommt sie als JSON vom Server
// (Nachrichten "inventory", "entered_world", "item_gained", "item_equipped").
// // Die Klasse ist bewusst ein reines Datenobjekt für JsonUtility (flache Felder).
// ============================================================================
using System;
using UnityEngine;

namespace Eternia.Data
{
    public enum ItemSlot { None, Weapon, Helm, Chest, Gloves, Legs, Boots, Ring, Amulet }

    public enum Rarity { Common = 0, Uncommon = 1, Rare = 2, Epic = 3, Legendary = 4, Mythic = 5 }

    public enum ItemKind { Equipment, Material, Consumable }

    /// <summary>Server-JSON eines Gegenstands (Feldnamen identisch zu items.js).</summary>
    [Serializable]
    public class ItemData
    {
        public string itemId;
        public string defId;
        public string name;
        public string description;
        public string kind;            // "equipment" | "material" | "consumable"
        public string type;            // "weapon" | "armor" | "trinket"
        public string slot;            // "weapon" | "helm" | ... | "amulet" (null bei Material)
        public string rarity;          // "common" ... "mythic"
        public string rarityName;
        public int tier;
        public int ilvl;
        public int levelReq;
        public float damage;
        public float armor;
        public int strength;
        public int intelligence;
        public int agility;
        public int stamina;
        public float crit;
        public int sellValue;
        public int stackSize;
        public int count;
        public string iconId;
        public int maxDurability;
        public int durability;
        public AffixData[] affixes;
        public ConsumeEffect use;

        /* ---------- Hilfszugriffe ---------- */

        public bool IsEquipment => kind == "equipment";
        public bool IsStackable => kind != "equipment";
        public bool IsBroken => maxDurability > 0 && durability <= 0;

        public ItemSlot SlotEnum => ItemSlotFromString(slot);

        public Rarity RarityEnum => rarity switch
        {
            "uncommon" => Rarity.Uncommon,
            "rare" => Rarity.Rare,
            "epic" => Rarity.Epic,
            "legendary" => Rarity.Legendary,
            "mythic" => Rarity.Mythic,
            _ => Rarity.Common
        };

        public static ItemSlot ItemSlotFromString(string s) => s switch
        {
            "weapon" => ItemSlot.Weapon,
            "helm" => ItemSlot.Helm,
            "chest" => ItemSlot.Chest,
            "gloves" => ItemSlot.Gloves,
            "legs" => ItemSlot.Legs,
            "boots" => ItemSlot.Boots,
            "ring" => ItemSlot.Ring,
            "amulet" => ItemSlot.Amulet,
            _ => ItemSlot.None
        };

        public static string SlotToString(ItemSlot slot) => slot switch
        {
            ItemSlot.Weapon => "weapon",
            ItemSlot.Helm => "helm",
            ItemSlot.Chest => "chest",
            ItemSlot.Gloves => "gloves",
            ItemSlot.Legs => "legs",
            ItemSlot.Boots => "boots",
            ItemSlot.Ring => "ring",
            ItemSlot.Amulet => "amulet",
            _ => null
        };

        public static Color RarityColor(Rarity r) => r switch
        {
            Rarity.Common => new Color32(185, 190, 201, 255),
            Rarity.Uncommon => new Color32(74, 222, 128, 255),
            Rarity.Rare => new Color32(96, 165, 250, 255),
            Rarity.Epic => new Color32(192, 132, 252, 255),
            Rarity.Legendary => new Color32(251, 191, 36, 255),
            Rarity.Mythic => new Color32(255, 107, 53, 255),
            _ => Color.white
        };

        public Color Color => RarityColor(RarityEnum);

        /// <summary>Wertvergleich, identisch zur Server-Formel (items.js: itemScore).</summary>
        public float Score =>
            damage * 2.2f + armor * 1.4f +
            (strength + intelligence + agility) * 0.9f + stamina * 1.1f +
            crit * 70f;

        /// <summary>Kurzzeile für Tooltips (deutsch).</summary>
        public string StatLine()
        {
            var parts = new System.Collections.Generic.List<string>();
            if (damage > 0) parts.Add($"+{Mathf.RoundToInt(damage)} Schaden");
            if (armor > 0) parts.Add($"+{Mathf.RoundToInt(armor)} Rüstung");
            if (strength > 0) parts.Add($"+{strength} Stärke");
            if (intelligence > 0) parts.Add($"+{intelligence} Intelligenz");
            if (agility > 0) parts.Add($"+{agility} Beweglichkeit");
            if (stamina > 0) parts.Add($"+{stamina} Ausdauer");
            if (crit > 0) parts.Add($"+{crit * 100f:0.0}% Krit");
            return string.Join("  ", parts);
        }
    }

    [Serializable]
    public class AffixData
    {
        public string k;
        public float v;
    }

    [Serializable]
    public class ConsumeEffect
    {
        public float healPercent;
        public float manaPercent;
    }

    /// <summary>
    /// Ausrüstungsobjekt des Servers (inventoryView.equipment).
    /// JsonUtility kann keine Dictionaries abbilden — deshalb feste Felder.
    /// </summary>
    [Serializable]
    public class EquipmentView
    {
        public ItemData weapon;
        public ItemData helm;
        public ItemData chest;
        public ItemData gloves;
        public ItemData legs;
        public ItemData boots;
        public ItemData ring;
        public ItemData amulet;

        public ItemData BySlot(ItemSlot slot) => slot switch
        {
            ItemSlot.Weapon => weapon,
            ItemSlot.Helm => helm,
            ItemSlot.Chest => chest,
            ItemSlot.Gloves => gloves,
            ItemSlot.Legs => legs,
            ItemSlot.Boots => boots,
            ItemSlot.Ring => ring,
            ItemSlot.Amulet => amulet,
            _ => null
        };

        /// <summary>Alle angelegten Gegenstände (für Statberechnung).</summary>
        public ItemData[] ToArray() => new[] { weapon, helm, chest, gloves, legs, boots, ring, amulet };
    }

    /// <summary>Ausrüstungsslot für die UI (Server liefert Beschriftung mit).</summary>
    [Serializable]
    public class EquipmentSlotView
    {
        public string slot;
        public string label;
        public ItemData item;
    }

    /// <summary>Abgeleitete Charakterwerte laut Server (deriveStats).</summary>
    [Serializable]
    public class StatBlockView
    {
        public float dmg;
        public int hp;
        public int mp;
        public int arm;
        public float crit;
        public float speed;
        public AttributeView attributes;
    }

    [Serializable]
    public class AttributeView
    {
        public int strength;
        public int intelligence;
        public int agility;
        public int stamina;
        public float damage;
        public int armor;
        public float crit;
    }

    [Serializable]
    public class BagUsage
    {
        public int used;
        public int size;
        public int free;
        public int equipmentSlots;
        public int equipped;
    }

    /// <summary>
    /// Komplette Inventarsicht aus der Server-Nachricht "inventory"
    /// (server/src/inventory.js → inventoryView).
    /// </summary>
    [Serializable]
    public class InventoryView
    {
        public EquipmentView equipment;
        public ItemData[] bag;
        public string bagFilter;
        public int bagSize;
        public BagUsage usage;
        public StatBlockView stats;
        public EquipmentSlotView[] equipmentSlots;

        public ItemData EquipmentBySlot(ItemSlot slot) => equipment?.BySlot(slot);

        /// <summary>Wahre Anzahl belegter Plätze inkl. Stapel.</summary>
        public int UsedSlots => usage != null ? usage.used : 0;
    }
}
