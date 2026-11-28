// ETERNIA · PlayerClassRefs.cs
// Hält die Klassendaten des aktiven Charakters für HUD/Cooldown-Anzeige bereit.
// (Cooldown-Dauern sind reine Anzeige; verbindlich bleibt der Server-Timer.)
using UnityEngine;
using Eternia.Data;

namespace Eternia.UI
{
    public class PlayerClassRefs : MonoBehaviour
    {
        public static PlayerClassRefs Instance { get; private set; }
        public ClassDefinition classDefinition;

        void Awake() => Instance = this;

        public float SkillCooldown(int slot)
        {
            if (!classDefinition || classDefinition.skills == null) return 1f;
            if (slot < 0 || slot >= classDefinition.skills.Length) return 1f;
            var s = classDefinition.skills[slot];
            return s ? s.cooldown : 1f;
        }
    }
}
