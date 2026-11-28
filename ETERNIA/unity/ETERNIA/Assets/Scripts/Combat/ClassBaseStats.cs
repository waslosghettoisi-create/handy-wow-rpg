// ============================================================================
// ETERNIA · ClassBaseStats.cs
// Klassenbasiswerte — QUELLE: server/src/config.js (CLASSES).
// Der Server ist verbindlich; diese Werte dienen der Client-Vorschau.
// tools/csharp-logic-tests.mjs liest die Zahlen aus dieser Datei und vergleicht
// sie mit der Serverkonfiguration, damit sie nicht auseinanderlaufen.
// ============================================================================
using System;

namespace Eternia.Combat
{
    [Serializable]
    public class ClassBaseStats
    {
        public string classId;
        public string displayName;
        public float baseDmg;
        public int baseHp;
        public int baseMp;
        public float baseArmor;
        public float baseCrit;
        public float baseSpeed = 1f;

        // Werte 1:1 aus server/src/config.js
        public static ClassBaseStats Create(string classId) => classId switch
        {
            "warrior" => new ClassBaseStats { classId = "warrior", displayName = "Krieger", baseHp = 160, baseMp = 40, baseDmg = 15, baseArmor = 6, baseCrit = 0.06f, baseSpeed = 1.00f },
            "mage" => new ClassBaseStats { classId = "mage", displayName = "Magier", baseHp = 110, baseMp = 110, baseDmg = 12, baseArmor = 2, baseCrit = 0.09f, baseSpeed = 1.00f },
            "rogue" => new ClassBaseStats { classId = "rogue", displayName = "Schurke", baseHp = 125, baseMp = 60, baseDmg = 13, baseArmor = 3, baseCrit = 0.20f, baseSpeed = 1.12f },
            _ => new ClassBaseStats { classId = classId, displayName = classId, baseHp = 110, baseMp = 60, baseDmg = 12, baseArmor = 5, baseCrit = 0.05f, baseSpeed = 1.00f }
        };
    }
}
