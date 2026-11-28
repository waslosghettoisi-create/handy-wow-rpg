// ============================================================================
// ETERNIA · DungeonPanel.cs
// Dungeon-Auswahl + Gruppenübersicht + Schwierigkeitswahl + Eintrittsbestätigung.
// Für Smartphones: große Trefferflächen, zwei Spalten, Scrollen, ein Zurück-Weg.
//
// Es wird hier nichts berechnet und nichts vorgetäuscht: jede Aktion ist eine
// Nachricht an den Server, jede Anzeige stammt aus einer Serverantwort.
// ============================================================================
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UI;
using TMPro;

namespace Eternia.Dungeons.UI
{
    public class DungeonPanel : MonoBehaviour
    {
        public static DungeonPanel Instance { get; private set; }

        [Header("Panel")]
        public GameObject root;
        public Button closeButton;
        public TMP_Text titleLabel;
        public Button tabBrowseButton;
        public Button tabGroupButton;
        public Button tabQueueButton;
        public GameObject pageBrowse;
        public GameObject pageGroup;
        public GameObject pageQueue;

        [Header("Dungeon-Liste")]
        public Transform dungeonListRoot;
        public DungeonRowView dungeonRowPrefab;
        public ScrollRect dungeonScroll;

        [Header("Details des gewählten Dungeons")]
        public GameObject detailRoot;
        public TMP_Text detailName;
        public TMP_Text detailAtmosphere;
        public TMP_Text detailMeta;         // Stufe, Räume, Gegner, Gruppengrößen
        public TMP_Text detailBoss;
        public TMP_Text detailMechanics;
        public TMP_Text detailLoot;
        public TMP_Text detailProgress;     // Abschlüsse + Bestzeit
        public TMP_Text detailWarning;

        [Header("Schwierigkeit")]
        public Transform difficultyRowRoot;
        public DifficultyButtonView difficultyButtonPrefab;

        [Header("Eintritt")]
        public Button enterButton;
        public TMP_Text enterLabel;
        public Button queueButton;
        public Button automatchButton;

        [Header("Gruppe")]
        public Transform memberListRoot;
        public DungeonMemberRowView memberRowPrefab;
        public TMP_Text groupHeader;
        public Button readyButton;
        public TMP_Text readyLabel;
        public Button startButton;
        public Button leaveButton;
        public Button abandonButton;

        [Header("Warteschlange")]
        public Transform queueListRoot;
        public LfgRowView queueRowPrefab;
        public TMP_Text queueEmptyLabel;
        public Button queueRefreshButton;
        public Button queueLeaveButton;

        [Header("Rückmeldung")]
        public TMP_Text statusLabel;

        readonly List<GameObject> dungeonRows = new List<GameObject>();
        readonly List<GameObject> difficultyButtons = new List<GameObject>();
        readonly List<GameObject> memberRows = new List<GameObject>();
        readonly List<GameObject> queueRows = new List<GameObject>();

        DungeonClient client;
        bool isReady;
        bool subscribed;

        void Awake()
        {
            Instance = this;
            if (root != null) root.SetActive(false);
            Wire();
        }

        System.Collections.IEnumerator Start()
        {
            while (DungeonClient.Instance == null) yield return null;
            client = DungeonClient.Instance;
            client.OnList += OnList;
            client.OnInstanceUpdated += _ => { RefreshGroup(); RefreshBrowse(); };
            client.OnCreated += m => { ShowPage(1); Status(m.matched ? "Gruppe automatisch gefunden" : "Instanz erstellt — bereit melden"); };
            client.OnRoom += m => Status("Raum " + (m.roomIndex + 1) + ": " + (m.name ?? ""));
            client.OnWipe += m => Status($"Gruppe ausgelöscht — Boss-Reset in {m.resetIn} s");
            client.OnCleared += m => { Status("Abgeschlossen!"); Close(); };
            client.OnLfg += OnLfg;
            client.OnLeft += m => { Status("Instanz verlassen"); ShowPage(0); };
            subscribed = true;
        }

        void OnDestroy()
        {
            if (client != null && subscribed) client.OnList -= OnList;
            if (Instance == this) Instance = null;
        }

        void Wire()
        {
            if (closeButton) closeButton.onClick.AddListener(Close);
            if (tabBrowseButton) tabBrowseButton.onClick.AddListener(() => ShowPage(0));
            if (tabGroupButton) tabGroupButton.onClick.AddListener(() => ShowPage(1));
            if (tabQueueButton) tabQueueButton.onClick.AddListener(() => { ShowPage(2); client?.RequestLfg(); });
            if (enterButton) enterButton.onClick.AddListener(AskEnter);
            if (queueButton) queueButton.onClick.AddListener(AskQueue);
            if (automatchButton) automatchButton.onClick.AddListener(AskAutomatch);
            if (readyButton) readyButton.onClick.AddListener(ToggleReady);
            if (startButton) startButton.onClick.AddListener(() => client?.StartDungeon());
            if (leaveButton) leaveButton.onClick.AddListener(AskLeave);
            if (abandonButton) abandonButton.onClick.AddListener(AskAbandon);
            if (queueRefreshButton) queueRefreshButton.onClick.AddListener(() => client?.RequestLfg());
            if (queueLeaveButton) queueLeaveButton.onClick.AddListener(() => client?.LeaveQueue());
        }

