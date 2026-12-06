// ETERNIA · RaidRowView.cs — eine Zeile in der Raid-Auswahl (10er/20er).
// Zeigt Name, benötigte Gruppengröße, Boss-Anzahl und Sperre.
using UnityEngine;
using UnityEngine.UI;
using TMPro;

namespace Eternia.Dungeons.UI
{
    public class RaidRowView : MonoBehaviour
    {
        public Button button;
        public TMP_Text nameLabel;
        public TMP_Text metaLabel;
        public TMP_Text bossCountLabel;
        public Image selectionMark;
        public GameObject lockBadge;
        public TMP_Text lockLabel;

        public System.Action OnClick;

        public void Bind(DungeonEntry d, int playerLevel, bool selected)
        {
            bool locked = playerLevel < d.minLevel;
            if (nameLabel) nameLabel.text = d.name;
            if (metaLabel) metaLabel.text = $"Raid {d.GroupSizeLabel} Spieler · ab Stufe {d.minLevel}";
            if (bossCountLabel) bossCountLabel.text = d.bossCount > 1 ? $"· {d.bossCount} Bosse" : "";
            if (selectionMark) selectionMark.enabled = selected;
            if (lockBadge) lockBadge.SetActive(locked);
            if (lockLabel) lockLabel.text = locked ? $"ab Stufe {d.minLevel}" : "";

            if (button == null) button = GetComponent<Button>();
            if (button != null)
            {
                button.onClick.RemoveAllListeners();
                button.onClick.AddListener(() => OnClick?.Invoke());
                button.interactable = !locked;
            }
        }
    }
}
