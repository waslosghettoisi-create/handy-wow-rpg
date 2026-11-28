// ETERNIA · Gegnerdaten (ScriptableObject). Werte 1:1 aus dem Prototyp.
using UnityEngine;

namespace Eternia.Data
{
    [CreateAssetMenu(menuName = "Eternia/Enemy", fileName = "Enemy_New")]
    public class EnemyDefinition : ScriptableObject
    {
        public string enemyId = "wolf";
        public string displayName = "Moorwolf";
        public int maxHealth = 34;
        public int damage = 7;
        public float moveSpeed = 3.3f;
        public float attackRange = 1.5f;
        public float attackCooldown = 1.5f;
        public float aggroRadius = 13f;
        public bool ranged;
        public bool boss;
        public int xpReward = 16;
        public int goldMin = 1;
        public int goldMax = 4;
        public float dropChance = 0.22f;

        [Tooltip("PLACEHOLDER: Modell + Animator nach Asset-Import")]
        public GameObject prefab;
    }
}
