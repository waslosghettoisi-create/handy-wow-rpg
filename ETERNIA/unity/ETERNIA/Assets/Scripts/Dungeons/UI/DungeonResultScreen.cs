// ============================================================================
// ETERNIA · DungeonResultScreen.cs
// Abschluss- und Niederlagenbildschirm.
//
// Abschluss: zeigt XP, Gold, Gegenstände und Dauer — alles aus der
// Server-Nachricht "dungeon_cleared" (keine Client-Schätzung).
// Niederlage/Wipe: "dungeon_wipe" mit Countdown bis zum Boss-Reset.
// ============================================================================
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UI;
using TMPro;

namespace Eternia.Dungeons.UI
{
    public class DungeonResultScreen : MonoBehaviour
    {
        public static DungeonResultScreen Instance { get; private set; }

        [Header("Panel")]
        public GameObject root;
        public Image backdrop;
        public TMP_Text headline;
        public TMP_Text subline;

        [Header("Belohnungen")]
        public GameObject rewardRoot;
        public TMP_Text xpLabel;
        public TMP_Text goldLabel;
        public TMP_Text itemsLabel;
        public TMP_Text durationLabel;
        public TMP_Text perPlayerLabel;

        [Header("Loot-Liste")]
        public Transform lootListRoot;
        public TMP_Text lootRowPrefab;

        [Header("Niederlage")]
        public GameObject wipeRoot;
        public TMP_Text wipeLabel;
        public TMP_Text wipeCountdownLabel;

        [Header("Knöpfe")]
        public Button closeButton;
        public Button retryButton;
        public Button leaveButton;

        [Header("Farben")]
        public Color victoryColor = new Color(0.98f, 0.78f, 0.25f);
        public Color defeatColor = new Color(0.80f, 0.25f, 0.25f);

        readonly List<GameObject> lootRows = new List<GameObject>();
        DungeonClient client;
        float resetIn;
        string lastDungeon;
        string lastDifficulty;

        void Awake()
        {
            Instance = this;
            if (root != null) root.SetActive(false);
            if (closeButton) closeButton.onClick.AddListener(Hide);
            if (leaveButton) leaveButton.onClick.AddListener(() => { client?.Leave(); Hide(); });
            if (retryButton) retryButton.onClick.AddListener(Retry);
        }

        System.Collections.IEnumerator Start()
        {
            while (DungeonClient.Instance == null) yield return null;
            client = DungeonClient.Instance;
            client.OnCleared += ShowVictory;
            client.OnWipe += ShowWipe;
            client.OnKill += ShowLoot;
            client.OnLeft += _ => Hide();
        }

        void Update()
        {
            if (resetIn > 0f)
            {
                resetIn -= Time.deltaTime;
                if (wipeCountdownLabel)
                    wipeCountdownLabel.text = resetIn > 0f
                        ? $"Boss-Reset in {Mathf.CeilToInt(resetIn)} s"
                        : "Boss zurückgesetzt — weiter geht's";
            }
        }

        void ShowVictory(InDungeonCleared m)
        {
            lastDungeon = m.dungeon;
            lastDifficulty = m.difficulty;
            if (root) root.SetActive(true);
            if (backdrop) backdrop.color = new Color(0f, 0f, 0f, 0.72f);
            if (headline) { headline.text = "Dungeon abgeschlossen"; headline.color = victoryColor; }
            if (subline)
            {
                string name = NameOf(m.dungeon);
                subline.text = $"{name} · {DifficultyName(m.difficulty)} · {m.DurationLabel}";
            }
            if (rewardRoot) rewardRoot.SetActive(true);
            if (wipeRoot) wipeRoot.SetActive(false);
            if (xpLabel) xpLabel.text = "+" + m.xp.ToString("N0") + " XP";
            if (goldLabel) goldLabel.text = "+" + m.gold.ToString("N0") + " Gold";
            if (itemsLabel) itemsLabel.text = "+" + m.items + (m.items == 1 ? " Gegenstand" : " Gegenstände");
            if (durationLabel) durationLabel.text = m.DurationLabel;

            if (perPlayerLabel)
            {
                var lines = new List<string>();
                if (m.rewards != null)
                    foreach (var r in m.rewards)
                    {
                        string who = r.charId ?? "?";
                        if (r.alreadyGranted) lines.Add($"{who}: bereits vergeben");
                        else if (r.offline) lines.Add($"{who}: im Postfach (offline)");
                        else lines.Add($"{who}: {r.xp} XP · {r.gold} Gold · {r.items} Items");
                    }
                perPlayerLabel.text = string.Join("\n", lines);
            }
            if (client != null) client.RequestProgress();
        }

        void ShowWipe(InDungeonWipe m)
        {
            if (root) root.SetActive(true);
            if (backdrop) backdrop.color = new Color(0.12f, 0f, 0f, 0.7f);
            if (headline) { headline.text = "Gruppe ausgelöscht"; headline.color = defeatColor; }
            if (subline) subline.text = $"Wipe #{m.wipeCount} — der Boss wird zurückgesetzt.";
            if (rewardRoot) rewardRoot.SetActive(false);
            if (wipeRoot) wipeRoot.SetActive(true);
            resetIn = m.resetIn;
            if (wipeLabel) wipeLabel.text = "Kein Fortschritt verloren. Ausrüstung prüfen und erneut versuchen.";
            if (retryButton) retryButton.gameObject.SetActive(false);
        }

        void ShowLoot(InDungeonKill m)
        {
            if (m?.drops == null || m.drops.Length == 0) return;
            if (lootListRoot == null || lootRowPrefab == null) return;
            foreach (var row in lootRows) if (row != null) Destroy(row);
            lootRows.Clear();

            foreach (var d in m.drops)
            {
                var label = Instantiate(lootRowPrefab, lootListRoot);
                label.text = $"{d.name}" + (d.mailbox ? "  (Postfach)" : "") + (d.equipped ? "  ✓ angelegt" : "");
                label.color = RarityColor(d.rarity);
                lootRows.Add(label.gameObject);
            }
        }

        void Retry()
        {
            if (client == null || string.IsNullOrEmpty(lastDungeon)) { Hide(); return; }
            client.CreateDungeon(lastDungeon, lastDifficulty ?? "normal");
        }

        public void Hide()
        {
            if (root) root.SetActive(false);
        }

        string NameOf(string dungeonId)
        {
            if (client?.Dungeons != null)
                foreach (var d in client.Dungeons) if (d.id == dungeonId) return d.name;
            return dungeonId;
        }

        string DifficultyName(string id)
        {
            if (client?.Difficulties != null)
                foreach (var d in client.Difficulties) if (d.id == id) return d.name;
            return id;
        }

        static Color RarityColor(string rarity) => rarity switch
        {
            "mythic" => new Color32(255, 107, 53, 255),
            "legendary" => new Color32(251, 191, 36, 255),
            "epic" => new Color32(192, 132, 252, 255),
            "rare" => new Color32(96, 165, 250, 255),
            "uncommon" => new Color32(74, 222, 128, 255),
            _ => new Color32(185, 190, 201, 255)
        };
    }
}
