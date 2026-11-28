// ============================================================================
// ETERNIA · AttributeRules.cs
// Clientseitige Vorschau der Charakterwerte. MUSS identisch zu
// server/src/inventory.js (deriveStats) sein — geprüft von
// tools/verify-formulas.mjs. Verbindlich ist immer der Serverwert;
// diese Klasse ist nur für Tooltips („+12 Schaden") und Vergleiche da.
// ============================================================================
using UnityEngine;
using Eternia.Data;

namespace Eternia.Combat
{
    public static class AttributeRules
    {
        public const float DamagePerStrength = 0.4f;
        public const float DamagePerIntelligence = 0.3f;
        public const float DamagePerAgility = 0.3f;
        public const float PrimaryBonus = 0.6f;
        public const int HealthPerStamina = 6;
        public const int ManaPerIntelligence = 3;
        public const float CritPerAgility = 0.0009f;
        public const float ArmorPerAgility = 0.2f;

        /// <summary>
        /// Primärattribut je Klasse (0,6-Bonus in der Schadensformel).
        /// Muss identisch zu PRIMARY_ATTRIBUTE in server/src/items.js sein.
        /// </summary>
        public static string PrimaryAttribute(string classId) => classId switch
        {
            "warrior" => "strength",
            "paladin" => "strength",
            "mage" => "intelligence",
            "warlock" => "intelligence",
            "priest" => "intelligence",
            "druid" => "intelligence",
            "rogue" => "agility",
            "hunter" => "agility",
            _ => "strength"
        };

        /// <summary>Summierte Attribut-/Ausrüstungswerte eines Itemsets.</summary>
        public static AttributeView Aggregate(ItemData[] equipped)
        {
            var a = new AttributeView();
            if (equipped == null) return a;
            foreach (var item in equipped)
            {
                if (item == null) continue;
                a.strength += item.strength;
                a.intelligence += item.intelligence;
                a.agility += item.agility;
                a.stamina += item.stamina;
                a.damage += item.damage;
                a.armor += Mathf.RoundToInt(item.armor);
                a.crit += item.crit;

                // Kaputte Gegenstände wirken halb (Server: durability <= 0)
                if (item.maxDurability > 0 && item.durability <= 0)
                {
                    a.strength -= item.strength / 2;
                    a.intelligence -= item.intelligence / 2;
                    a.agility -= item.agility / 2;
                    a.stamina -= item.stamina / 2;
                    a.damage -= Mathf.Floor(item.damage / 2f);
                    a.armor -= Mathf.FloorToInt(item.armor / 2f);
                }
            }
            return a;
        }

        /// <summary>Vorschau der Endwerte (Server bleibt verbindlich).</summary>
        public static StatBlockView Preview(ClassBaseStats cls, int level, ItemData[] equipped)
        {
            int lv = level - 1;
            float baseDmg = cls.baseDamage + lv * 2.3f;
            int baseHp = cls.baseHealth + lv * 17;
            int baseMp = cls.baseMana + lv * 7;
            float baseArm = cls.baseArmor + lv * 1.3f;
            float baseCrit = cls.baseCrit;

            var a = Aggregate(equipped);
            string primary = PrimaryAttribute(cls.classId);

            float dmg = baseDmg + a.damage +
                a.strength * DamagePerStrength +
                a.intelligence * DamagePerIntelligence +
                a.agility * DamagePerAgility;
            float primaryAttr = primary switch
            {
                "strength" => a.strength,
                "intelligence" => a.intelligence,
                "agility" => a.agility,
                _ => 0
            };
            dmg += primaryAttr * PrimaryBonus;

            return new StatBlockView
            {
                dmg = Mathf.Round(dmg * 10f) / 10f,
                hp = Mathf.RoundToInt(baseHp + a.stamina * HealthPerStamina),
                mp = Mathf.RoundToInt(baseMp + a.intelligence * ManaPerIntelligence),
                arm = Mathf.RoundToInt(baseArm + a.armor + a.agility * ArmorPerAgility),
                crit = Mathf.Min(0.75f, Mathf.Round((baseCrit + a.crit + a.agility * CritPerAgility) * 1000f) / 1000f),
                speed = cls.baseSpeed,
                attributes = a
            };
        }

        /// <summary>
        /// Vergleich: Was ändert sich, wenn `candidate` in seinen Slot kommt?
        /// Liefert (Schaden, Leben, Rüstung, Krit) als Differenz.
        /// </summary>
        public static StatBlockView Delta(ClassBaseStats cls, int level, ItemData[] equipped, ItemData candidate)
        {
            if (candidate == null || !candidate.IsEquipment) return new StatBlockView();
            var before = Preview(cls, level, equipped);
            var after = new ItemData[equipped.Length];
            equipped.CopyTo(after, 0);
            int idx = -1;
            for (int i = 0; i < after.Length; i++)
                if (after[i] != null && after[i].SlotEnum == candidate.SlotEnum) idx = i;
            if (idx >= 0) after[idx] = candidate;
            var newStats = Preview(cls, level, after);
            return new StatBlockView
            {
                dmg = newStats.dmg - before.dmg,
                hp = newStats.hp - before.hp,
                mp = newStats.mp - before.mp,
                arm = newStats.arm - before.arm,
                crit = newStats.crit - before.crit
            };
        }
    }
}
