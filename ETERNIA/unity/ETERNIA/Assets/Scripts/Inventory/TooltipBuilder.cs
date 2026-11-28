// ============================================================================
// ETERNIA · TooltipBuilder.cs
// Baut den deutschen Beschreibungstext eines Gegenstands — reine Textlogik
// ohne UI-Abhängigkeit, damit überall wiederverwendbar und testbar.
// ============================================================================
using System.Collections.Generic;
using System.Globalization;
using System.Text;
using Eternia.Data;

namespace Eternia.Inventory
{
    public class TooltipContent
    {
        public string Title;
        public string Subtitle;
        public string Body;
        public string Lore;
        public string Compare;
        public string RarityName;
        public UnityEngine.Color Color;
        public List<string> Lines = new List<string>();
    }

    public static class TooltipBuilder
    {
        public static string SlotLabel(ItemSlot slot) => slot switch
        {
            ItemSlot.Weapon => "Waffe",
            ItemSlot.Helm => "Kopf",
            ItemSlot.Chest => "Brust",
            ItemSlot.Gloves => "Hände",
            ItemSlot.Legs => "Beine",
            ItemSlot.Boots => "Füße",
            ItemSlot.Ring => "Ring",
            ItemSlot.Amulet => "Amulett",
            _ => "—"
        };

        /// <summary>Slot-Namen der Ausrüstungsansicht in Anzeigereihenfolge.</summary>
        public static readonly ItemSlot[] DisplayOrder =
        {
            ItemSlot.Helm, ItemSlot.Amulet, ItemSlot.Chest, ItemSlot.Gloves,
            ItemSlot.Weapon, ItemSlot.Legs, ItemSlot.Ring, ItemSlot.Boots
        };

        public static string KindLabel(ItemData item)
        {
            if (item == null) return "Gegenstand";
            if (item.kind == "weapon") return "Waffe";
            if (item.IsEquipment) return SlotLabel(item.SlotEnum);
            if (item.kind == "consumable") return "Verbrauchsgegenstand";
            if (item.kind == "material") return "Material";
            return "Gegenstand";
        }

        public static TooltipContent Build(ItemData item, int level = 1, ItemData equippedInSlot = null,
                                          StatBlockView delta = null)
        {
            if (item == null) return null;
            var t = new TooltipContent
            {
                Title = item.name,
                Color = item.Color,
                RarityName = string.IsNullOrEmpty(item.rarityName) ? item.RarityEnum.ToString() : item.rarityName
            };
            t.Subtitle = $"{KindLabel(item)} · {t.RarityName}";

            var lines = t.Lines;
            if (item.IsEquipment)
            {
                lines.Add($"Itemlevel {item.ilvl}");
                if (item.damage > 0) lines.Add($"+{item.damage:0} Schaden");
                if (item.armor > 0) lines.Add($"+{item.armor:0} Rüstung");
                if (item.strength > 0) lines.Add($"+{item.strength} Stärke");
                if (item.intelligence > 0) lines.Add($"+{item.intelligence} Intelligenz");
                if (item.agility > 0) lines.Add($"+{item.agility} Beweglichkeit");
                if (item.stamina > 0) lines.Add($"+{item.stamina} Ausdauer");
                if (item.crit > 0) lines.Add($"+{item.crit * 100f:0.0}% kritische Trefferchance");
                if (item.affixes != null)
                    foreach (var af in item.affixes)
                        if (af != null) lines.Add($"+{af.v:0.#} {AffixLabel(af.k)}");
                lines.Add(level >= item.levelReq
                    ? $"Benötigt Stufe {item.levelReq}"
                    : $"<color=#f87171>Benötigt Stufe {item.levelReq} (du hast {level})</color>");
                if (item.maxDurability > 0)
                    lines.Add(item.IsBroken
                        ? "<color=#f87171>Zerbrochen — nur halbe Wirkung</color>"
                        : $"Haltbarkeit {item.durability}/{item.maxDurability}");
            }
            else
            {
                lines.Add(item.kind == "consumable" ? "Verbrauchsgegenstand" : "Material");
                if (item.count > 1) lines.Add($"Stapel: {item.count}/{item.stackSize}");
                if (item.use != null && (item.use.healPercent > 0 || item.use.manaPercent > 0))
                    lines.Add("Beim Benutzen: sofortige Heilung");
            }

            if (item.sellValue > 0) lines.Add($"Verkaufswert: {item.sellValue} Gold");

            t.Body = string.Join("\n", lines);
            t.Lore = item.description;

            if (delta != null && item.IsEquipment)
            {
                var sb = new StringBuilder("Vergleich zum angelegten Gegenstand:\n");
                sb.AppendLine(CompareLine("Schaden", delta.dmg, "0"));
                sb.AppendLine(CompareLine("Rüstung", delta.arm, "0"));
                sb.AppendLine(CompareLine("Leben", delta.hp, "0"));
                sb.AppendLine(CompareLine("Mana", delta.mp, "0"));
                sb.Append(CompareLine("Krit %", delta.crit * 100f, "0.0"));
                t.Compare = sb.ToString();
            }
            return t;
        }

        static string CompareLine(string label, float diff, string fmt)
        {
            if (System.Math.Abs(diff) < (fmt == "0.0" ? 0.05f : 0.5f))
                return $"{label}: gleich";
            string color = diff > 0 ? "#4ade80" : "#f87171";
            string sign = diff > 0 ? "+" : "";
            return $"{label}: <color={color}>{sign}{diff.ToString(fmt, CultureInfo.InvariantCulture)}</color>";
        }

        public static string AffixLabel(string key) => key switch
        {
            "crit" => "kritische Trefferchance (%)",
            "dmg" => "Schaden",
            "arm" => "Rüstung",
            "str" => "Stärke",
            "int" => "Intelligenz",
            "agi" => "Beweglichkeit",
            "sta" => "Ausdauer",
            _ => key
        };

        /// <summary>Kurzer Bestätigungstext für gefährliche Aktionen (deutsch).</summary>
        public static string ConfirmText(string action, ItemData item)
        {
            string name = item?.name ?? "Gegenstand";
            return action switch
            {
                "sell" => $"„{name}“ für {item?.sellValue ?? 0} Gold verkaufen?",
                "drop" => $"„{name}“ endgültig wegwerfen? Das kann nicht rückgängig gemacht werden.",
                "sell_equipped" => $"Angelegten Gegenstand „{name}“ für {item?.sellValue ?? 0} Gold verkaufen?",
                "repair" => "Gesamte Ausrüstung reparieren lassen? (Goldkosten je Haltbarkeit)",
                _ => $"„{name}“ — wirklich?"
            };
        }
    }
}
