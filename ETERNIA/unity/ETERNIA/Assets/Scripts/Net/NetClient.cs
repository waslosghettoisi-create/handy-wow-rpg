// ============================================================================
// ETERNIA · NetClient.cs
// Verbindung zum autoritativen Zonen-Server über WebSocket.
//
// Bewusste Entscheidung: WebSocket (nicht UDP/Netcode for GameObjects) in Phase 1,
// weil das Server-Protokoll bereits existiert, getestet ist und auf Mobilfunk
// durch Proxys kommt. Der Wechsel auf UDP (Reliable/Unreliable) ist vorgesehen,
// sobald Prediction/Reconciliation fertig ist; die DTOs bleiben gleich.
//
// Abhängigkeit: NativeWebSocket (https://github.com/endel/NativeWebSocket, MIT)
//   Package Manager -> Add package from git URL:
//   https://github.com/endel/NativeWebSocket.git#upm
// iOS: ATS erlaubt wss; Android: INTERNET-Berechtigung (in Player Settings setzen).
// ============================================================================
using System;
using System.Collections;
using System.Collections.Generic;
using System.Text;
using UnityEngine;
using NativeWebSocket;

namespace Eternia.Net
{
    public class NetClient : MonoBehaviour
    {
        public static NetClient Instance { get; private set; }

        [Header("Server")]
        [Tooltip("Produktion: wss://play.eternia.gg  |  lokal: ws://192.168.x.x:8080")]
        public string serverUrl = "ws://127.0.0.1:8080";
        public float reconnectDelay = 3f;
        public bool autoReconnect = true;

        public bool IsConnected => socket != null && socket.State == WebSocketState.Open;
        public string SessionToken { get; private set; }
        public string CharacterId { get; private set; }
        public bool InWorld { get; private set; }

        public event Action<InWelcome> OnWelcome;
        public event Action<InCharacters> OnCharacters;
        public event Action<InEnteredWorld> OnEnteredWorld;
        public event Action<InSnapshot> OnSnapshot;
        public event Action<InState> OnState;
        public event Action<InSelf> OnSelf;
        public event Action<InChat> OnChat;
        public event Action<InLevelUp> OnLevelUp;
        public event Action<InQuestProgress> OnQuestProgress;
        public event Action<InQuestCompleted> OnQuestCompleted;
        public event Action<InEnemyDied> OnEnemyDied;
        public event Action<InGroupUpdate> OnGroupUpdate;

        // Inventar
        public event Action<Data.InventoryView> OnInventory;
        public event Action<InItemEvent> OnItemGained;
        public event Action<InItemEvent> OnItemEquipped;
        public event Action<InItemEvent> OnItemSold;
        public event Action<InItemEvent> OnUnequipped;
        public event Action<InItemEvent> OnRepaired;
        public event Action<InBagFull> OnBagFull;
        public event Action<InDurabilityBroken> OnDurabilityBroken;
        public event Action<InGroupLoot> OnGroupLoot;
        public event Action<InMailbox> OnMailbox;
        public event Action<InMailbox> OnMailboxClaimed;

        // --- Händler (seit dem Servermodul vendors.js) ---
        /// <summary>Sortiment eines Händlers (`vendor` / `vendor_view`).</summary>
        public event Action<VendorView> OnVendor;
        /// <summary>Kauf bestätigt: Ware im Beutel, Gold abgebucht.</summary>
        public event Action<InVendorBought> OnVendorBought;
        /// <summary>Verkauf bestätigt.</summary>
        public event Action<InVendorSold> OnVendorSold;

        /// <summary>Zuletzt empfangenes Sortiment (auch nach Reconnect nutzbar).</summary>
        public VendorView LastVendor { get; private set; }

        /// <summary>Freundesliste (`friends`).</summary>
        public event Action<InFriends> OnFriends;

        /// <summary>Letzte bekannte Inventarsicht (auch nach Reconnect nutzbar).</summary>
        public Data.InventoryView LastInventory { get; private set; }

        /// <summary>
        /// Roh-Nachrichten für eigene Module (z. B. Dungeon-System): Typ + JSON.
        /// Module parsen selbst, der NetClient bleibt schlank und stabil.
        /// </summary>
        public event Action<string, string> OnRawDungeonMessage;

        public event Action<InSystem> OnSystem;
        public event Action<InWhisper> OnWhisper;
        public event Action<InDuelChallenge> OnDuelChallenge;
        public event Action<InDuelStart> OnDuelStart;
        public event Action<InDuelEnd> OnDuelEnd;
        public event Action<InDuelDeclined> OnDuelDeclined;
        public event Action<InDuelState> OnDuelState;
        public event Action<InEmote> OnEmote;
        public event Action<InOpenWindow> OnOpenWindow;
        public event Action<InPvpHit> OnPvpHit;
        public event Action<InLogoutPrompt> OnLogoutPrompt;

