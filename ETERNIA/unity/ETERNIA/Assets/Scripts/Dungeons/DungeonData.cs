// ============================================================================
// ETERNIA · DungeonData.cs
// Datenmodelle des Dungeon-Systems — exakt die Felder, die der Server sendet
// (server/src/dungeons/definitions.js + instances.js + bosses.js).
// JsonUtility braucht flache, [Serializable]-Typen; Dictionaries sind verboten.
// Der Client erzeugt hier NICHTS selbst: alles kommt aus Server-Nachrichten.
// ============================================================================
using System;
using UnityEngine;

namespace Eternia.Dungeons
{
    [Serializable] public class BossLootEntry { public string slot; public string rarity; public string name; }

    [Serializable] public class BossInfo
    {
        public string name;
        public string title;
        public int patterns;
        public string[] mechanics;
    }

    [Serializable] public class DungeonRewardInfo { public int xp; public int gold; }

    /// <summary>Ein Boss innerhalb einer Raid-Kette (Reihenfolge = Server-Reihenfolge).</summary>
    [Serializable] public class RaidBossInfo { public string name; public string title; public int patterns; }

    /// <summary>Ein Eintrag der Dungeon-Auswahl (Nachricht "dungeon_list").</summary>
    [Serializable]
    public class DungeonEntry
    {
        public string id;
        public string name;
        public string shortName;
        public int minLevel;
        public int recommendedLevel;
        public int[] groupSizes;
        public string atmosphere;
        public int rooms;
        public int totalMobs;
        public BossInfo boss;
        public DungeonRewardInfo rewards;
        public BossLootEntry[] bossLoot;

        // Raid-Erweiterung (Server liefert diese Felder für Dungeons mit kind="dungeon")
        public string kind;              // "dungeon" | "raid"
        public int bossCount;            // 1 bei Dungeons, 2–5 bei Raids
        public RaidBossInfo[] bosses;    // komplette Boss-Kette in Server-Reihenfolge

        public bool IsRaid => kind == "raid";
        public bool IsDungeon => kind != "raid";

        public string GroupSizeLabel => groupSizes == null ? "?" : string.Join("/", Array.ConvertAll(groupSizes, s => s.ToString()));
        public bool AllowsSolo => groupSizes != null && Array.IndexOf(groupSizes, 1) >= 0;
    }

    [Serializable]
    public class DifficultyEntry
    {
        public string id;
        public string name;
        public int minLevel;
        public string description;
        public string color;
        public float lootMult;
    }

    [Serializable]
    public class DungeonProgressEntry
    {
        public string dungeonId;
        public string difficulty;
        public int clears;
        public int bestTimeSeconds;
        public long lastClear;

        public string BestTimeLabel => bestTimeSeconds <= 0 ? "—" :
            $"{bestTimeSeconds / 60:0}:{bestTimeSeconds % 60:00}";
    }

    [Serializable]
    public class DungeonListMessage
    {
        public string t;
        public DungeonEntry[] dungeons;   // nur 5er-Dungeons
        public DungeonEntry[] raids;      // nur Raids (kann null sein, wenn der Server keine kennt)
        public DifficultyEntry[] difficulties;
        public DungeonProgressEntry[] progress;
        public int yourLevel;

        public DungeonEntry[] RaidsOrEmpty => raids ?? new DungeonEntry[0];
        public bool HasRaids => raids != null && raids.Length > 0;
    }

    /// <summary>Antwort auf "dungeon_raids": Raid-Liste + offene Sammelphasen.</summary>
    [Serializable]
    public class RaidListMessage
    {
        public string t;
        public DungeonEntry[] raids;
        public OpenRaidEntry[] open;
    }

    [Serializable]
    public class OpenRaidEntry
    {
        public string instanceId;
        public string dungeon;
        public string difficulty;
        public int members;
        public int[] required;
        public bool collecting;

        public string ProgressLabel => required != null && required.Length > 0
            ? $"{members}/{Mathf.Max(required)}"
            : members.ToString();
    }

    /* ---------- Instanz-Zustand ---------- */

    [Serializable]
    public class DungeonMember
    {
        public string charId;
        public string name;
        public string cls;
        public int level;
        public string role;      // tank | dps | healer
        public bool ready;
        public bool online;

