// ============================================================================
// ETERNIA · DungeonClient.cs
// Netzwerk-Anbindung des Dungeon-Systems.
//
// Einzige Aufgabe: Nachrichten senden und Server-Ereignisse in C#-Events
// umsetzen. Es gibt KEINE lokale Spiellogik — Schaden, Loot, Phasen und
// Belohnungen entscheidet ausschließlich der Server.
//
// Wird vom HudController automatisch erzeugt, wenn kein Objekt in der Szene liegt.
// ============================================================================
using System;
using System.Collections.Generic;
using UnityEngine;
using Eternia.Net;

namespace Eternia.Dungeons
{
    public static class DungeonMsg
    {
        public const string List = "dungeon_list";
        public const string Create = "dungeon_create";
        public const string Info = "dungeon_info";
        public const string Ready = "dungeon_ready";
        public const string Start = "dungeon_start";
        public const string Leave = "dungeon_leave";
        public const string Abandon = "dungeon_abandon";
        public const string Progress = "dungeon_progress";
        public const string Lfg = "dungeon_lfg";
        public const string LfgLeave = "dungeon_lfg_leave";
        public const string LfgList = "dungeon_lfg_list";
        public const string AutoMatch = "dungeon_automatch";
        public const string Raids = "dungeon_raids";
        public const string RaidMatch = "dungeon_automatch";   // Raid nutzt denselben Endpunkt
    }

    [Serializable] public class OutDungeonRequest { public string t; public string dungeon; public string difficulty; }
    [Serializable] public class OutDungeonInstance { public string t; public string instanceId; }
    [Serializable] public class OutDungeonReady { public string t = DungeonMsg.Ready; public bool ready; }
    [Serializable] public class OutDungeonEmpty { public string t; }

    public class DungeonClient : MonoBehaviour
    {
        public static DungeonClient Instance { get; private set; }

        /* ---------- Zustand (nur Serverdaten) ---------- */
        public DungeonEntry[] Dungeons { get; private set; }
        public DungeonEntry[] Raids { get; private set; }
        public OpenRaidEntry[] OpenRaids { get; private set; }
        public DifficultyEntry[] Difficulties { get; private set; }
        public DungeonProgressEntry[] Progress { get; private set; }
        public DungeonInstanceView Current { get; private set; }
        public LfgBucket[] Lobbies { get; private set; }
        public int PlayerLevel { get; private set; } = 1;

        /* ---------- Auswahl (Client-seitige UI-Auswahl, keine Spiellogik) ---------- */
        public string SelectedDungeonId { get; set; }
        public string SelectedDifficulty { get; set; } = "normal";

        /* ---------- Ereignisse ---------- */
        public event Action<DungeonListMessage> OnList;
        public event Action<DungeonInstanceView> OnInstanceUpdated;
        public event Action<InDungeonCreated> OnCreated;
        public event Action<InDungeonRoom> OnRoom;
        public event Action<InDungeonKill> OnKill;
        public event Action<InDungeonCleared> OnCleared;
        public event Action<InDungeonWipe> OnWipe;
        public event Action<BossSpawnMessage> OnBossSpawn;
        public event Action<InBossPhase> OnBossPhase;
        public event Action<InBossTelegraph> OnBossTelegraph;
        public event Action<InBossCastDone> OnBossCastDone;
        public event Action<InBossEnrage> OnBossEnrage;
        public event Action<InDungeonTrap> OnTrap;
        public event Action<InLfgUpdate> OnLfg;
        public event Action<InDungeonLeft> OnLeft;
        public event Action<string> OnError;

        // Feinere Ereignisse für Darstellung/Ton (optional, ohne Pflicht)
        public event Action<RaidListMessage> OnRaidList;
        public event Action<InDungeonBossDown> OnBossDown;
        public event Action<InDungeonCollect> OnCollect;
        public event Action<string> OnBossReset;
        public event Action<InGroundTrigger> OnGroundTrigger;
        public event Action<string, string> OnMobAction;      // Typ + JSON
        public event Action<InBossAttack> OnBossAttack;
        public event Action<InBossDash> OnBossDash;
        public event Action<InBossGround> OnBossGround;

