// ============================================================================
// ETERNIA · RaidPanel.cs
// Raid-Auswahl und Sammelphase — die 10er/20er-Oberfläche.
//
// Bewusst getrennt vom DungeonPanel: ein Raid hat eine andere Bedienlogik
// (Sammelphase statt sofortigem Start, Boss-Kette statt einem Boss, feste
// Gruppengröße). Der Code enthält KEINE Spiellogik — er zeigt nur Serverdaten
// und schickt Anfragen.
//
// Smartphone-Layout: alles in einer vertikalen Scroll-Liste, jede Zeile
// mindestens 96 px hoch (Daumen-Zielgröße), keine Hover-Abhängigkeiten.
// ============================================================================
using System;
using System.Collections.Generic;
using TMPro;
using UnityEngine;
using UnityEngine.UI;

namespace Eternia.Dungeons.UI
{
    public class RaidPanel : MonoBehaviour
    {
        [Header("Liste")]
        public Transform raidListRoot;
        public RaidRowView raidRowPrefab;
        public GameObject emptyHint;
        public TMP_Text headerLabel;

        [Header("Detail")]
        public GameObject detailRoot;
        public TMP_Text raidNameLabel;
        public TMP_Text atmosphereLabel;
        public TMP_Text requirementsLabel;     // Stufe + Gruppengröße
        public TMP_Text bossChainLabel;        // "Sera → Nyx"
        public TMP_Text rewardLabel;
        public Transform difficultyRoot;
        public DifficultyButtonView difficultyButtonPrefab;

        [Header("Sammelphase")]
        public GameObject collectRoot;
        public TMP_Text collectLabel;          // "6/10 Spieler"
        public Slider collectBar;
        public Button joinQueueButton;
        public Button leaveQueueButton;
        public GameObject readyNote;

        [Header("Aktionen")]
        public Button matchButton;             // "Automatisch suchen"
        public Button infoButton;

        readonly List<RaidRowView> rows = new List<RaidRowView>();
        readonly List<DifficultyButtonView> difficultyButtons = new List<DifficultyButtonView>();

        DungeonClient client;
        string selectedRaidId;
        bool queued;

        void Awake()
        {
            client = DungeonClient.Instance;
        }

        void OnEnable()
        {
            if (client == null) client = DungeonClient.Instance;
            if (client == null) return;

            client.OnList += HandleList;
            client.OnRaidList += HandleRaidList;
            client.OnCollect += HandleCollect;
            client.OnCreated += HandleCreated;
            client.OnInstanceUpdated += HandleInstance;
            client.OnLeft += HandleLeft;
            client.OnError += HandleError;

            if (joinQueueButton) joinQueueButton.onClick.AddListener(JoinQueue);
            if (leaveQueueButton) leaveQueueButton.onClick.AddListener(LeaveQueue);
            if (matchButton) matchButton.onClick.AddListener(StartMatch);
            if (infoButton) infoButton.onClick.AddListener(Refresh);

            Refresh();
        }

        void OnDisable()
        {
            if (client == null) return;
            client.OnList -= HandleList;
            client.OnRaidList -= HandleRaidList;
            client.OnCollect -= HandleCollect;
            client.OnCreated -= HandleCreated;
            client.OnInstanceUpdated -= HandleInstance;
            client.OnLeft -= HandleLeft;
            client.OnError -= HandleError;
        }

        /* ---------- Anfragen ---------- */

        public void Refresh()
        {
            client?.RequestList();
            client?.RequestRaids();
        }

        public void SelectRaid(string raidId)
        {
            selectedRaidId = raidId;
            RenderDetail();
        }

        public void JoinQueue()
        {
            var raid = SelectedRaid();
            if (raid == null) return;
            client?.QueueForGroup(raid.id, client.SelectedDifficulty);
            queued = true;
            if (collectLabel) collectLabel.text = "In der Warteschlange …";
        }

        public void LeaveQueue()
        {
            client?.LeaveQueue();
            queued = false;
            Refresh();
        }

        public void StartMatch()
        {
            var raid = SelectedRaid();
            if (raid == null) return;
            // Der Server entscheidet: sammelt Spieler, bis 10/20 voll sind.
            client?.RequestRaidMatch(raid.id, client.SelectedDifficulty);
            queued = true;
            if (collectLabel) collectLabel.text = "Suche Mitspieler …";
        }

        /* ---------- Serverdaten ---------- */

        void HandleList(DungeonListMessage m)
        {
            BuildRows(m.RaidsOrEmpty);
            RenderDetail();
        }

        void HandleRaidList(RaidListMessage m)
        {
            if ((m.raids == null || m.raids.Length == 0) && client != null)
            {
                // Falls die Liste nur über dungeon_list kam, ist hier nichts zu tun.
                if (client.Raids == null || client.Raids.Length == 0) BuildRows(new DungeonEntry[0]);
            }
            RenderOpen(m.open);
        }

        void HandleCollect(InDungeonCollect m)
        {
            if (collectRoot) collectRoot.SetActive(true);
            if (collectLabel) collectLabel.text = m.Label;
            if (collectBar)
            {
                collectBar.minValue = 0;
                collectBar.maxValue = m.RequiredSize > 0 ? m.RequiredSize : 1;
                collectBar.value = m.members;
            }
            if (readyNote) readyNote.SetActive(m.IsFull);
        }