        public string RoleLabel => role switch
        {
            "tank" => "Tank",
            "healer" => "Heiler",
            _ => "DPS"
        };
    }

    [Serializable]
    public class RoomView
    {
        public int index;
        public int total;
        public string name;
        public int cleared;
        public int enemiesAlive;

        public string Label => index < 0
            ? "Vorbereitung"
            : $"Raum {index + 1}/{total}" + (string.IsNullOrEmpty(name) ? "" : " · " + name);
    }

    [Serializable]
    public class BossView
    {
        public string id;
        public string name;
        public string title;
        public int hp;
        public int maxHp;
        public int phase;
        public bool enraged;
        public float enrageAt;
        public BossCast casting;
        public string[] patterns;

        public float HealthFraction => maxHp > 0 ? (float)hp / maxHp : 0f;
        public int PhasePercent => (int)(HealthFraction * 100f);
    }

    [Serializable]
    public class BossCast
    {
        public string pattern;
        public string name;
        public float seconds;
    }

    [Serializable]
    public class GroundEffectView
    {
        public string kind;
        public float x;
        public float z;
        public float radius;
        public float telegraph;
        public float duration;
        public bool silence;
    }

    [Serializable]
    public class DungeonInstanceView
    {
        public string id;
        public string dungeon;
        public string dungeonName;
        public string difficulty;
        public string difficultyName;
        public string status;          // waiting | active | cleared | failed
        public string kind;            // "dungeon" | "raid"
        public string leader;
        public int maxGroupSize;
        public int minGroupSize;
        public int bossIndex;          // aktiver Boss der Kette (0-basiert)
        public int bossCount;          // Anzahl Bosse im Inhalt
        public string[] defeatedBosses;
        public DungeonMember[] members;
        public RoomView room;
        public BossView boss;
        public GroundEffectView[] groundEffects;
        public int wipeCount;
        public string[] rewardsGranted;
        public int elapsedSeconds;

        public bool IsRaid => kind == "raid";
        public bool IsActive => status == "active";

        /// <summary>true, solange ein Raid noch nicht die volle Spielerzahl hat.</summary>
        public bool IsCollecting => IsRaid && IsWaiting &&
            (members == null || minGroupSize <= 0 || members.Length < minGroupSize);

        /// <summary>"Boss 2/2" — Fortschritt innerhalb der Raid-Kette.</summary>
        public string BossProgressLabel => bossCount <= 1
            ? ""
            : $"Boss {Mathf.Clamp(bossIndex + 1, 1, bossCount)}/{bossCount}";
        public bool IsCleared => status == "cleared";
        public bool IsWaiting => status == "waiting";

        public int ReadyCount
        {
            get
            {
                if (members == null) return 0;
                int n = 0;
                foreach (var m in members) if (m != null && m.ready) n++;
                return n;
            }
        }

        public bool AllReady => members != null && members.Length > 0 && ReadyCount == members.Length;
    }

    /* ---------- Loot / Ereignisse ---------- */

    [Serializable]
    public class DungeonDrop
    {
        public string player;
        public string name;
        public string rarity;
        public bool equipped;
        public bool mailbox;
    }

    [Serializable]
    public class InDungeonKill
    {
        public string t;
        public string instanceId;
        public string enemyId;
        public string name;
        public bool boss;
        public int xp;
        public int gold;
        public DungeonDrop[] drops;
        public RoomView room;
        public int bossIndex;    // Raid: welcher Boss der Kette (0-basiert)
        public int bossCount;    // Raid: Anzahl Bosse insgesamt
    }

    [Serializable]
    public class DungeonRewardLine
    {
        public string charId;
        public int xp;
        public int gold;
        public int items;
        public bool offline;
        public bool alreadyGranted;
    }

    [Serializable]
    public class InDungeonCleared
    {
        public string t;
        public string instanceId;
        public string dungeon;
        public string difficulty;
        public int xp;
        public int gold;
        public int items;
        public DungeonRewardLine[] rewards;
        public int durationSeconds;

        public string DurationLabel => $"{durationSeconds / 60:0}:{durationSeconds % 60:00}";
    }