        NetClient net;

        void Awake()
        {
            if (Instance != null && Instance != this) { Destroy(this); return; }
            Instance = this;
        }

        System.Collections.IEnumerator Start()
        {
            while (NetClient.Instance == null) yield return null;
            net = NetClient.Instance;
            net.OnRawDungeonMessage += OnRaw;
            net.OnSelf += s => { if (s != null) PlayerLevel = s.level; };
            RequestList();
        }

        void OnDestroy()
        {
            if (net != null) net.OnRawDungeonMessage -= OnRaw;
            if (Instance == this) Instance = null;
        }

        /// <summary>
        /// Der NetClient reicht Dungeon-Nachrichten roh weiter (siehe NetClient.cs).
        /// Hier werden sie typisiert — fehlerhafte Nachrichten werden geloggt, nicht
        /// stillschweigend verschluckt.
        /// </summary>
        void OnRaw(string type, string json)
        {
            try
            {
                switch (type)
                {
                    case "dungeon_list":
                    {
                        var m = JsonUtility.FromJson<DungeonListMessage>(json);
                        Dungeons = m.dungeons;
                        Raids = m.RaidsOrEmpty;
                        Difficulties = m.difficulties;
                        Progress = m.progress;
                        PlayerLevel = m.yourLevel;
                        if (string.IsNullOrEmpty(SelectedDungeonId) && Dungeons != null && Dungeons.Length > 0)
                            SelectedDungeonId = Dungeons[0].id;
                        OnList?.Invoke(m);
                        break;
                    }
                    case "dungeon_created":
                    {
                        var m = JsonUtility.FromJson<InDungeonCreated>(json);
                        Current = m.instance;
                        if (m.collecting && m.instance != null)
                        {
                            // Raid-Sammelphase: kein Fehler, die Gruppe füllt sich noch.
                            var collect = new InDungeonCollect
                            {
                                t = "dungeon_collect",
                                instanceId = m.instance.id,
                                members = m.instance.members != null ? m.instance.members.Length : 0,
                                required = m.required,
                                complete = false
                            };
                            OnCollect?.Invoke(collect);
                        }
                        OnCreated?.Invoke(m);
                        OnInstanceUpdated?.Invoke(Current);
                        break;
                    }
                    case "dungeon_info":
                    {
                        var m = JsonUtility.FromJson<InDungeonInfo>(json);
                        Current = m.instance;
                        OnInstanceUpdated?.Invoke(Current);
                        break;
                    }
                    case "dungeon_members":
                    {
                        var m = JsonUtility.FromJson<InDungeonMembers>(json);
                        if (Current != null) Current.members = m.members;
                        OnInstanceUpdated?.Invoke(Current);
                        break;
                    }
                    case "dungeon_room": OnRoom?.Invoke(JsonUtility.FromJson<InDungeonRoom>(json)); break;
                    case "dungeon_started":
                    case "dungeon_boss_spawn":
                    {
                        var m = JsonUtility.FromJson<BossSpawnMessage>(json);
                        if (Current != null && m.boss != null) Current.boss = m.boss;
                        OnBossSpawn?.Invoke(m);
                        OnInstanceUpdated?.Invoke(Current);
                        break;
                    }
                    case "dungeon_kill":
                    {
                        var m = JsonUtility.FromJson<InDungeonKill>(json);
                        if (Current != null && m.room != null) Current.room = m.room;
                        if (Current != null && m.boss) Current.boss = null;
                        if (Current != null && m.boss && m.bossCount > 0)
                        {
                            // Raid: der nächste Boss der Kette folgt, sobald er erscheint.
                            Current.bossCount = m.bossCount;
                        }
                        OnKill?.Invoke(m);
                        OnInstanceUpdated?.Invoke(Current);
                        break;
                    }
                    case "dungeon_cleared":
                    {
                        var m = JsonUtility.FromJson<InDungeonCleared>(json);
                        if (Current != null) Current.status = "cleared";
                        OnCleared?.Invoke(m);
                        OnInstanceUpdated?.Invoke(Current);
                        break;
                    }
                    case "dungeon_wipe": OnWipe?.Invoke(JsonUtility.FromJson<InDungeonWipe>(json)); break;
                    case "boss_phase": OnBossPhase?.Invoke(JsonUtility.FromJson<InBossPhase>(json)); break;
                    case "boss_telegraph": OnBossTelegraph?.Invoke(JsonUtility.FromJson<InBossTelegraph>(json)); break;
                    case "boss_cast_done": OnBossCastDone?.Invoke(JsonUtility.FromJson<InBossCastDone>(json)); break;
                    case "boss_enrage": OnBossEnrage?.Invoke(JsonUtility.FromJson<InBossEnrage>(json)); break;
                    case "boss_summon":
                    {
                        var m = JsonUtility.FromJson<BossSummonMessage>(json);
                        OnBossCastDone?.Invoke(new InBossCastDone { pattern = "summonAdds", name = "Beschwörung", result = (m.spawns?.Length ?? 0) + " Diener" });
                        break;
                    }
                    case "dungeon_trap": OnTrap?.Invoke(JsonUtility.FromJson<InDungeonTrap>(json)); break;
                    case "dungeon_boss_reset":
                        OnBossReset?.Invoke(json);
                        break;
                    case "dungeon_ground_trigger":
                        OnGroundTrigger?.Invoke(JsonUtility.FromJson<InGroundTrigger>(json));
                        break;
                    case "dungeon_mob_attack":
                    case "dungeon_mob_cast":
                    case "dungeon_mob_heal":
                        OnMobAction?.Invoke(type, json);
                        break;
                    case "boss_attack":
                        OnBossAttack?.Invoke(JsonUtility.FromJson<InBossAttack>(json));
                        break;
                    case "boss_dash":
                        OnBossDash?.Invoke(JsonUtility.FromJson<InBossDash>(json));
                        break;
                    case "boss_ground":
                        OnBossGround?.Invoke(JsonUtility.FromJson<InBossGround>(json));
                        break;
                    case "boss_error":
                        Debug.LogError("[Dungeon] Server meldet Boss-Fehler: " + json);
                        OnError?.Invoke("Boss-Fehler auf dem Server");
                        break;
                    case "dungeon_raids":
                    {
                        var m = JsonUtility.FromJson<RaidListMessage>(json);
                        Raids = m.raids;
                        OpenRaids = m.open;
                        OnRaidList?.Invoke(m);
                        break;
                    }
                    case "dungeon_boss_down":
                    {
                        var m = JsonUtility.FromJson<InDungeonBossDown>(json);
                        if (Current != null)
                        {
                            Current.bossIndex = m.bossIndex;
                            Current.bossCount = m.bossCount;
                            Current.defeatedBosses = m.defeated;
                            if (m.nextBoss) Current.boss = null;
                        }
                        OnBossDown?.Invoke(m);
                        OnInstanceUpdated?.Invoke(Current);
                        break;
                    }
                    case "dungeon_collect":
                    {
                        var m = JsonUtility.FromJson<InDungeonCollect>(json);
                        if (Current != null && m.members > 0)
                            Current.maxGroupSize = Current.maxGroupSize;   // Sicht bleibt Server-Wahrheit
                        OnCollect?.Invoke(m);
                        OnInstanceUpdated?.Invoke(Current);
                        break;
                    }
                    case "dungeon_lfg_update": OnLfg?.Invoke(JsonUtility.FromJson<InLfgUpdate>(json)); break;
                    case "dungeon_left":
                    {
                        var m = JsonUtility.FromJson<InDungeonLeft>(json);
                        Current = null;
                        OnLeft?.Invoke(m);
                        OnInstanceUpdated?.Invoke(null);
                        break;
                    }
                    case "dungeon_progress":
                        Progress = JsonUtility.FromJson<InDungeonProgress>(json).progress;
                        OnInstanceUpdated?.Invoke(Current);
                        break;
                    case "dungeon_abandoned":
                        Current = null;
                        OnInstanceUpdated?.Invoke(null);
                        break;
                }
            }
            catch (Exception e)
            {
                Debug.LogError($"[Dungeon] Nachricht {type} konnte nicht gelesen werden: {e.Message}");
            }
        }

