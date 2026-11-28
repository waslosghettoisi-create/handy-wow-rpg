// ============================================================================
// ETERNIA · ClassBaseStats.cs
// Klassenbasiswerte — QUELLE: server/src/config.js (CLASSES).
// Der Server ist verbindlich; diese Werte dienen der Client-Vorschau.
// tools/csharp-logic-tests.mjs liest die Zahlen aus dieser Datei und vergleicht
// sie mit der Serverkonfiguration, damit sie nicht auseinanderlaufen.
//
// Seit Zyklus 4: alle 8 Klassen des Briefings.
// ============================================================================
using System;

namespace Eternia.Combat
{
    [Serializable]
    public class ClassBaseStats
    {
        public string classId;
        public string displayName;
        public string role;            // tank | healer | dps
        public float baseDmg;
        public int baseHp;
        public int baseMp;
        public float baseArmor;
        public float baseCrit;
        public float baseSpeed = 1f;
        public float attackRange = 2.8f;

        /// <summary>Werte 1:1 aus server/src/config.js</summary>
        public static ClassBaseStats Create(string classId) => classId switch
        {
            "warrior" => new ClassBaseStats { classId = "warrior", displayName = "Krieger", role = "tank", baseHp = 160, baseMp = 40, baseDmg = 15, baseArmor = 6, baseCrit = 0.06f, baseSpeed = 1.00f },
            "mage" => new ClassBaseStats { classId = "mage", displayName = "Magier", role = "dps", baseHp = 110, baseMp = 110, baseDmg = 12, baseArmor = 2, baseCrit = 0.09f, baseSpeed = 1.00f, attackRange = 3.2f },
            "rogue" => new ClassBaseStats { classId = "rogue", displayName = "Schurke", role = "dps", baseHp = 125, baseMp = 60, baseDmg = 13, baseArmor = 3, baseCrit = 0.20f, baseSpeed = 1.12f },
            "paladin" => new ClassBaseStats { classId = "paladin", displayName = "Paladin", role = "tank", baseHp = 150, baseMp = 70, baseDmg = 13, baseArmor = 8, baseCrit = 0.05f, baseSpeed = 1.00f },
            "priest" => new ClassBaseStats { classId = "priest", displayName = "Priester", role = "healer", baseHp = 100, baseMp = 140, baseDmg = 10, baseArmor = 3, baseCrit = 0.07f, baseSpeed = 1.00f, attackRange = 3.4f },
            "druid" => new ClassBaseStats { classId = "druid", displayName = "Druide", role = "healer", baseHp = 120, baseMp = 120, baseDmg = 11, baseArmor = 5, baseCrit = 0.07f, baseSpeed = 1.04f },
            "hunter" => new ClassBaseStats { classId = "hunter", displayName = "Jäger", role = "dps", baseHp = 115, baseMp = 80, baseDmg = 14, baseArmor = 4, baseCrit = 0.14f, baseSpeed = 1.06f, attackRange = 9.0f },
            "warlock" => new ClassBaseStats { classId = "warlock", displayName = "Hexenmeister", role = "dps", baseHp = 105, baseMp = 130, baseDmg = 12, baseArmor = 3, baseCrit = 0.08f, baseSpeed = 1.00f, attackRange = 3.4f },
            _ => new ClassBaseStats { classId = classId, displayName = classId, role = "dps", baseHp = 110, baseMp = 60, baseDmg = 12, baseArmor = 5, baseCrit = 0.05f, baseSpeed = 1.00f }
        };

        public static readonly string[] AllClassIds =
            { "warrior", "mage", "rogue", "paladin", "priest", "druid", "hunter", "warlock" };
    }
}
