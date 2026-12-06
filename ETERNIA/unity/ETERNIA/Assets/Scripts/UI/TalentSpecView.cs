// ============================================================================
// ETERNIA · TalentSpecView.cs
//
// Eine Spezialisierungs-Spalte im Talentbaum: Kopf (Name, Rolle, Punkte),
// Talentzeilen mit Rang-Punkten und Sperrhinweis, Fußknopf zum Wählen.
//
// Die View enthält KEINE Regel-Logik. Sie stellt nur dar, was der Server in
// TalentView geliefert hat, und meldet Klicks über C#-Delegates nach oben.
// ============================================================================
using System;
using UnityEngine;
using UnityEngine.UI;
using TMPro;
using Eternia.Talents;

namespace Eternia.UI
{
    [Serializable]
    public class TalentRow
    {
        public Button button;
        public Image icon;
        public TMP_Text nameLabel;
        public TMP_Text rankLabel;
        public TMP_Text descLabel;
        public Image[] pips = Array.Empty<Image>();   // Rangpunkte
        public GameObject lockIcon;
        public GameObject activeTag;
    }

    public class TalentSpecView : MonoBehaviour
    {
        [Header("Kopf")]
        public TMP_Text nameLabel;
        public TMP_Text roleLabel;
        public TMP_Text spentLabel;
        public Image iconImage;
        public GameObject activeFrame;
        public Button chooseButton;
        public TMP_Text chooseLabel;

        [Header("Talente")]
        [Tooltip("Sechs Talentzeilen in Serverreihenfolge (Tier 1 → Tier 3)")]
        public TalentRow[] rows = new TalentRow[6];

        [Header("Sperre")]
        public GameObject lockedOverlay;
        public TMP_Text lockedLabel;

        TalentSpec spec;
        TalentView view;
        Action<string> onLearn;
        Action<string> onChooseSpec;

        public void Bind(TalentSpec s, TalentView fullView, Action<string> learn, Action<string> choose)
        {
            spec = s;
            view = fullView;
            onLearn = learn;
            onChooseSpec = choose;

            if (s == null)
            {
                if (nameLabel != null) nameLabel.text = "—";
                if (lockedOverlay != null) lockedOverlay.SetActive(true);
                if (lockedLabel != null) lockedLabel.text = "Keine Daten";
                return;
            }

            if (nameLabel != null) nameLabel.text = s.name;
            if (roleLabel != null) roleLabel.text = RoleName(s.role);
            if (spentLabel != null) spentLabel.text = s.spent + " Punkte";
            if (iconImage != null && TryIcon(s.icon, out var sprite)) iconImage.sprite = sprite;
            if (activeFrame != null) activeFrame.SetActive(s.active);
            if (lockedOverlay != null) lockedOverlay.SetActive(!s.active && s.spent == 0);
            if (lockedLabel != null) lockedLabel.text = "Spezialisierung wählen, um hier zu investieren";

            if (chooseButton != null)
            {
                chooseButton.onClick.RemoveAllListeners();
                bool canChoose = fullView != null && fullView.level >= 10 && !s.active;
                chooseButton.interactable = canChoose;
                chooseButton.onClick.AddListener(() => onChooseSpec?.Invoke(s.id));
            }
            if (chooseLabel != null)
                chooseLabel.text = s.active ? "Aktiv" : (fullView != null && fullView.level < 10 ? "ab Stufe 10" : "Wählen");

            BindRows(s, fullView);
        }

        void BindRows(TalentSpec s, TalentView fullView)
        {
            var talents = s.talents ?? new TalentNode[0];
            for (int i = 0; i < rows.Length; i++)
            {
                var row = rows[i];
                if (row == null) continue;
                var t = i < talents.Length ? talents[i] : null;
                bool show = t != null;
                if (row.button != null) row.button.gameObject.SetActive(show);
                if (!show) continue;

                if (row.nameLabel != null) row.nameLabel.text = t.name;
                if (row.rankLabel != null) row.rankLabel.text = t.rank + "/" + t.maxRank;
                if (row.descLabel != null) row.descLabel.text = t.description;
                if (row.icon != null && TryIcon(t.icon, out var sprite)) row.icon.sprite = sprite;
                if (row.lockIcon != null) row.lockIcon.SetActive(t.locked);
                if (row.activeTag != null) row.activeTag.SetActive(t.active);

                for (int p = 0; p < row.pips.Length; p++)
                {
                    if (row.pips[p] == null) continue;
                    row.pips[p].gameObject.SetActive(p < t.maxRank);
                    row.pips[p].color = p < t.rank ? new Color(0.98f, 0.78f, 0.24f) : new Color(0.25f, 0.25f, 0.3f);
                }

                var button = row.button;
                if (button != null)
                {
                    button.onClick.RemoveAllListeners();
                    // Nur klickbar, wenn Server die Sperre nicht setzt UND Punkte frei sind
                    bool canLearn = !t.locked && t.rank < t.maxRank && fullView != null && fullView.pointsFree > 0;
                    button.interactable = canLearn;
                    string id = t.id;
                    button.onClick.AddListener(() => onLearn?.Invoke(id));
                }
            }
        }

        static string RoleName(string role)
        {
            switch (role)
            {
                case "tank": return "Tank";
                case "heal": return "Heilung";
                case "dps": return "Schaden";
                default: return role ?? "—";
            }
        }

        /// <summary>Emoji-Platzhalter werden nicht als Sprite geladen — Icons kommen aus dem Asset-Set.</summary>
        static bool TryIcon(string iconId, out Sprite sprite)
        {
            sprite = null;
            if (string.IsNullOrEmpty(iconId)) return false;
            // Keine Art-Assets im Repo: Icon bleibt null, Text/Emoji trägt die Information.
            return false;
        }
    }
}