        /// <summary>Zonenwechsel bestätigt (Server hat die Zone bereits gesetzt).</summary>
        public event Action<InZoneChanged> OnZoneChanged;
        /// <summary>Zuletzt bekannte Zone des eigenen Charakters.</summary>
        public string CurrentZone { get; private set; }

        /// <summary>Roh-Nachrichten für Typen ohne eigene Auswertung (Typ + JSON).</summary>
        public event Action<string, string> OnRawMessage;

        /// <summary>
        /// Nachrichten, die der Server sendet und die hier bekannt sind, aber
        /// noch keine eigene Auswertung haben. Sie dürfen **nicht** als
        /// „unbekannt" geloggt werden — sonst steht in jedem Log eine Wand aus
        /// Warnungen, und echte Tippfehler fallen nicht mehr auf.
        /// Vollständigkeit prüft `tools/protocol-parity-tests.mjs`.
        /// </summary>
        static readonly HashSet<string> KnownButUnrouted = new HashSet<string>
        {
            // Fensterdaten (Service-Panels)
            "achievements", "bestiary", "contracts", "reputation", "profile",
            "talents", "sockets", "professions", "bank", "auctions", "auctions_mine",
            "arena", "arena_queue", "arena_start", "arena_running", "arena_result",
            "arena_leaderboard", "auction_outbid", "auction_sold", "auction_price",
            // Gilde
            "guild", "guild_list", "guild_created", "guild_invite", "guild_bank",
            "guild_gold", "guild_motd", "guild_notice", "guild_quest", "guild_quests",
            "guild_quest_done", "guild_roster_changed",
            // Verlies-Verwaltung (Ereignisse im Verlies laufen über DungeonClient)
            "dungeon_list", "dungeon_raids", "dungeon_info", "dungeon_created",
            "dungeon_left", "dungeon_abandoned", "dungeon_progress",
            "dungeon_lfg_update", "dungeon_collect",
            // Berufe / Sammeln
            "gather_nodes", "craft_result"
        };

        /// <summary>Slash-Befehl senden (ohne führenden Schrägstrich optional).</summary>
        public void SendCommand(string line)
        {
            if (string.IsNullOrEmpty(line)) return;
            if (!line.StartsWith("/")) line = "/" + line;
            Send(new OutCommand { line = line });
        }

        /// <summary>Flüstern an einen Spieler.</summary>
        public void SendWhisper(string name, string text)
        {
            if (string.IsNullOrEmpty(name) || string.IsNullOrEmpty(text)) return;
            Send(new OutWhisper { name = name, text = text });
        }

        /// <summary>Reise in eine Nachbarzone beantragen. Ob sie stattfindet, entscheidet der Server.</summary>
        public void SendTravel(string zoneId)
        {
            if (string.IsNullOrEmpty(zoneId)) return;
            Send(new OutTravel { zone = zoneId });
        }

        /// <summary>Sendet ein beliebiges serialisierbares Nachrichtenobjekt.</summary>
        public void SendMessage(object message) => Send(message);
        public event Action<InError> OnError;
        public event Action<InRejected> OnRejected;

        WebSocket socket;
        readonly Queue<string> inbox = new Queue<string>();
        float reconnectTimer;

        void Awake()
        {
            if (Instance != null && Instance != this) { Destroy(gameObject); return; }
            Instance = this;
            DontDestroyOnLoad(gameObject);
        }

        public async void Connect()
        {
            if (socket != null) return;
            socket = new WebSocket(serverUrl);

            socket.OnOpen += () =>
            {
                Debug.Log("[Net] verbunden: " + serverUrl);
                StartCoroutine(FlushToken());
            };
            socket.OnError += e => Debug.LogError("[Net] Fehler: " + e);
            socket.OnClose += e =>
            {
                Debug.LogWarning("[Net] getrennt (" + e + ")");
                socket = null;
                InWorld = false;
                if (autoReconnect) reconnectTimer = reconnectDelay;
            };
            socket.OnMessage += bytes => inbox.Enqueue(Encoding.UTF8.GetString(bytes));

            await socket.Connect();
        }

        IEnumerator FlushToken()
        {
            yield return null;
            if (!string.IsNullOrEmpty(SessionToken))
                Send(new OutResume { token = SessionToken });
        }

