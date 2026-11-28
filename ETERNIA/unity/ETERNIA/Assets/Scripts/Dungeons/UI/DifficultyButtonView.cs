// ETERNIA · DifficultyButtonView.cs — Normal/Schwer/Albtraum/Hölle.
using UnityEngine;
using UnityEngine.UI;
using TMPro;

namespace Eternia.Dungeons.UI
{
    public class DifficultyButtonView : MonoBehaviour
    {
        public Button button;
        public TMP_Text label;
        public TMP_Text subLabel;
        public Image background;
        public Image selectionMark;

        public void Bind(DifficultyEntry d, bool selected, bool locked, System.Action onClick)
        {
            if (label) label.text = d.name;
            if (subLabel) subLabel.text = locked ? $"ab Stufe {d.minLevel}" : $"Loot ×{d.lootMult:0.#}";

            Color c = Color.white;
            if (!string.IsNullOrEmpty(d.color) && ColorUtility.TryParseHtmlString(d.color, out var parsed)) c = parsed;
            if (label) label.color = locked ? new Color(1, 1, 1, 0.35f) : c;
            if (background) background.color = selected ? new Color(c.r, c.g, c.b, 0.28f) : new Color(1, 1, 1, 0.07f);
            if (selectionMark) selectionMark.enabled = selected;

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
