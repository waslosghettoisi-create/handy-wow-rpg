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
                case "entered_world": InWorld = true; OnEnteredWorld?.Invoke(JsonUtility.FromJson<InEnteredWorld>(json)); break;
                case "snapshot": OnSnapshot?.Invoke(JsonUtility.FromJson<InSnapshot>(json)); break;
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
                case "equipped":
                case "anticheat":
                case "victory":
                case "player_died":
                case "player_respawned":
                    // Ereignis-Visuals (VFX/UI) werden in Phase 2 über einen
                    // EventBus verteilt; aktuell bewusst nur geloggt.
                    break;
                default:
                    Debug.LogWarning("[Net] unbekannter Nachrichtentyp: " + env.t);
                    break;
            }
        }

        /* ---------- Senden ---------- */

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
        public void SendQuestAccept(string questId) => Send(new OutQuest { t = Msg.QuestAccept, quest = questId });
        public void SendQuestComplete(string questId) => Send(new OutQuest { t = Msg.QuestComplete, quest = questId });
        public void SendQuestInteract() { /* NPC-Interaktion läuft über Quest-Annahme/-Abgabe */ }
        public void SendRespawn() => Send(new OutQuest { t = Msg.Respawn });
        public void SendChat(string text, string channel = "world") => Send(new OutChat { text = text, channel = channel });
        public void SendGroupInvite(string name) => Send(new OutGroupInvite { name = name });

        async void OnDestroy()
        {
            if (socket != null) await socket.Close();
        }
    }
}