        /* ---------- Anfragen an den Server ---------- */

        public void RequestList() => net?.SendJson(new OutDungeonEmpty { t = DungeonMsg.List });
        public void RequestProgress() => net?.SendJson(new OutDungeonEmpty { t = DungeonMsg.Progress });
        public void RequestRaids() => net?.SendJson(new OutDungeonEmpty { t = DungeonMsg.Raids });
        public void RequestRaidMatch(string dungeonId, string difficulty) =>
            net?.SendJson(new OutDungeonRequest { t = DungeonMsg.RaidMatch, dungeon = dungeonId, difficulty = difficulty });
        public void RequestInfo() => net?.SendJson(new OutDungeonInstance { t = DungeonMsg.Info, instanceId = Current?.id });

        public void CreateDungeon(string dungeonId, string difficulty)
        {
            SelectedDungeonId = dungeonId;
            SelectedDifficulty = difficulty;
            net?.SendJson(new OutDungeonRequest { t = DungeonMsg.Create, dungeon = dungeonId, difficulty = difficulty });
        }

        public void CreateSelected() => CreateDungeon(SelectedDungeonId, SelectedDifficulty);

        public void SetReady(bool ready) => net?.SendJson(new OutDungeonReady { ready = ready });
        public void StartDungeon() => net?.SendJson(new OutDungeonInstance { t = DungeonMsg.Start, instanceId = Current?.id });
        public void Leave() => net?.SendJson(new OutDungeonEmpty { t = DungeonMsg.Leave });
        public void Abandon() => net?.SendJson(new OutDungeonEmpty { t = DungeonMsg.Abandon });