        /* ================= Öffnen / Schließen ================= */

        public void Toggle()
        {
            if (root != null && root.activeSelf) Close(); else Open();
        }

        public void Open()
        {
            if (root != null) root.SetActive(true);
            ShowPage(client?.Current != null ? 1 : 0);
            client?.RequestList();
            RefreshAll();
        }

        public void Close()
        {
            if (root != null) root.SetActive(false);
        }

        void ShowPage(int index)
        {
            if (pageBrowse) pageBrowse.SetActive(index == 0);
            if (pageGroup) pageGroup.SetActive(index == 1);
            if (pageQueue) pageQueue.SetActive(index == 2);
        }

        /* ================= Daten ================= */

        void OnList(DungeonListMessage m)
        {
            if (root == null || !root.activeSelf) return;
            RebuildDungeonRows();
            RebuildDifficultyButtons();
            RefreshBrowse();
        }

        void OnLfg(InLfgUpdate m)
        {
            if (queueListRoot == null) return;
            foreach (var r in queueRows) if (r != null) Destroy(r);
            queueRows.Clear();

            var buckets = m.lobbies ?? new LfgBucket[0];
            int total = 0;
            foreach (var b in buckets)
            {
                if (b.entries == null) continue;
                foreach (var e in b.entries)
                {
                    total++;
                    if (queueRowPrefab == null) continue;
                    var row = Instantiate(queueRowPrefab, queueListRoot);
                    row.Bind(b, e);
                    queueRows.Add(row.gameObject);
                }
            }
            if (queueEmptyLabel)
            {
                queueEmptyLabel.gameObject.SetActive(total == 0);
                queueEmptyLabel.text = "Niemand wartet gerade. Starte eine Suche oder tritt automatisch bei.";
            }
        }

        void RefreshAll()
        {
            RebuildDungeonRows();
            RebuildDifficultyButtons();
            RefreshBrowse();
            RefreshGroup();
        }

        public void RebuildDungeonRows()
        {
            if (dungeonListRoot == null) return;
            foreach (var r in dungeonRows) if (r != null) Destroy(r);
            dungeonRows.Clear();
            if (client?.Dungeons == null) return;

            foreach (var d in client.Dungeons)
            {
                if (dungeonRowPrefab == null) break;
                var row = Instantiate(dungeonRowPrefab, dungeonListRoot);
                bool locked = client.PlayerLevel < d.minLevel;
                row.Bind(d, locked, client.SelectedDungeonId == d.id, () =>
                {
                    client.SelectedDungeonId = d.id;
                    RefreshBrowse();
                    RebuildDungeonRows();
                });
                dungeonRows.Add(row.gameObject);
            }
        }

        void RebuildDifficultyButtons()
        {
            if (difficultyRowRoot == null) return;
            foreach (var b in difficultyButtons) if (b != null) Destroy(b);
            difficultyButtons.Clear();
            if (client?.Difficulties == null) return;

            foreach (var diff in client.Difficulties)
            {
                if (difficultyButtonPrefab == null) break;
                var btn = Instantiate(difficultyButtonPrefab, difficultyRowRoot);
                bool selected = client.SelectedDifficulty == diff.id;
                bool locked = client.PlayerLevel < diff.minLevel;
                btn.Bind(diff, selected, locked, () =>
                {
                    client.SelectedDifficulty = diff.id;
                    RebuildDifficultyButtons();
                    RefreshBrowse();
                });
                difficultyButtons.Add(btn.gameObject);
            }
        }

