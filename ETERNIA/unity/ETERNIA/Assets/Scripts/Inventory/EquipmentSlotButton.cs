// ============================================================================
// ETERNIA · EquipmentSlotButton.cs
// Ein Ausrüstungsslot im Raster: Icon, Rarerahmen, Slotname, kaputt-Markierung.
// Tippen öffnet den Detaildialog (über StatsBar.OnSlotTapped).
// ============================================================================
using UnityEngine;
using UnityEngine.UI;
using TMPro;
using Eternia.Data;

namespace Eternia.Inventory
{
    public class EquipmentSlotButton : MonoBehaviour
    {
        [Header("Referenzen")]
        public Button button;
        public Image icon;
        public Image frame;
        public TMP_Text slotLabel;
        public TMP_Text itemLevelLabel;
        public GameObject emptyHint;
        public GameObject brokenBadge;

        public System.Action<ItemSlot> Tapped;

        ItemSlot slot;

        void Awake()
        {
            if (button == null) button = GetComponent<Button>();
            if (button != null) button.onClick.AddListener(() => Tapped?.Invoke(slot));
        }

        public void Bind(ItemSlot s, ItemData item)
        {
            slot = s;
            if (slotLabel) slotLabel.text = TooltipBuilder.SlotLabel(s);

            bool has = item != null;
            if (icon)
            {
                icon.enabled = has;
                icon.sprite = has ? IconLibrary.Load(item.iconId) : null;
            }
            if (emptyHint) emptyHint.SetActive(!has);
            if (frame) frame.color = has ? item.Color : new Color(1f, 1f, 1f, 0.12f);
            if (itemLevelLabel)
            {
                itemLevelLabel.gameObject.SetActive(has);
                if (has) itemLevelLabel.text = item.ilvl.ToString();
            }
            if (brokenBadge) brokenBadge.SetActive(has && item.IsBroken);
        }
    }
}
