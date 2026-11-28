// ETERNIA · LfgRowView.cs — Eintrag der Dungeon-Gruppensuche.
using UnityEngine;
using TMPro;

namespace Eternia.Dungeons.UI
{
    public class LfgRowView : MonoBehaviour
    {
        public TMP_Text titleLabel;
        public TMP_Text detailLabel;

        public void Bind(LfgBucket bucket, LfgEntry entry)
        {
            if (titleLabel) titleLabel.text = $"{entry.name} · {entry.RoleLabel()} · Stufe {entry.level}";
            if (detailLabel)
                detailLabel.text = $"{bucket.dungeonId} / {bucket.difficulty} · sucht {entry.wanted} Spieler";
        }
    }

    public static class LfgEntryExtensions
    {
        public static string RoleLabel(this LfgEntry e) => e.role switch
        {
            "tank" => "Tank",
            "healer" => "Heiler",
            _ => "DPS"
        };
    }
}