        void RefreshBrowse()
        {
            var d = client?.SelectedDungeon;
            if (detailRoot) detailRoot.SetActive(d != null);
            if (d == null) return;

            var diff = client.SelectedDifficultyEntry;
            if (detailName) detailName.text = d.name;
            if (detailAtmosphere) detailAtmosphere.text = d.atmosphere;
            if (detailMeta)
                detailMeta.text = $"Stufe {d.minLevel}+ · {d.rooms} Räume · {d.totalMobs} Gegner · Gruppe {d.GroupSizeLabel}";
            if (detailBoss && d.boss != null)
                detailBoss.text = $"{d.boss.name}\n{d.boss.title}";
            if (detailMechanics && d.boss?.mechanics != null)
                detailMechanics.text = "• " + string.Join("\n• ", d.boss.mechanics);
            if (detailLoot && d.bossLoot != null)
            {
                var lines = new List<string>();
                foreach (var l in d.bossLoot)
                    lines.Add($"<color=#{ColorForRarity(l.rarity)}>{l.name}</color>");
                detailLoot.text = string.Join("\n", lines);
            }
            if (detailProgress)
            {
                int clears = client.ClearsFor(d.id, client.SelectedDifficulty);
                string best = client.BestTimeFor(d.id, client.SelectedDifficulty);
                detailProgress.text = $"Abschlüsse: {clears}   Bestzeit: {best}";
            }

            bool ok = client.CanEnter(d, diff, out string reason);
            if (detailWarning)
            {
                detailWarning.gameObject.SetActive(!ok);
                if (!ok) detailWarning.text = reason;
            }
            if (enterLabel) enterLabel.text = ok ? "Betreten" : (reason ?? "Gesperrt");
            if (enterButton) enterButton.interactable = ok && client.Current == null;

            if (queueButton) queueButton.interactable = ok;
            if (automatchButton) automatchButton.interactable = ok;
        }

        void RefreshGroup()
        {
            var inst = client?.Current;
            if (groupHeader)
            {
                groupHeader.text = inst == null
                    ? "Keine Gruppe in einer Instanz"
                    : $"{inst.dungeonName} · {inst.difficultyName} · {inst.room?.Label}";
            }

            if (memberListRoot != null)
            {
                foreach (var r in memberRows) if (r != null) Destroy(r);
                memberRows.Clear();
                if (inst?.members != null && memberRowPrefab != null)
                {
                    foreach (var m in inst.members)
                    {
                        var row = Instantiate(memberRowPrefab, memberListRoot);
                        row.Bind(m, m.charId == inst.leader);
                        memberRows.Add(row.gameObject);
                    }
                }
            }

            bool waiting = inst != null && inst.IsWaiting;
            if (readyButton) readyButton.gameObject.SetActive(waiting);
            if (startButton)
            {
                startButton.gameObject.SetActive(waiting);
                startButton.interactable = waiting && inst.AllReady;
            }
            if (leaveButton) leaveButton.gameObject.SetActive(inst != null);
            if (abandonButton)
            {
                bool leader = inst != null && inst.leader == client?.Current?.leader;
                abandonButton.gameObject.SetActive(inst != null && inst.IsActive);
                abandonButton.interactable = leader;
            }
            if (readyLabel)
                readyLabel.text = isReady ? "Bereit ✓" : "Bereit melden";
        }

        static string ColorForRarity(string rarity) => rarity switch
        {
            "mythic" => "ff6b35",
            "legendary" => "fbbf24",
            "epic" => "c084fc",
            "rare" => "60a5fa",
            "uncommon" => "4ade80",
            _ => "b9bec9"
        };

        /* ================= Aktionen ================= */

        void AskEnter()
        {
            var d = client?.SelectedDungeon;
            var diff = client?.SelectedDifficultyEntry;
            if (!client.CanEnter(d, diff, out string reason)) { Status(reason); return; }
            Eternia.UI.ConfirmDialog.Instance?.Show(
                "Instanz betreten",
                $"{d.name} auf {diff?.name ?? client.SelectedDifficulty}?\n" +
                $"Empfohlen: Stufe {d.recommendedLevel}. Fortschritt bleibt bei Verbindungsabbruch erhalten.",
                "Betreten", false, () => client.CreateSelected());
        }

        void AskQueue()
        {
            var d = client?.SelectedDungeon;
            if (d == null) return;
            client.QueueForGroup(d.id, client.SelectedDifficulty);
            ShowPage(2);
            Status("In der Warteschlange — passende Gruppen werden automatisch gebildet.");
        }

        void AskAutomatch()
        {
            var d = client?.SelectedDungeon;
            if (d == null) return;
            client.AutoMatch(d.id, client.SelectedDifficulty);
            Status("Suche Mitspieler …");
        }

        void ToggleReady()
        {
            isReady = !isReady;
            client.SetReady(isReady);
            if (readyLabel) readyLabel.text = isReady ? "Bereit ✓" : "Bereit melden";
        }

        void AskLeave()
        {
            Eternia.UI.ConfirmDialog.Instance?.Show(
                "Instanz verlassen", "Instanz verlassen? Der Fortschritt der Gruppe bleibt erhalten.",
                "Verlassen", true, () => { isReady = false; client.Leave(); });
        }

        void AskAbandon()
        {
            Eternia.UI.ConfirmDialog.Instance?.Show(
                "Instanz abbrechen",
                "Instanz für ALLE abbrechen? Das kann nicht rückgängig gemacht werden.",
                "Abbrechen der Instanz", true, () => client.Abandon());
        }

        void Status(string text)
        {
            if (statusLabel) statusLabel.text = text;
            if (Eternia.UI.HudController.Instance != null) Eternia.UI.HudController.Instance.Toast(text);
        }
    }
}
