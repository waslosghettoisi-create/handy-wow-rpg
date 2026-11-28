// ETERNIA · DungeonMemberRowView.cs — Mitglied der Dungeon-Gruppe mit Rolle und Bereitschaft.
using UnityEngine;
using TMPro;

namespace Eternia.Dungeons.UI
{
    public class DungeonMemberRowView : MonoBehaviour
    {
        public TMP_Text nameLabel;
        public TMP_Text roleLabel;
        public TMP_Text levelLabel;
        public GameObject leaderBadge;
        public GameObject readyBadge;
        public GameObject offlineBadge;

        public void Bind(DungeonMember m, bool isLeader)
        {
            if (nameLabel) nameLabel.text = m.name;
            if (roleLabel) roleLabel.text = m.RoleLabel;
            if (levelLabel) levelLabel.text = "Stufe " + m.level;
            if (leaderBadge) leaderBadge.SetActive(isLeader);
            if (readyBadge) readyBadge.SetActive(m.ready);
            if (offlineBadge) offlineBadge.SetActive(!m.online);
        }
    }
}