        void Update()
        {
            if (socket == null)
            {
                if (autoReconnect && reconnectTimer > 0f)
                {
                    reconnectTimer -= Time.deltaTime;
                    if (reconnectTimer <= 0f) Connect();
                }
                return;
            }
#if !UNITY_WEBGL || UNITY_EDITOR
            socket.DispatchMessageQueue();
#endif
            while (inbox.Count > 0) Route(inbox.Dequeue());
        }

        void Route(string json)
        {
            var env = JsonUtility.FromJson<InEnvelope>(json);
            if (env == null || string.IsNullOrEmpty(env.t)) return;

            // Dungeon-Nachrichten zusätzlich roh an das Dungeon-Modul geben
            if (env.t.StartsWith("dungeon_") || env.t.StartsWith("boss_"))
                OnRawDungeonMessage?.Invoke(env.t, json);

            switch (env.t)
            {
                case "welcome":
                {
                    var m = JsonUtility.FromJson<InWelcome>(json);
                    SessionToken = m.token;
                    PlayerPrefs.SetString("eternia.token", SessionToken);
                    OnWelcome?.Invoke(m);
                    break;
                }
                case "characters": OnCharacters?.Invoke(JsonUtility.FromJson<InCharacters>(json)); break;
                case "entered_world":
                {
                    InWorld = true;
                    var m = JsonUtility.FromJson<InEnteredWorld>(json);
                    if (m.you != null && m.you.inventory != null)
                    {
                        LastInventory = m.you.inventory;
                        OnInventory?.Invoke(m.you.inventory);
                    }
                    OnEnteredWorld?.Invoke(m);
                    break;
                }
                case "snapshot":
                {
                    var m = JsonUtility.FromJson<InSnapshot>(json);
                    if (m.you != null && m.you.inventory != null)
                    {
                        LastInventory = m.you.inventory;
                        OnInventory?.Invoke(m.you.inventory);
                    }
                    OnSnapshot?.Invoke(m);
                    break;
                }
                case "state": OnState?.Invoke(JsonUtility.FromJson<InState>(json)); break;
                case "self": OnSelf?.Invoke(JsonUtility.FromJson<InSelf>(json)); break;
                case "correction":
                {
                    var m = JsonUtility.FromJson<InCorrection>(json);
                    FindFirstObjectByType<Player.PlayerMotor>()?.ApplyServerCorrection(m.x, m.z);
                    break;
                }
                case "chat": OnChat?.Invoke(JsonUtility.FromJson<InChat>(json)); break;
                case "level_up": OnLevelUp?.Invoke(JsonUtility.FromJson<InLevelUp>(json)); break;
                case "quest_progress": OnQuestProgress?.Invoke(JsonUtility.FromJson<InQuestProgress>(json)); break;
                case "quest_completed": OnQuestCompleted?.Invoke(JsonUtility.FromJson<InQuestCompleted>(json)); break;
                case "enemy_died": OnEnemyDied?.Invoke(JsonUtility.FromJson<InEnemyDied>(json)); break;
                case "group_update": OnGroupUpdate?.Invoke(JsonUtility.FromJson<InGroupUpdate>(json)); break;

                case "inventory":
                {
                    var m = JsonUtility.FromJson<InInventory>(json);
                    if (m.inventory != null) { LastInventory = m.inventory; OnInventory?.Invoke(m.inventory); }
                    break;
                }
                case "item_gained": OnItemGained?.Invoke(JsonUtility.FromJson<InItemEvent>(json)); break;
                case "item_equipped": OnItemEquipped?.Invoke(JsonUtility.FromJson<InItemEvent>(json)); break;
                case "equipped": OnItemEquipped?.Invoke(JsonUtility.FromJson<InItemEvent>(json)); break;
                case "unequipped": OnUnequipped?.Invoke(JsonUtility.FromJson<InItemEvent>(json)); break;
                case "item_sold": OnItemSold?.Invoke(JsonUtility.FromJson<InItemEvent>(json)); break;
                case "repaired": OnRepaired?.Invoke(JsonUtility.FromJson<InItemEvent>(json)); break;
                case "bag_full": OnBagFull?.Invoke(JsonUtility.FromJson<InBagFull>(json)); break;
                case "durability_broken": OnDurabilityBroken?.Invoke(JsonUtility.FromJson<InDurabilityBroken>(json)); break;
                case "group_loot": OnGroupLoot?.Invoke(JsonUtility.FromJson<InGroupLoot>(json)); break;
                case "mailbox": OnMailbox?.Invoke(JsonUtility.FromJson<InMailbox>(json)); break;
                case "mailbox_claimed": OnMailboxClaimed?.Invoke(JsonUtility.FromJson<InMailbox>(json)); break;
                case "vendor":
                {
                    var m = JsonUtility.FromJson<InVendor>(json);
                    if (m?.vendor != null)
                    {
                        LastVendor = m.vendor;
                        OnVendor?.Invoke(m.vendor);
                    }
                    break;
                }
                case "vendor_bought":
                {
                    var m = JsonUtility.FromJson<InVendorBought>(json);
                    if (m?.inventory != null) { LastInventory = m.inventory; OnInventory?.Invoke(m.inventory); }
                    if (m?.vendor != null) { LastVendor = m.vendor; OnVendor?.Invoke(m.vendor); }
                    OnVendorBought?.Invoke(m);
                    break;
                }
                case "vendor_sold":
                {
                    var m = JsonUtility.FromJson<InVendorSold>(json);
                    if (m?.inventory != null) { LastInventory = m.inventory; OnInventory?.Invoke(m.inventory); }
                    OnVendorSold?.Invoke(m);
                    break;
                }
                case "friends":
                    // Freundesliste: wird von der Sozial-UI gelesen, hier nur
                    // weitergereicht (Rohform genügt, kein eigenes Modell nötig).
                    OnFriends?.Invoke(JsonUtility.FromJson<InFriends>(json));
                    break;
                case "error": OnError?.Invoke(JsonUtility.FromJson<InError>(json)); break;
                case "action_rejected": OnRejected?.Invoke(JsonUtility.FromJson<InRejected>(json)); break;
                case "pong":
                case "player_join":
                case "player_leave":
                case "enemy_spawn":
                case "attack":
                case "skill":
                case "boss_spawn":
                case "boss_summon":
                case "boss_cast":
                case "enemy_attack":
                case "enemy_cast":
                case "combat":
                case "damaged":
                case "heal":
                case "potion":
                case "anticheat":
                case "victory":
                case "player_died":
                case "player_respawned":
                    // Ereignis-Visuals (VFX/UI) werden in Phase 2 über einen
                    // EventBus verteilt; aktuell bewusst nur geloggt.
                    break;
                // Zyklus 11: Befehle, Flüstern, Duelle. Die DTOs sind vollständig,
                // die Auswertung im Unity-Client ist es noch nicht — das steht so
                // in docs/11 und ist besser als ein leerer `default`-Zweig, der
                // wie Unterstützung aussieht.
                case Msg.System:
                    var sys = JsonUtility.FromJson<InSystem>(json);
                    OnSystem?.Invoke(sys);
                    break;

                case Msg.Whisper:
                    OnWhisper?.Invoke(JsonUtility.FromJson<InWhisper>(json));
                    break;

                case Msg.DuelChallenge:
                    OnDuelChallenge?.Invoke(JsonUtility.FromJson<InDuelChallenge>(json));
                    break;

                case Msg.DuelStart:
                    OnDuelStart?.Invoke(JsonUtility.FromJson<InDuelStart>(json));
                    break;

                case Msg.DuelEnd:
                    OnDuelEnd?.Invoke(JsonUtility.FromJson<InDuelEnd>(json));
                    break;

                case Msg.DuelDeclined:
                    OnDuelDeclined?.Invoke(JsonUtility.FromJson<InDuelDeclined>(json));
                    break;

                case Msg.DuelState:
                    OnDuelState?.Invoke(JsonUtility.FromJson<InDuelState>(json));
                    break;

                case Msg.Emote:
                    OnEmote?.Invoke(JsonUtility.FromJson<InEmote>(json));
                    break;

                case Msg.OpenWindow:
                    OnOpenWindow?.Invoke(JsonUtility.FromJson<InOpenWindow>(json));
                    break;

                case Msg.PvpHit:
                    OnPvpHit?.Invoke(JsonUtility.FromJson<InPvpHit>(json));
                    break;

                case Msg.LogoutPrompt:
                    OnLogoutPrompt?.Invoke(JsonUtility.FromJson<InLogoutPrompt>(json));
                    break;

                case Msg.ZoneChanged:
                    var zc = JsonUtility.FromJson<InZoneChanged>(json);
                    CurrentZone = zc?.zone;
                    OnZoneChanged?.Invoke(zc);
                    break;

                default:
                    // Nachrichten, die der NetClient nicht selbst auswertet,
                    // gehen roh an interessierte Module (Dungeon-UI, Gilde,
                    // Auktion …). Früher landeten sie als „unbekannt" im Log —
                    // obwohl der Server sie regulär sendet.
                    if (KnownButUnrouted.Contains(env.t))
                    {
                        OnRawMessage?.Invoke(env.t, json);
                        break;
                    }
                    Debug.LogWarning("[Net] unbekannter Nachrichtentyp: " + env.t);
                    break;
            }
        }

