// ============================================================================
// ETERNIA · DungeonTrapAndGroundView.cs
// Zeigt Fallen und Boden-Effekte (Blutlachen, Lavabomben, Schweigefelder)
// auf dem Boden an. Reine Darstellung — die Wirkung berechnet der Server.
//
// Wichtig für Fairness: Vorwarnungen (telegraph > 0) werden deutlich anders
// gezeichnet als aktive Felder, damit Spieler reagieren können.
// ============================================================================
using System.Collections.Generic;
using UnityEngine;

namespace Eternia.Dungeons.UI
{
    public class DungeonTrapAndGroundView : MonoBehaviour
    {
        [Header("Darstellung")]
        [Tooltip("Ebene, auf der die Markierungen liegen (Weltkoordinaten)")]
        public Transform overlayRoot;
        public GameObject markerPrefab;
        public float yOffset = 0.05f;

        [Header("Farben je Effekt")]
        public Color bloodColor = new Color(0.65f, 0.08f, 0.12f, 0.45f);
        public Color lavaColor = new Color(1f, 0.45f, 0.1f, 0.4f);
        public Color silenceColor = new Color(0.55f, 0.3f, 0.9f, 0.35f);
        public Color bombColor = new Color(1f, 0.8f, 0.2f, 0.55f);
        public Color trapColor = new Color(0.75f, 0.2f, 0.2f, 0.35f);

        class Marker
        {
            public GameObject go;
            public float life;
            public bool telegraph;
        }

        readonly List<Marker> markers = new List<Marker>();
        DungeonClient client;

        System.Collections.IEnumerator Start()
        {
            while (DungeonClient.Instance == null) yield return null;
            client = DungeonClient.Instance;
            client.OnTrap += OnTrap;
            client.OnInstanceUpdated += OnInstance;
        }

        void Update()
        {
            for (int i = markers.Count - 1; i >= 0; i--)
            {
                var m = markers[i];
                if (m.go == null) { markers.RemoveAt(i); continue; }
                m.life -= Time.deltaTime;
                // Vorwarnungen pulsieren, aktive Felder bleiben ruhig
                if (m.telegraph)
                {
                    float pulse = 0.6f + 0.4f * Mathf.Abs(Mathf.Sin(Time.time * 6f));
                    var rend = m.go.GetComponent<Renderer>();
                    if (rend != null)
                    {
                        var c = rend.material.color;
                        c.a = 0.25f + 0.35f * pulse;
                        rend.material.color = c;
                    }
                }
                if (m.life <= 0f)
                {
                    Destroy(m.go);
                    markers.RemoveAt(i);
                }
            }
        }

        void OnInstance(DungeonInstanceView inst)
        {
            // Bodeneffekte werden je Aktualisierung neu gezeichnet (Server ist die Quelle)
            var effects = inst?.groundEffects;
            for (int i = markers.Count - 1; i >= 0; i--)
            {
                if (markers[i].telegraph) continue;
                if (markers[i].go != null) Destroy(markers[i].go);
                markers.RemoveAt(i);
            }
            if (effects == null) return;

            foreach (var e in effects)
            {
                Spawn(e.x, e.z, e.radius, e.telegraph > 0f, ColorFor(e.kind), Mathf.Max(0.4f, e.duration + e.telegraph));
            }
        }

        void OnTrap(InDungeonTrap m)
        {
            Spawn(m.x, m.z, 2.4f, false, trapColor, 0.8f);
        }

        void Spawn(float x, float z, float radius, bool telegraph, Color color, float life)
        {
            if (overlayRoot == null || markerPrefab == null) return;
            var go = Instantiate(markerPrefab, overlayRoot);
            go.transform.position = new Vector3(x, yOffset, z);
            go.transform.localScale = new Vector3(radius * 2f, 1f, radius * 2f);
            var rend = go.GetComponent<Renderer>();
            if (rend != null)
            {
                rend.material.color = telegraph ? new Color(color.r, color.g, color.b, 0.28f) : color;
            }
            markers.Add(new Marker { go = go, life = life, telegraph = telegraph });
        }

        Color ColorFor(string kind) => kind switch
        {
            "blood" => bloodColor,
            "lavaBomb" or "lava" => lavaColor,
            "silence" => silenceColor,
            "bomb" => bombColor,
            _ => bombColor
        };
    }
}
