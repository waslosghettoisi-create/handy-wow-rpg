// ============================================================================
// ETERNIA · HudController.cs
// HUD-Anbindung an das Server-Protokoll. Alle Werte kommen aus Server-Nachrichten
// (self / snapshot / quest_progress / level_up) – nie aus lokaler Buchhaltung.
//
// UI-Technologie: uGUI (Canvas) für schnellen Einstieg; Migration auf UI Toolkit
// ist vorgesehen, sobald die Panels (Charakter/Inventar/Gilde) stehen.
// ============================================================================
using System.Collections;
using UnityEngine;
using UnityEngine.UI;
using TMPro;
using Eternia.Net;

namespace Eternia.UI
{
    public class HudController : MonoBehaviour
    {
        public static HudController Instance { get; private set; }

        [Header("Status")]
        public Image healthFill;
        public Image manaFill;
        public Image xpFill;
        public TMP_Text healthText;
        public TMP_Text levelText;
        public TMP_Text goldText;
        public TMP_Text questText;

        [Header("Panels")]
        public GameObject inventoryPanel;
        [Tooltip("Taste zum Öffnen/Schließen des Inventars (mobil: unten rechts)")]
        public Button inventoryButton;
        [Tooltip("Taste zum Öffnen der Dungeon-Auswahl")]
        public Button dungeonButton;
        public TMP_Text toastLabel;

        [Header("Fähigkeiten")]
        public Image[] cooldownOverlays = new Image[3];

        NetClient net;
        InSelf self;
        readonly float[] cooldowns = new float[3];

        void Awake()
        {
            Instance = this;
        }

        IEnumerator Start()
        {
            // Auf den NetClient warten (wird im Bootstrap erzeugt)
            while (NetClient.Instance == null) yield return null;
            net = NetClient.Instance;

            net.OnSelf += OnSelf;
            net.OnSnapshot += OnSnapshot;
            net.OnLevelUp += OnLevelUp;
            net.OnQuestProgress += OnQuestProgress;
            net.OnError += e => Toast("Fehler: " + e.reason);
            net.OnRejected += r => Toast(RejectedText(r));
            net.OnChat += c => Toast($"[{c.from}] {c.text}");

            if (inventoryButton != null)
                inventoryButton.onClick.AddListener(() =>
                {
                    if (InventoryPanel.Instance != null) InventoryPanel.Instance.Toggle();
                });

            // Dungeon-Modul anbinden: Clients + UI-Objekte notfalls selbst erzeugen,
            // damit das System ohne Szenen-Verdrahtung funktioniert (und nichts "fehlt").
            EnsureDungeonModule();
            if (dungeonButton != null)
                dungeonButton.onClick.AddListener(() =>
                {
                    if (Dungeons.UI.DungeonPanel.Instance != null) Dungeons.UI.DungeonPanel.Instance.Toggle();
                });
        }

        void OnDestroy()
        {
            if (net == null) return;
            net.OnSelf -= OnSelf;
            net.OnSnapshot -= OnSnapshot;
            net.OnLevelUp -= OnLevelUp;
            net.OnQuestProgress -= OnQuestProgress;
        }

        void OnSelf(InSelf s)
        {
            self = s;
            if (healthFill) healthFill.fillAmount = s.maxHp > 0 ? (float)s.hp / s.maxHp : 0f;
            if (manaFill) manaFill.fillAmount = s.maxMp > 0 ? (float)s.mp / s.maxMp : 0f;
            if (xpFill) xpFill.fillAmount = s.xpNext > 0 ? Mathf.Clamp01((float)s.xp / s.xpNext) : 0f;
            if (healthText) healthText.text = $"{s.hp} / {s.maxHp}";
            if (levelText) levelText.text = "Stufe " + s.level;
            if (goldText) goldText.text = s.gold.ToString("N0");

            // Level/Klasse an das Inventar durchreichen (für Stufenwarnungen und Vorschau).
            // Der Server setzt "cls" als Klassen-ID mit; ein unbekannter Wert fällt
            // in ClassDefinition.Create auf einen neutralen Standard zurück.
            if (InventoryPanel.Instance != null && InventoryPanel.Instance.Model != null)
            {
                InventoryPanel.Instance.Model.Level = s.level;
                if (!string.IsNullOrEmpty(s.cls)) InventoryPanel.Instance.Model.ClassId = s.cls;
            }

            cooldowns[0] = s.cooldowns != null && s.cooldowns.Length > 0 ? s.cooldowns[0] : 0f;
            cooldowns[1] = s.cooldowns != null && s.cooldowns.Length > 1 ? s.cooldowns[1] : 0f;
            cooldowns[2] = s.cooldowns != null && s.cooldowns.Length > 2 ? s.cooldowns[2] : 0f;
            for (int i = 0; i < cooldownOverlays.Length; i++)
            {
                if (!cooldownOverlays[i]) continue;
                var c = cooldownOverlays[i];
                float cd = cooldowns[i];
                float max = 1f;
                if (NetClient.Instance != null && PlayerClassRefs.Instance != null)
                    max = Mathf.Max(0.01f, PlayerClassRefs.Instance.SkillCooldown(i));
                c.fillAmount = max > 0f ? Mathf.Clamp01(cd / max) : 0f;
            }
        }

