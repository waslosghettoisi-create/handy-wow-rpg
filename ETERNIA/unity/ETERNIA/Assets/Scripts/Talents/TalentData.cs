// ============================================================================
// ETERNIA · TalentData.cs
//
// Datenschicht für das Talentsystem. Spiegelt die Serverantwort auf
// `talent_view` / `talent_learn` / `talent_spec` / `talent_reset`
// (ETERNIA/server/src/talents.js → allocationView).
//
// WICHTIG: Der Client rechnet NICHTS. Er zeigt Punkte, Ränge, Sperren und
// Boni so an, wie der Server sie liefert. Ein Klick schickt nur eine Absicht
// ("lerne Talent X") und wartet auf die neue Ansicht.
// ============================================================================
using System;
using System.Collections.Generic;
using UnityEngine;

namespace Eternia.Talents
{
    /// <summary>Ein einzelnes Talent in einer Spezialisierung.</summary>
    [Serializable]
    public class TalentNode
    {
        public string id;
        public string name;
        public int tier;
        public int maxRank;
        public string icon;
        public string description;
        public int rank;
        public bool locked;      // Tier-Barriere noch nicht erreicht
        public bool active;      // aktive Fähigkeit (Slot 3)

        public bool Maxed => rank >= maxRank;
        public bool CanLearn => !locked && rank < maxRank;
        public float Progress => maxRank > 0 ? (float)rank / maxRank : 0f;
    }

    /// <summary>Eine Spezialisierung (3 pro Klasse).</summary>
    [Serializable]
    public class TalentSpec
    {
        public string id;
        public string name;
        public string role;
        public string icon;
        public string summary;
        public bool active;
        public int spent;
        public TalentNode[] talents = Array.Empty<TalentNode>();
    }

    /// <summary>Aktive Talentfähigkeit (belegt Slot 3).</summary>
    [Serializable]
    public class TalentActive
    {
        public string id;
        public string name;
        public string icon;
        public int cost;
        public float cd;
        public string specId;
    }

    /// <summary>Zusammenfassung der passiven Boni (Prozentwerte, 0.05 = +5 %).</summary>
    [Serializable]
    public class TalentBonuses
    {
        public float dmgPct;
        public float hpPct;
        public float mpPct;
        public float armorPct;
        public float hastePct;
        public float healPct;
        public float damageTakenPct;
        public float manaCostPct;
        public float critAdd;

        public string Describe()
        {
            var parts = new List<string>();
            if (dmgPct != 0) parts.Add("Schaden " + Pct(dmgPct));
            if (hpPct != 0) parts.Add("Leben " + Pct(hpPct));
            if (armorPct != 0) parts.Add("Rüstung " + Pct(armorPct));
            if (hastePct != 0) parts.Add("Tempo " + Pct(hastePct));
            if (healPct != 0) parts.Add("Heilung " + Pct(healPct));
            if (damageTakenPct != 0) parts.Add("Schadensnahme " + Pct(damageTakenPct));
            if (manaCostPct != 0) parts.Add("Manakosten " + Pct(manaCostPct));
            return parts.Count == 0 ? "Keine Boni" : string.Join(" · ", parts);
        }

        static string Pct(float v) => (v > 0 ? "+" : "") + Mathf.RoundToInt(v * 100f) + " %";
    }

    /// <summary>Vollständige Talentansicht des Servers.</summary>
    [Serializable]
    public class TalentView
    {
        public int level;
        public string activeSpec;
        public int pointsTotal;
        public int pointsSpent;
        public int pointsFree;
        public TalentSpec[] specs = Array.Empty<TalentSpec>();
        public TalentActive[] actives = Array.Empty<TalentActive>();
        public TalentBonuses bonuses = new TalentBonuses();
        public int respecCost;

        public TalentSpec SpecOf(string id)
        {
            if (string.IsNullOrEmpty(id)) return null;
            foreach (var s in specs) if (s != null && s.id == id) return s;
            return null;
        }

        public TalentNode NodeOf(string talentId)
        {
            foreach (var s in specs)
            {
                if (s == null || s.talents == null) continue;
                foreach (var t in s.talents) if (t != null && t.id == talentId) return t;
            }
            return null;
        }

        public bool CanSpend => pointsFree > 0;
    }

    /// <summary>Lokaler Zwischenspeicher, damit UI-Panels ohne Server neu zeichnen können.</summary>
    public static class TalentModel
    {
        public static TalentView Current { get; private set; }

        public static event Action<TalentView> Changed;

        public static void Apply(TalentView view)
        {
            if (view == null) return;
            Current = view;
            Changed?.Invoke(view);
        }

        public static void Clear()
        {
            Current = null;
            Changed?.Invoke(null);
        }

        /// <summary>Punkte, die in einer Spec stecken (für die Spec-Karte).</summary>
        public static int SpentIn(string specId)
        {
            if (Current == null) return 0;
            var spec = Current.SpecOf(specId);
            return spec != null ? spec.spent : 0;
        }
    }
}
