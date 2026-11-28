// ============================================================================
// ETERNIA · EnemyManager.cs
// Synchronisiert Server-Gegner in die Szene (Spawn/Update/Despawn).
// Kein Kampf, keine HP-Logik im Client – nur Darstellung und Pooling.
// ============================================================================
using System.Collections.Generic;
using UnityEngine;
using Eternia.Net;

namespace Eternia.Enemies
{
    public class EnemyManager : MonoBehaviour
    {
        public Transform worldRoot;
        public EnemyView[] enemyPrefabs;      // [0]=wolf [1]=skeleton [2]=shaman [3]=boss
        public EnemyView enemyViewPrefab;     // Fallback
        public int poolSizePerType = 8;

        readonly Dictionary<string, EnemyView> active = new();
        readonly Dictionary<string, Stack<EnemyView>> pools = new();

        void Start()
        {
            var net = NetClient.Instance;
            if (net == null) { Debug.LogWarning("[Enemies] kein NetClient"); return; }
            net.OnState += ApplyState;
            net.OnSnapshot += snap => Apply(snap.enemies);
        }

        void ApplyState(InState state) => Apply(state.enemies);

        void Apply(List<EnemyState> views)
        {
            if (views == null) return;
            var seen = new HashSet<string>();

            foreach (var v in views)
            {
                seen.Add(v.id);
                if (active.TryGetValue(v.id, out var existing))
                {
                    existing.Bind(v);
                }
                else
                {
                    var view = Rent(v.type);
                    if (view == null) continue;
                    view.transform.SetParent(worldRoot ? worldRoot : transform, false);
                    view.transform.position = new Vector3(v.x, 0f, v.z);
                    view.Bind(v);
                    view.gameObject.SetActive(true);
                    active[v.id] = view;
                }
            }

            // Nicht mehr vorhandene Gegner zurück in den Pool
            var toRemove = new List<string>();
            foreach (var kv in active) if (!seen.Contains(kv.Key)) toRemove.Add(kv.Key);
            foreach (var id in toRemove)
            {
                var view = active[id];
                view.gameObject.SetActive(false);
                Return(active[id].EnemyType, view);
                active.Remove(id);
            }
        }

        EnemyView Rent(string type)
        {
            if (pools.TryGetValue(type, out var stack) && stack.Count > 0) return stack.Pop();
            var prefab = PrefabFor(type);
            if (prefab == null) return null;
            var instance = Instantiate(prefab, worldRoot ? worldRoot : transform);
            if (!pools.ContainsKey(type)) pools[type] = new Stack<EnemyView>();
            return instance;
        }

        void Return(string type, EnemyState view)
        {
            if (!pools.ContainsKey(type)) pools[type] = new Stack<EnemyView>();
            pools[type].Push(view);
        }

        EnemyView PrefabFor(string type) => type switch
        {
            "wolf" => enemyPrefabs.Length > 0 ? enemyPrefabs[0] : enemyViewPrefab,
            "skeleton" => enemyPrefabs.Length > 1 ? enemyPrefabs[1] : enemyViewPrefab,
            "shaman" => enemyPrefabs.Length > 2 ? enemyPrefabs[2] : enemyViewPrefab,
            "necromancer" => enemyPrefabs.Length > 3 ? enemyPrefabs[3] : enemyViewPrefab,
            _ => enemyViewPrefab
        };
    }
}
