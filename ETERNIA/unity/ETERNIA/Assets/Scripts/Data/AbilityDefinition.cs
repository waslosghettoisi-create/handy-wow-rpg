// ETERNIA · Fähigkeitsdaten (ScriptableObject).
// Die Wirkung wird SERVerseitig ausgewertet (server/src/zone.js: useSkill).
// Diese Datei beschreibt nur Kosten, Cooldown und Darstellung für den Client.
using UnityEngine;

namespace Eternia.Data
{
    public enum AbilityEffect
    {
        Whirlwind, ShieldBash, WarCry,
        Fireball, FrostNova, Blink,
        Knives, ShadowStep, Poison
    }

    [CreateAssetMenu(menuName = "Eternia/Ability", fileName = "Ability_New")]
    public class AbilityDefinition : ScriptableObject
    {
        public string abilityId = "whirlwind";
        public string displayName = "Wirbelwind";
        public Sprite icon;
        public AbilityEffect effect;

        [Header("Kosten & Zeit")]
        public int manaCost = 12;
        public float cooldown = 4.5f;

        [Header("Wirkung (nur Vorschau/Animation)")]
        public float radius = 3.6f;
        public float damageMultiplier = 1.15f;

        [Tooltip("PLACEHOLDER: VFX-Prefab aus Asset-Paket nötig")]
        public GameObject vfxPrefab;
    }
}