    [Serializable]
    public class InDungeonWipe
    {
        public string t;
        public string instanceId;
        public int wipeCount;
        public int resetIn;
    }

    [Serializable]
    public class InBossPhase
    {
        public string t;
        public string id;
        public int phase;
        public int hp;
        public int maxHp;
    }

    [Serializable]
    public class InBossTelegraph
    {
        public string t;
        public string id;
        public string pattern;
        public string name;
        public float seconds;
        public int phase;
    }

    [Serializable]
    public class InBossCastDone
    {
        public string t;
        public string id;
        public string pattern;
        public string name;
        public string result;
        public int hp;
        public int phase;
    }

    [Serializable]
    public class InBossEnrage { public string t; public string id; public int hp; public int dmg; }

    [Serializable] public class BossSpawnMessage { public string t; public string instanceId; public BossView boss; }
    [Serializable] public class BossSummonMessage { public string t; public string pattern; public string[] spawns; }

    [Serializable]
    public class InDungeonTrap
    {
        public string t;
        public string instanceId;
        public string trap;
        public string name;
        public float x;
        public float z;
    }

    [Serializable]
    public class InBossAttack
    {
        public string t;
        public string pattern;
        public int hits;
        public int stunned;
        public string target;
        public float x;
        public float z;
        public float facing;
    }

    [Serializable]
    public class InBossDash
    {
        public string t;
        public string pattern;
        public float x;
        public float z;
        public float toX;
        public float toZ;
        public int hits;
    }

    [Serializable]
    public class GroundMark { public float x; public float z; }

    [Serializable]
    public class InBossGround
    {
        public string t;
        public string pattern;
        public GroundMark[] pools;
        public GroundMark[] marks;
        public float x;
        public float z;
        public float radius;
    }

    [Serializable]
    public class InGroundTrigger
    {
        public string t;
        public string kind;
        public float x;
        public float z;
        public float radius;
    }

    /* ---------- Matchmaking ---------- */

    [Serializable]
    public class LfgEntry
    {
        public string id;
        public string charId;
        public string name;
        public string cls;
        public int level;
        public string role;
        public int groupSize;
        public int wanted;
        public long at;
    }

    [Serializable]
    public class LfgBucket
    {
        public string key;
        public string dungeonId;
        public string difficulty;
        public LfgEntry[] entries;
    }

    [Serializable] public class InLfgUpdate { public string t; public LfgBucket[] lobbies; }

    /* ---------- Eingehende Hülle ---------- */

    [Serializable]
    public class InDungeonCreated
    {
        public string t;
        public DungeonInstanceView instance;
        public bool matched;
        public bool collecting;   // Raid: Sammelphase läuft noch
        public int[] required;
    }

    /// <summary>Ein Boss der Raid-Kette ist gefallen ("dungeon_boss_down").</summary>
    [Serializable]
    public class InDungeonBossDown
    {
        public string t;
        public string instanceId;
        public string name;
        public int bossIndex;
        public int bossCount;
        public bool nextBoss;      // true = es folgt ein weiterer Boss
        public string[] defeated;  // alle bisher besiegten Bosse
    }

    /// <summary>Sammelphase eines Raids ("dungeon_collect").</summary>
    [Serializable]
    public class InDungeonCollect
    {
        public string t;
        public string instanceId;
        public string dungeon;
        public int members;
        public int[] required;
        public bool complete;

        public int RequiredSize => required != null && required.Length > 0 ? Mathf.Max(required) : 0;
        public string Label => RequiredSize > 0 ? $"{members}/{RequiredSize} Spieler" : members + " Spieler";
        public bool IsFull => RequiredSize > 0 && members >= RequiredSize;
    }

    [Serializable] public class InDungeonInfo { public string t; public DungeonInstanceView instance; }
    [Serializable] public class InDungeonLeft { public string t; public string instanceId; public bool abandoned; }
    [Serializable] public class InDungeonRoom { public string t; public string instanceId; public int roomIndex; public string name; public RoomView room; }
    [Serializable] public class InDungeonMembers { public string t; public string instanceId; public DungeonMember[] members; }
    [Serializable] public class InDungeonProgress { public string t; public DungeonProgressEntry[] progress; }
}
