// ============================================================================
// ETERNIA · CombatFormulas.cs
// ----------------------------------------------------------------------------
// ZWECK: Die EINE Formelschicht, die Client (Unity) und Server teilen.
// Jede Zahl hier stammt aus dem Web-Prototyp (index.html, Commit 724582d) und
// ist im Server-Code (ETERNIA/server/src/config.js) identisch hinterlegt.
// Änderungen MÜSSEN in beiden Dateien erfolgen — die Tests in
// ETERNIA/server/tests/run-tests.js prüfen die Server-Seite.
//
// WICHTIG: Der Client nutzt diese Formeln ausschließlich für VORHERSAGE und
// Anzeige. Verbindlich ist immer das Ergebnis des Servers.
// ============================================================================

using System;
using UnityEngine;
using Eternia.Data;   // ClassDefinition, ItemData

namespace Eternia.Combat
{
    public static class CombatFormulas
    {
        public const int MaxLevel = 100;
        public const float CritMultiplier = 1.9f;      // Prototyp: dmg *= 1.9
        public const float ArmorK = 90f;               // Prototyp: arm/(arm+90)
        public const float AttackArc = Mathf.PI * 0.75f; // Prototyp: 135°-Kegel
        public const float AttackRange = 2.8f;         // Prototyp: range 2.8 (Magier 3.2)
        public const float ManaRegen = 4.5f;           // Prototyp: 4.5/s
        public const float HpRegen = 3.0f;             // Prototyp: 3/s außerhalb des Kampfes
        public const float PlayerSpeed = 5.4f;
        public const int InventorySize = 14;

        /// Prototyp: xpNeeded = floor(55 * level^1.52)
        public static int XpNeeded(int level)
        {
            if (level < 1) level = 1;
            return (int)Math.Floor(55.0 * Math.Pow(level, 1.52));
        }

        /// Prototyp: Rüstung reduziert um arm/(arm+90)
        public static float ArmorReduction(float armor)
        {
            if (armor <= 0f) return 0f;
            return armor / (armor + ArmorK);
        }

        /// Prototyp: hurtPlayer = max(1, round(raw * (1 - reduction)))
        public static int Mitigate(float rawDamage, float armor)
        {
            return Math.Max(1, Mathf.RoundToInt(rawDamage * (1f - ArmorReduction(armor))));
        }

        /// Prototyp: rollDamage – Streuung ±12 %, Krit ×1.9, Buff-Multiplikator
        public static int RollDamage(float baseDamage, bool crit, float buffMultiplier = 1f, float roll = 0.5f)
        {
            float dmg = baseDamage * (1f + (roll * 0.24f - 0.12f));
            if (crit) dmg *= CritMultiplier;
            dmg *= buffMultiplier;
            return Math.Max(1, Mathf.RoundToInt(dmg));
        }

        /// Prototyp: computeStats() – Klassenbasis + Levelwachstum + Ausrüstung
        public static StatBlock ComputeStats(ClassDefinition cls, int level, EquipmentSet equipment)
        {
            int lv = level - 1;
            var st = new StatBlock
            {
                Damage = cls.baseDamage + lv * 2.3f,
                Health = cls.baseHealth + lv * 17,
                Mana = cls.baseMana + lv * 7,
                Armor = cls.baseArmor + lv * 1.3f,
                CritChance = cls.baseCrit,
                Speed = cls.baseSpeed <= 0f ? 1f : cls.baseSpeed
            };

            if (equipment != null)
            {
                foreach (var item in equipment.All)
                {
                    if (item == null) continue;
                    st.Damage += item.damage;
                    st.Health += item.health;
                    st.Armor += item.armor;
                    st.Mana += item.mana;
                    st.CritChance += item.crit;
                }
            }

            st.Health = Mathf.RoundToInt(st.Health);
            st.Mana = Mathf.RoundToInt(st.Mana);
            st.Armor = Mathf.RoundToInt(st.Armor);
            st.Damage = Mathf.Round(st.Damage * 10f) / 10f;
            st.CritChance = Mathf.Min(0.75f, st.CritChance);
            return st;
        }

        /// Prototyp: itemScore() – Vergleichswert für Auto-Equip
        public static float ItemScore(ItemData item)
        {
            if (item == null) return 0f;
            return item.damage * 2.2f + item.armor * 1.4f + item.health * 0.45f
                 + item.mana * 0.35f + item.crit * 70f;
        }

        /// Prototyp: Gegner-Erkennung im Angriffskegel
        public static bool InAttackArc(Vector3 attacker, float facing, Vector3 target, float range)
        {
            Vector3 flat = new Vector3(target.x - attacker.x, 0f, target.z - attacker.z);
            float dist = flat.magnitude;
            if (dist > range + 0.45f) return false;
            float angle = Mathf.Atan2(flat.x, flat.z);
            float diff = Mathf.Abs(((angle - facing + Mathf.PI * 3f) % (Mathf.PI * 2f)) - Mathf.PI);
            return diff <= AttackArc * 0.5f;
        }
    }

    [Serializable]
    public struct StatBlock
    {
        public float Damage;
        public int Health;
        public int Mana;
        public int Armor;
        public float CritChance;
        public float Speed;
    }
}