        void OnSnapshot(InSnapshot snap)
        {
            if (snap.you != null)
            {
                if (levelText) levelText.text = "Stufe " + snap.you.level;
                if (goldText) goldText.text = snap.you.gold.ToString("N0");
                if (InventoryPanel.Instance != null && InventoryPanel.Instance.Model != null)
                    InventoryPanel.Instance.Model.Level = snap.you.level;
            }
        }

        void OnLevelUp(InLevelUp m)
        {
            Toast($"⬆ Stufe {m.level}");
        }

        void OnQuestProgress(InQuestProgress q)
        {
            if (questText) questText.text = $"{q.quest}: {q.count}/{q.goal}" + (q.done ? " ✔" : "");
            if (q.done) Toast("Quest erfüllt – kehre zu Mira zurück");
        }

        /// <summary>
        /// Erzeugt DungeonClient/BossHud/DungeonResultScreen, wenn sie nicht in der
        /// Szene liegen. DungeonPanel wird nur erzeugt, wenn ein Prefab/Felder fehlen —
        /// ohne UI-Referenzen bleibt es harmlos (es zeigt dann nichts an).
        /// </summary>
        void EnsureDungeonModule()
        {
            if (Dungeons.DungeonClient.Instance == null)
                gameObject.AddComponent<Dungeons.DungeonClient>();
            if (Dungeons.UI.BossHud.Instance == null)
                gameObject.AddComponent<Dungeons.UI.BossHud>();
            if (Dungeons.UI.DungeonResultScreen.Instance == null)
                gameObject.AddComponent<Dungeons.UI.DungeonResultScreen>();
            if (Dungeons.UI.DungeonPanel.Instance == null)
                gameObject.AddComponent<Dungeons.UI.DungeonPanel>();
        }

        public void ToggleInventory()
        {
            if (!inventoryPanel) return;
            inventoryPanel.SetActive(!inventoryPanel.activeSelf);
            if (inventoryPanel.activeSelf) InventoryPanel.Instance?.Refresh();
        }

        string RejectedText(InRejected r) => r.reason switch
        {
            "cooldown" => "Fähigkeit lädt noch",
            "mana" => "Nicht genug Mana",
            "casting" => "Bereits am Zaubern",
            "rate_limited" => "Nicht so schnell …",
            "incomplete" => "Quest noch nicht erfüllt",
            "empty" => "Kein Trank übrig",
            _ => "Aktion nicht möglich (" + r.reason + ")"
        };

        public void Toast(string text)
        {
            if (!toastLabel) { Debug.Log("[HUD] " + text); return; }
            StopCoroutine(nameof(ToastRoutine));
            StartCoroutine(ToastRoutine(text));
        }

        IEnumerator ToastRoutine(string text)
        {
            toastLabel.text = text;
            toastLabel.alpha = 1f;
            yield return new WaitForSeconds(2.2f);
            float t = 0f;
            while (t < 0.4f)
            {
                t += Time.deltaTime;
                toastLabel.alpha = 1f - t / 0.4f;
                yield return null;
            }
            toastLabel.text = "";
        }

        /* ---------- Button-Handler (im Inspector / EventTrigger verdrahten) ---------- */
        public void OnAttackButton() => net?.SendAttack();
        public void OnSkill1() => net?.SendSkill(0);
        public void OnSkill2() => net?.SendSkill(1);
        public void OnSkill3() => net?.SendSkill(2);
        public void OnPotionHealth() => net?.SendPotion("hp");
        public void OnPotionMana() => net?.SendPotion("mp");
        public void OnRespawnButton() => net?.SendRespawn();
        public void OnInventoryButton() => ToggleInventory();
    }
}
