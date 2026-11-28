// ============================================================================
// ETERNIA · StatsBar.cs
// Ausrüstungsansicht (8 Slots) + Werteübersicht. Zeigt AUSSCHLIESSLICH
// Serverwerte (inventoryView.stats). Der Client rechnet hier nichts nach —
// die Vorschau-Rechnung liegt in Combat/AttributeRules.cs.
// ============================================================================
using System.Collections.Generic;
using UnityEngine;
using TMPro;
using Eternia.Data;

namespace Eternia.Inventory
{
    public class StatsBar : MonoBehaviour
    {
        [Header("Werte (Server)")]
        public TMP_Text damageLabel;
        public TMP_Text healthLabel;
        public TMP_Text manaLabel;
        public TMP_Text armorLabel;
        public TMP_Text critLabel;

        [Header("Ausrüstungsraster")]
        [Tooltip("8 Buttons in der Reihenfolge aus TooltipBuilder.DisplayOrder")]
        public EquipmentSlotButton[] slotButtons = new EquipmentSlotButton[8];

        public System.Action<ItemSlot> OnSlotTapped;

        [Header("Zustand")]
        public TMP_Text durabilityWarning;

        public void Bind(InventoryView view)
        {
            var stats = view?.stats;
            if (stats != null)
            {
                if (damageLabel) damageLabel.text = $"⚔ {stats.dmg:0.#}";
                if (healthLabel) healthLabel.text = $"❤ {stats.hp}";
                if (manaLabel) manaLabel.text = $"◆ {stats.mp}";
                if (armorLabel) armorLabel.text = $"🛡 {stats.arm}";
                if (critLabel) critLabel.text = $"✶ {stats.crit * 100f:0.0}%";
            }

            for (int i = 0; i < slotButtons.Length && i < TooltipBuilder.DisplayOrder.Length; i++)
            {
                var btn = slotButtons[i];
                if (btn == null) continue;
                var slot = TooltipBuilder.DisplayOrder[i];
                var item = view?.EquipmentBySlot(slot);
                btn.Bind(slot, item);
                btn.Tapped = OnSlotTapped;
            }

            if (durabilityWarning)
            {
                var broken = new List<string>();
                foreach (var slot in TooltipBuilder.DisplayOrder)
                {
                    var it = view?.EquipmentBySlot(slot);
                    if (it != null && it.IsBroken) broken.Add(TooltipBuilder.SlotLabel(slot));
                }
                durabilityWarning.gameObject.SetActive(broken.Count > 0);
                if (broken.Count > 0)
                    durabilityWarning.text = "Zerbrochen: " + string.Join(", ", broken);
            }
        }
    }
}