        /* ---------- Senden ---------- */

        /// <summary>Öffentlich, damit eigene Module (Dungeons) Nachrichten senden können.</summary>
        public void SendJson(object msg) => Send(msg);

        async void Send(object msg)
        {
            if (socket == null || socket.State != WebSocketState.Open) return;
            await socket.SendText(JsonUtility.ToJson(msg));
        }

        public void Register(string user, string pass) => Send(new OutRegister { username = user, password = pass });
        public void Login(string user, string pass) => Send(new OutLogin { username = user, password = pass });
        public void CreateCharacter(string name, string cls) => Send(new OutCreateCharacter { name = name, cls = cls });

        public void SelectCharacter(string characterId)
        {
            CharacterId = characterId;
            Send(new OutSelectCharacter { characterId = characterId });
        }

        public void SendMove(float x, float z) => Send(new OutMove { x = x, z = z, dt = 100 });
        public void SendAttack() => Send(new OutAttack());
        public void SendSkill(int slot) => Send(new OutSkill { slot = slot });
        public void SendPotion(string kind) => Send(new OutPotion { kind = kind });
        public void SendEquip(int inventoryIndex) => Send(new OutEquip { index = inventoryIndex });
        public void SendInvEquip(int index) => Send(new OutInvIndex { t = Msg.InvEquip, index = index });
        public void SendInvUnequip(string slot) => Send(new OutInvSlot { t = Msg.InvUnequip, slot = slot });
        public void SendInvMove(int from, int to) => Send(new OutInvMove { from = from, to = to });
        public void SendInvSplit(int index, int count) => Send(new OutInvSplit { index = index, count = count });
        public void SendInvDrop(int index) => Send(new OutInvIndex { t = Msg.InvDrop, index = index });
        public void SendInvSell(int index) => Send(new OutInvIndex { t = Msg.InvSell, index = index });
        public void SendInvSellEquipped(string slot) => Send(new OutInvSlot { t = Msg.InvSellEquipped, slot = slot });
        public void SendInvSort() => Send(new OutEmpty { t = Msg.InvSort });
        public void SendInvFilter(string filter) => Send(new OutInvFilter { filter = filter });
        public void SendInvUse(int index) => Send(new OutInvIndex { t = Msg.InvUse, index = index });
        public void SendInvRepair() => Send(new OutEmpty { t = Msg.InvRepair });
        public void SendInvRefresh() => Send(new OutEmpty { t = Msg.InvRefresh });
        public void SendMailboxClaim(string itemId) => Send(new OutMailboxClaim { itemId = itemId });
        public void SendMailboxClaimAll() => Send(new OutEmpty { t = Msg.MailboxClaimAll });
        public void SendMailboxView() => Send(new OutEmpty { t = Msg.MailboxView });
        public void SendQuestAccept(string questId) => Send(new OutQuest { t = Msg.QuestAccept, quest = questId });
        public void SendQuestComplete(string questId) => Send(new OutQuest { t = Msg.QuestComplete, quest = questId });
        public void SendQuestInteract() { /* NPC-Interaktion läuft über Quest-Annahme/-Abgabe */ }
        public void SendRespawn() => Send(new OutQuest { t = Msg.Respawn });
        public void SendChat(string text, string channel = "world") => Send(new OutChat { text = text, channel = channel });
        public void SendGroupInvite(string name) => Send(new OutGroupInvite { name = name });

        /* --- Händler --- */

        /// <summary>Sortiment anfordern. Antwort: `vendor`.</summary>
        public void SendVendorView(string vendorId) => Send(new OutVendorView { vendorId = vendorId });

        /// <summary>
        /// Ware kaufen. Der **Preis wird nicht mitgeschickt** — der Server
        /// rechnet ihn selbst (Rufrabatt, Sortiment, Gold). Antwort:
        /// `vendor_bought` oder `action_rejected`.
        /// </summary>
        public void SendVendorBuy(string vendorId, string wareId, int amount = 1)
            => Send(new OutVendorBuy { vendorId = vendorId, wareId = wareId, amount = amount });

        /// <summary>Ware aus dem Beutel verkaufen (Index im Beutel).</summary>
        public void SendVendorSell(int index, string vendorId) => Send(new OutVendorSell { index = index, vendorId = vendorId });

        async void OnDestroy()
        {
            if (socket != null) await socket.Close();
        }
    }
}
