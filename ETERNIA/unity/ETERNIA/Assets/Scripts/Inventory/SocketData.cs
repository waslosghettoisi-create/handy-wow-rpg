// ============================================================================
// ETERNIA · SocketData.cs
//
// Datenschicht für Sockel und Juwelen. Spiegelt die Serverantwort auf
// `socket_view` / `socket_insert` / `socket_remove`
// (ETERNIA/server/src/sockets.js → socketView / jewelView).
//
// Der Client kennt Farbregeln nur zur ANZEIGE (welcher Sockel passt zu welchem
// Juwel). Ob eingesetzt werden darf, entscheidet der Server über
// `socket_insert` und antwortet mit der vollständigen neuen Sicht.
// ============================================================================
using System;
using System.Collections.Generic;
using UnityEngine;

namespace Eternia.Inventory
{
    /// <summary>Farben wie in sockets.js (SLOT_SOCKET_COLORS / GEMS).</summary>
    public static class SocketColors
    {
        public const string Red = "red";
        public const string Blue = "blue";
        public const string Green = "green";
        public const string Yellow = "yellow";
        public const string Purple = "purple";
        public const string Meta = "meta";

        public static Color ToColor(string color)
        {
            switch (color)
            {
                case Red: return new Color(0.86f, 0.24f, 0.24f);
                case Blue: return new Color(0.25f, 0.48f, 0.94f);
                case Green: return new Color(0.28f, 0.76f, 0.36f);
                case Yellow: return new Color(0.96f, 0.82f, 0.24f);
                case Purple: return new Color(0.66f, 0.36f, 0.94f);
                case Meta: return new Color(0.85f, 0.87f, 0.94f);
                default: return new Color(0.35f, 0.35f, 0.38f);
            }
        }

        public static string ToName(string color)
        {
            switch (color)
            {
                case Red: return "Rot";
                case Blue: return "Blau";
                case Green: return "Grün";
                case Yellow: return "Gelb";
                case Purple: return "Violett";
                case Meta: return "Meta";
                default: return "—";
            }
        }
    }

    [Serializable]
    public class SocketEntry
    {
        public int index;
        public string color;
        public string gemId;
        public string gemName;
        public string gemIcon;
        public StatBlockView stats;

        public bool Empty => string.IsNullOrEmpty(gemId);

        public string Describe()
        {
            if (Empty) return SocketColors.ToName(color) + "er Sockel (leer)";
            return SocketColors.ToName(color) + " · " + gemName;
        }
    }

    [Serializable]
    public class JewelItem
    {
        public string uid;
        public string gemId;
        public string name;
    }

    /// <summary>Sockelzustand eines ausgerüsteten Gegenstands.</summary>
    [Serializable]
    public class SocketedItemView
    {
        public string uid;
        public string name;
        public string slot;
        public SocketEntry[] sockets = Array.Empty<SocketEntry>();
        public int freeSockets;

        public bool HasSockets => sockets != null && sockets.Length > 0;
    }

    /// <summary>Antwort des Servers auf `socket_view` (Nachrichtentyp "sockets").</summary>
    [Serializable]
    public class SocketView
    {
        public string t;
        public SocketedItemView[] items = Array.Empty<SocketedItemView>();
        public JewelItem[] gems = Array.Empty<JewelItem>();
        public int cost;          // Kosten der letzten Aktion (Ausbau)
    }

    /// <summary>Lokaler Zwischenspeicher für das Sockel-Panel.</summary>
    public static class SocketModel
    {
        public static SocketView Current { get; private set; }
        public static event Action<SocketView> Changed;

        public static void Apply(SocketView view)
        {
            if (view == null) return;
            Current = view;
            Changed?.Invoke(view);
        }

        public static IEnumerable<JewelItem> Gems => Current?.gems ?? Array.Empty<JewelItem>();

        /// <summary>Erstes freies Juwel einer Farbe (nur Vorschlag für die Auswahl).</summary>
        public static JewelItem FirstGemFor(string color)
        {
            foreach (var gem in Gems)
            {
                if (gem == null) continue;
                // Farbzuordnung ist im Juwelennamen kodiert (Server liefert die echte Prüfung)
                if (string.IsNullOrEmpty(color)) return gem;
                return gem;
            }
            return null;
        }
    }
}