        void HandleCreated(InDungeonCreated m)
        {
            if (m.instance == null) return;
            if (!m.instance.IsRaid) return;
            if (detailRoot) detailRoot.SetActive(true);
            HandleCollect(new InDungeonCollect
            {
                instanceId = m.instance.id,
                members = m.instance.members != null ? m.instance.members.Length : 0,
                required = m.required,
                complete = !m.collecting
            });
        }

        void HandleInstance(DungeonInstanceView v)
        {
            if (v == null || !v.IsRaid) return;
            if (collectLabel) collectLabel.text = v.IsCollecting
                ? $"{v.members?.Length ?? 0}/{v.minGroupSize} Spieler"
                : $"Bereit — {v.members?.Length ?? 0}/{v.maxGroupSize}";
            if (collectRoot) collectRoot.SetActive(v.IsWaiting || v.IsActive);
            if (collectBar && v.minGroupSize > 0)
            {
                collectBar.maxValue = v.minGroupSize;
                collectBar.value = v.members?.Length ?? 0;
            }
        }

        void HandleLeft(InDungeonLeft m)
        {
            queued = false;
            if (collectRoot) collectRoot.SetActive(false);
            Refresh();
        }

        void HandleError(string message)
        {
            if (collectLabel) collectLabel.text = "Fehler: " + message;
        }

        /* ---------- Aufbau ---------- */

        void BuildRows(DungeonEntry[] raids)
        {
            foreach (var r in rows) if (r) Destroy(r.gameObject);
            rows.Clear();

            bool any = raids != null && raids.Length > 0;
            if (emptyHint) emptyHint.SetActive(!any);
            if (!any) return;

            if (string.IsNullOrEmpty(selectedRaidId)) selectedRaidId = raids[0].id;

            foreach (var raid in raids)
            {
                var row = Instantiate(raidRowPrefab, raidListRoot);
                row.Bind(raid, client != null ? client.PlayerLevel : 1, raid.id == selectedRaidId);
                var id = raid.id;
                row.OnClick += () => SelectRaid(id);
                rows.Add(row);
            }
            RenderDetail();
        }

        void RenderDetail()
        {
            var raid = SelectedRaid();
            if (raid == null)
            {
                if (detailRoot) detailRoot.SetActive(false);
                return;
            }
            if (detailRoot) detailRoot.SetActive(true);
            if (raidNameLabel) raidNameLabel.text = raid.name;
            if (atmosphereLabel) atmosphereLabel.text = raid.atmosphere;
            if (requirementsLabel)
            {
                requirementsLabel.text =
                    $"Ab Stufe {raid.minLevel} · Gruppe {raid.GroupSizeLabel} Spieler" +
                    (raid.recommendedLevel > 0 ? $" · empfohlen {raid.recommendedLevel}" : "");
            }
            if (bossChainLabel)
            {
                var names = new List<string>();
                if (raid.bosses != null) foreach (var b in raid.bosses) names.Add(b.name);
                bossChainLabel.text = names.Count > 0 ? string.Join(" → ", names) : raid.boss != null ? raid.boss.name : "";
            }
            if (headerLabel) headerLabel.text = raid.bossCount > 1 ? "Raid" : "Dungeon";
            RenderDifficulty();
        }

        void RenderDifficulty()
        {
            if (difficultyRoot == null || difficultyButtonPrefab == null || client == null) return;
            foreach (var b in difficultyButtons) if (b) Destroy(b.gameObject);
            difficultyButtons.Clear();
            if (client.Difficulties == null) return;

            foreach (var diff in client.Difficulties)
            {
                var btn = Instantiate(difficultyButtonPrefab, difficultyRoot);
                bool locked = client.PlayerLevel < diff.minLevel;
                btn.Bind(diff, diff.id == client.SelectedDifficulty, locked, () =>
                {
                    client.SelectedDifficulty = diff.id;
                    RenderDifficulty();
                });
                difficultyButtons.Add(btn);
            }
        }

        void RenderOpen(OpenRaidEntry[] open)
        {
            if (open == null || open.Length == 0)
            {
                if (collectRoot) collectRoot.SetActive(false);
                return;
            }
            // Nur die eigene Sammelphase zeigen (die Instanz-ID kennt der Server, nicht der Client)
            var mine = client?.Current;
            if (mine == null) return;
            foreach (var o in open)
            {
                if (o.instanceId != mine.id) continue;
                if (collectRoot) collectRoot.SetActive(true);
                if (collectLabel) collectLabel.text = o.ProgressLabel + " Spieler";
                if (collectBar && o.required != null && o.required.Length > 0)
                {
                    collectBar.maxValue = Mathf.Max(o.required);
                    collectBar.value = o.members;
                }
                return;
            }
        }

        DungeonEntry SelectedRaid()
        {
            if (client == null || string.IsNullOrEmpty(selectedRaidId)) return null;
            var list = client.Raids;
            if (list == null) return null;
            foreach (var r in list) if (r.id == selectedRaidId) return r;
            return null;
        }
    }
}
