// ============================================================================
// ETERNIA · WorldStreamer.cs
// Additives Szenen-Streaming für große Gebiete auf Mobilgeräten.
// Idee: Jede Region besteht aus Kacheln (z. B. 4×4 à 100 m). Es sind immer
// nur die Kacheln geladen, die im Radius um den Spieler liegen.
// Objekt-Pooling und LOD werden pro Kachel im Kachel-Prefab eingestellt.
//
// Getestet? NEIN – dieses Skript läuft erst im Unity-Editor (hier nicht verfügbar).
// Es ist als Gerüst mit klaren Erweiterungspunkten angelegt, nicht als fertige
// Streaming-Lösung. Für Produktion: Addressables + Scene Load/Unload + LOD-Gruppen.
// ============================================================================
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.SceneManagement;

namespace Eternia.World
{
    [System.Serializable]
    public class StreamTile
    {
        public string sceneName;
        public Vector2 center;        // Weltkoordinate (x,z)
        public float radius = 70f;
        [HideInInspector] public bool loaded;
        [HideInInspector] public AsyncOperation loading;
    }

    public class WorldStreamer : MonoBehaviour
    {
        public Transform player;
        public List<StreamTile> tiles = new List<StreamTile>();
        [Tooltip("Kacheln in diesem Abstand werden geladen")]
        public float loadDistance = 160f;
        [Tooltip("Kacheln jenseits dieser Distanz werden entladen")]
        public float unloadDistance = 220f;
        public int maxConcurrentLoads = 1;

        int activeLoads;

        void Update()
        {
            if (!player) return;

            // 1) Entladen
            foreach (var tile in tiles)
            {
                if (!tile.loaded) continue;
                if (Distance(tile) > unloadDistance)
                {
                    var scene = SceneManager.GetSceneByName(tile.sceneName);
                    if (scene.isLoaded) SceneManager.UnloadSceneAsync(scene);
                    tile.loaded = false;
                }
            }

            // 2) Laden (begrenzt, damit die Framerate nicht einbricht)
            if (activeLoads >= maxConcurrentLoads) { PollLoads(); return; }
            foreach (var tile in tiles)
            {
                if (tile.loaded || tile.loading != null) continue;
                if (Distance(tile) > loadDistance) continue;
                if (!Application.CanStreamedLevelBeLoaded(tile.sceneName)) continue;
                tile.loading = SceneManager.LoadSceneAsync(tile.sceneName, LoadSceneMode.Additive);
                activeLoads++;
                break;
            }
            PollLoads();
        }

        void PollLoads()
        {
            foreach (var tile in tiles)
            {
                if (tile.loading == null) continue;
                if (!tile.loading.isDone) continue;
                tile.loading = null;
                tile.loaded = true;
                activeLoads = Mathf.Max(0, activeLoads - 1);
            }
        }

        float Distance(StreamTile tile)
        {
            Vector2 p = new Vector2(player.position.x, player.position.z);
            return Vector2.Distance(p, tile.center);
        }
    }
}