        public void QueueForGroup(string dungeonId, string difficulty) =>
            net?.SendJson(new OutDungeonRequest { t = DungeonMsg.Lfg, dungeon = dungeonId, difficulty = difficulty });

        public void LeaveQueue() => net?.SendJson(new OutDungeonEmpty { t = DungeonMsg.LfgLeave });
        public void RequestLfg() => net?.SendJson(new OutDungeonEmpty { t = DungeonMsg.LfgList });

        public void AutoMatch(string dungeonId, string difficulty) =>
            net?.SendJson(new OutDungeonRequest { t = DungeonMsg.AutoMatch, dungeon = dungeonId, difficulty = difficulty });

        /* ---------- Hilfen für die UI ---------- */

        public DungeonEntry SelectedDungeon
        {
            get
            {
                if (Dungeons == null || string.IsNullOrEmpty(SelectedDungeonId)) return null;
                foreach (var d in Dungeons) if (d.id == SelectedDungeonId) return d;
                return null;
            }
        }

        public DifficultyEntry SelectedDifficultyEntry
        {
            get
            {
                if (Difficulties == null) return null;
                foreach (var d in Difficulties) if (d.id == SelectedDifficulty) return d;
                return null;
            }
        }

        /// <summary>Kann der Spieler mit seinem Level hier hinein?</summary>
        public bool CanEnter(DungeonEntry dungeon, DifficultyEntry difficulty, out string reason)
        {
            reason = null;
            if (dungeon == null) { reason = "Kein Dungeon gewählt"; return false; }
            if (PlayerLevel < dungeon.minLevel) { reason = $"Benötigt Stufe {dungeon.minLevel}"; return false; }
            if (difficulty != null && PlayerLevel < difficulty.minLevel)
            {
                reason = $"{difficulty.name} benötigt Stufe {difficulty.minLevel}";
                return false;
            }
            return true;
        }

        public int ClearsFor(string dungeonId, string difficulty)
        {
            if (Progress == null) return 0;
            foreach (var p in Progress)
                if (p.dungeonId == dungeonId && p.difficulty == difficulty) return p.clears;
            return 0;
        }

        public string BestTimeFor(string dungeonId, string difficulty)
        {
            if (Progress == null) return "—";
            foreach (var p in Progress)
                if (p.dungeonId == dungeonId && p.difficulty == difficulty) return p.BestTimeLabel;
            return "—";
        }
    }
}
