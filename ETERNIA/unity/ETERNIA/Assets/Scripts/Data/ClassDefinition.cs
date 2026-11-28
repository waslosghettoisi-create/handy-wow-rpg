// ETERNIA · Klassendaten (ScriptableObject).
// Werte 1:1 aus dem Web-Prototyp; Identität mit dem Server über ServerCatalog.json.
using System;
using UnityEngine;

namespace Eternia.Data
{
    [CreateAssetMenu(menuName = "Eternia/Class", fileName = "Class_New")]
    public class ClassDefinition : ScriptableObject
    {
        public string classId = "warrior";
        public string displayName = "Krieger";
        [Tooltip("Tank / DPS / Heiler")]
        public string role = "Tank";
        public Sprite icon;
        public Color baseColor = new Color(0.72f, 0.27f, 0.18f);

        [Header("Basiswerte (Level 1)")]
        public int baseHealth = 160;
        public int baseMana = 40;
        public float baseDamage = 15f;
        public int baseArmor = 6;
        public float baseCrit = 0.06f;
        public float baseSpeed = 1f;

        [Header("Angriff")]
        public float attackRange = 2.8f;
        public float attackCooldown = 0.42f;

        [Header("Fähigkeiten (Slots 1–3)")]
        public AbilityDefinition[] skills = new AbilityDefinition[3];

        [Header("Darstellung")]
        [Tooltip("PLACEHOLDER: echtes Modell + Animator-Controller erst nach Asset-Import")]
        public GameObject characterPrefab;
    }

    [Serializable]
    public class EquipmentSet
    {
        public ItemData weapon;
        public ItemData armor;
        public ItemData amulet;

        public ItemData[] All => new[] { weapon, armor, amulet };
    }
}
