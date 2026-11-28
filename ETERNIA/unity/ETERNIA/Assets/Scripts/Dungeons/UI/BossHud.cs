// ============================================================================
// ETERNIA · BossHud.cs
// Boss-Lebensanzeige + Phasenanzeige + Cast-Vorwarnung, oben im Bild.
// Werte kommen ausschließlich aus Server-Nachrichten:
//   dungeon_boss_spawn · boss_phase · boss_telegraph · boss_cast_done · boss_enrage
// Der Lebensbalken wird NICHT geraten: er zeigt den letzten Serverwert
// (aus boss_phase / boss_cast_done / dungeon_info) und wird als solcher markiert.
// ============================================================================
using UnityEngine;
using UnityEngine.UI;
using TMPro;

namespace Eternia.Dungeons.UI
{
    public class BossHud : MonoBehaviour
    {
        public static BossHud Instance { get; private set; }

        [Header("Rahmen")]
        public GameObject root;
        public TMP_Text nameLabel;
        public TMP_Text titleLabel;
        public Image healthFill;
        public Image healthFillSmooth;     // optional: weich nachlaufend, rein optisch
        public TMP_Text healthText;
        public TMP_Text phaseLabel;
        public Image[] phaseMarks = new Image[3];
        public GameObject enrageBadge;
        public TMP_Text enrageLabel;

        [Header("Vorwarnung (Telegraph)")]
        public GameObject castRoot;
        public TMP_Text castLabel;
        public Image castFill;
        public Image castBackground;

        [Header("Farben")]
        public Color phase1Color = new Color(0.35f, 0.65f, 1f);
        public Color phase2Color = new Color(0.98f, 0.65f, 0.15f);
        public Color phase3Color = new Color(0.86f, 0.24f, 0.24f);
        public Color enrageColor = new Color(1f, 0.25f, 0.1f);

        DungeonClient client;
        BossView boss;
        float castDuration = 1f;
        float castRemaining;
        string lastPattern;

        void Awake()
        {
            Instance = this;
            if (root != null) root.SetActive(false);
            if (castRoot) castRoot.SetActive(false);
        }

        System.Collections.IEnumerator Start()
        {
            while (DungeonClient.Instance == null) yield return null;
            client = DungeonClient.Instance;
            client.OnBossSpawn += m => Show(m.boss);
            client.OnBossPhase += OnPhase;
            client.OnBossTelegraph += OnTelegraph;
            client.OnBossCastDone += OnCastDone;
            client.OnBossEnrage += OnEnrage;
            client.OnKill += m => { if (m.boss) Hide(); };
            client.OnCleared += _ => Hide();
            client.OnInstanceUpdated += inst =>
            {
                if (inst == null) Hide();
                else if (inst.boss != null) { boss = inst.boss; Render(); if (root) root.SetActive(true); }
            };
        }

        void Update()
        {
            if (castRemaining > 0f)
            {
                castRemaining -= Time.deltaTime;
                if (castFill) castFill.fillAmount = Mathf.Clamp01(1f - castRemaining / Mathf.Max(0.01f, castDuration));
                if (castRemaining <= 0f) castRoot?.SetActive(false);
            }
            // Optischer Nachlauf (keine Spielwirkung)
            if (healthFillSmooth != null && healthFill != null)
                healthFillSmooth.fillAmount = Mathf.MoveTowards(healthFillSmooth.fillAmount, healthFill.fillAmount, Time.deltaTime * 0.5f);
        }

        public void Show(BossView view)
        {
            boss = view;
            if (root) root.SetActive(true);
            Render();
        }

        public void Hide()
        {
            boss = null;
            if (root) root.SetActive(false);
            if (castRoot) castRoot.SetActive(false);
        }

        void Render()
        {
            if (boss == null) return;
            if (nameLabel) nameLabel.text = boss.name;
            if (titleLabel) titleLabel.text = boss.title;

            float frac = boss.HealthFraction;
            if (healthFill) { healthFill.fillAmount = frac; healthFill.color = ColorForPhase(boss.phase, boss.enraged); }
            if (healthText) healthText.text = $"{boss.hp:N0} / {boss.maxHp:N0}  ({boss.PhasePercent} %)";
            if (phaseLabel) phaseLabel.text = boss.enraged ? $"Phase {boss.phase} · WÜTEND" : $"Phase {boss.phase}";

            for (int i = 0; i < phaseMarks.Length; i++)
            {
                if (phaseMarks[i] == null) continue;
                bool reached = boss.phase >= i + 1;
                phaseMarks[i].color = reached ? ColorForPhase(i + 1, false) : new Color(1, 1, 1, 0.15f);
            }

            if (enrageBadge) enrageBadge.SetActive(boss.enraged);
            if (enrageLabel) enrageLabel.text = boss.enraged ? "WÜTEND — mehr Schaden" : "";
        }

        void OnPhase(InBossPhase m)
        {
            if (boss != null)
            {
                boss.phase = m.phase;
                boss.hp = m.hp;
                boss.maxHp = m.maxHp;
            }
            Render();
        }

        void OnTelegraph(InBossTelegraph m)
        {
            lastPattern = m.name;
            castDuration = Mathf.Max(0.05f, m.seconds);
            castRemaining = castDuration;
            if (castRoot) castRoot.SetActive(true);
            if (castLabel) castLabel.text = m.name;
            if (castFill) castFill.fillAmount = 0f;
            if (castBackground) castBackground.color = WarningColor(m.pattern);
        }

        void OnCastDone(InBossCastDone m)
        {
            castRemaining = 0f;
            if (castRoot) castRoot.SetActive(false);
            if (boss != null && m.hp > 0)
            {
                boss.hp = m.hp;
                if (m.phase > 0) boss.phase = m.phase;
                Render();
            }
        }

        void OnEnrage(InBossEnrage m)
        {
            if (boss != null) { boss.enraged = true; boss.hp = m.hp; }
            Render();
        }

        Color ColorForPhase(int phase, bool enraged)
        {
            if (enraged) return enrageColor;
            return phase switch
            {
                3 => phase3Color,
                2 => phase2Color,
                _ => phase1Color
            };
        }

        static Color WarningColor(string pattern) => pattern switch
        {
            "lavaBombs" => new Color(1f, 0.45f, 0.1f),
            "silenceField" => new Color(0.65f, 0.35f, 1f),
            "shadowVolley" => new Color(0.55f, 0.25f, 0.85f),
            "charge" => new Color(1f, 0.25f, 0.25f),
            "summonAdds" => new Color(0.5f, 0.75f, 0.3f),
            _ => new Color(0.9f, 0.75f, 0.2f)
        };
    }
}
