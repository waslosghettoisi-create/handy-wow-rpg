// ETERNIA · DungeonRowView.cs — eine Zeile in der Dungeon-Auswahl.
using UnityEngine;
using UnityEngine.UI;
using TMPro;

namespace Eternia.Dungeons.UI
{
    public class DungeonRowView : MonoBehaviour
    {
        public Button button;
        public TMP_Text nameLabel;
        public TMP_Text metaLabel;
        public Image selectionMark;
        public GameObject lockBadge;
        public TMP_Text lockLabel;

        public void Bind(DungeonEntry d, bool locked, bool selected, System.Action onClick)
        {
            if (nameLabel) nameLabel.text = d.name;
            if (metaLabel) metaLabel.text = $"Stufe {d.minLevel}+ · {d.rooms} Räume · Gruppe {d.GroupSizeLabel}";
            if (selectionMark) selectionMark.enabled = selected;
            if (lockBadge) lockBadge.SetActive(locked);
            if (lockLabel) lockLabel.text = locked ? $"ab Stufe {d.minLevel}" : "";

            if (button == null) button = GetComponent<Button>();
            if (button != null)
            {
                button.onClick.RemoveAllListeners();
                button.onClick.AddListener(() => onClick?.Invoke());
                button.interactable = !locked;
            }
        }
    }
}
