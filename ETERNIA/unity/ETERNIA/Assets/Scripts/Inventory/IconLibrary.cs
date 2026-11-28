// ============================================================================
// ETERNIA · IconLibrary.cs
// Lädt Item-Icons nach dem Schema  Resources/Icons/Items/<iconId>.png
// ASSET-STATUS: Diese PNG-Dateien existieren im Projekt NICHT (keine Art-Assets
// in dieser Umgebung). Die Bibliothek liefert dann einen klar erkennbaren
// Platzhalter und warnt genau einmal pro Icon — es wird kein erfundenes Bild
// erfunden oder ein fremdes Asset untergeschoben.
// ============================================================================
using System.Collections.Generic;
using UnityEngine;

namespace Eternia.Inventory
{
    public static class IconLibrary
    {
        public const string IconFolder = "Icons/Items/";

        static readonly Dictionary<string, Sprite> cache = new Dictionary<string, Sprite>();
        static readonly HashSet<string> warned = new HashSet<string>();

        /// <summary>Platzhalter: neutraler Rahmen, damit fehlende Icons sichtbar bleiben.</summary>
        static Sprite Placeholder
        {
            get
            {
                if (placeholder != null) return placeholder;
                var tex = new Texture2D(64, 64, TextureFormat.RGBA32, false);
                var px = new Color32[64 * 64];
                for (int y = 0; y < 64; y++)
                    for (int x = 0; x < 64; x++)
                    {
                        bool border = x < 3 || y < 3 || x > 60 || y > 60;
                        bool diag = Mathf.Abs(x - y) < 2;
                        px[y * 64 + x] = border || diag
                            ? new Color32(120, 120, 130, 255)
                            : new Color32(48, 48, 58, 255);
                    }
                tex.SetPixels32(px);
                tex.filterMode = FilterMode.Point;
                tex.Apply();
                placeholder = Sprite.Create(tex, new Rect(0, 0, 64, 64), new Vector2(0.5f, 0.5f));
                return placeholder;
            }
        }
        static Sprite placeholder;

        public static Sprite Load(string iconId)
        {
            if (string.IsNullOrEmpty(iconId)) return Placeholder;
            if (cache.TryGetValue(iconId, out var cached)) return cached;

            var sprite = Resources.Load<Sprite>(IconFolder + iconId);
            if (sprite == null)
            {
                if (!warned.Contains(iconId))
                {
                    warned.Add(iconId);
                    Debug.LogWarning($"[Icons] Asset fehlt: Resources/{IconFolder}{iconId}.png — Platzhalter aktiv.");
                }
                sprite = Placeholder;
            }
            cache[iconId] = sprite;
            return sprite;
        }

        /// <summary>Für Selbstdiagnose/Tests: wie viele Icons fehlen wirklich?</summary>
        public static int MissingCount => warned.Count;
    }
}
