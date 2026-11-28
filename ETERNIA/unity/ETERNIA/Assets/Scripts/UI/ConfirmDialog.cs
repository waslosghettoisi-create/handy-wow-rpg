// ============================================================================
// ETERNIA · ConfirmDialog.cs
// Sicherheitsabfrage für zerstörerische Aktionen (Verkaufen, Wegwerfen).
// Mobile-Regeln: großer Bestätigen-Knopf ABSEITS der Abbruch-Position,
// kein Auto-Bestätigen, standardmäßig „Abbrechen" fokussiert, Timeout schließt.
// ============================================================================
using System;
using UnityEngine;
using UnityEngine.UI;
using TMPro;

namespace Eternia.UI
{
    public class ConfirmDialog : MonoBehaviour
    {
        public static ConfirmDialog Instance { get; private set; }

        [Header("Referenzen")]
        public GameObject root;
        public TMP_Text titleLabel;
        public TMP_Text bodyLabel;
        public Button confirmButton;
        public Button cancelButton;
        public TMP_Text confirmLabel;
        public Image confirmFill;

        [Header("Sicherheit")]
        [Tooltip("Sekunden, nach denen der Dialog automatisch abbricht (0 = nie)")]
        public float autoCancelSeconds = 12f;
        [Tooltip("Farbe für gefährliche Aktionen")]
        public Color dangerColor = new Color(0.70f, 0.22f, 0.22f);
        public Color normalColor = new Color(0.21f, 0.48f, 0.22f);

        Action pendingConfirm;
        float openedAt;

        void Awake()
        {
            Instance = this;
            if (confirmButton) confirmButton.onClick.AddListener(Confirm);
            if (cancelButton) cancelButton.onClick.AddListener(Cancel);
            Hide();
        }

        void Update()
        {
            if (root == null || !root.activeSelf) return;
            if (autoCancelSeconds > 0f && Time.unscaledTime - openedAt > autoCancelSeconds) Cancel();
        }

        /// <summary>Öffnet den Dialog. Der Rückruf läuft nur bei ausdrücklicher Bestätigung.</summary>
        public void Show(string title, string body, string confirmText, bool danger, Action onConfirm)
        {
            pendingConfirm = onConfirm;
            openedAt = Time.unscaledTime;
            if (root) root.SetActive(true);
            if (titleLabel) titleLabel.text = title;
            if (bodyLabel) bodyLabel.text = body;
            if (confirmLabel) confirmLabel.text = confirmText;
            if (confirmFill) confirmFill.color = danger ? dangerColor : normalColor;
        }

        public void Hide()
        {
            pendingConfirm = null;
            if (root) root.SetActive(false);
        }

        public void Confirm()
        {
            var cb = pendingConfirm;
            Hide();
            cb?.Invoke();
        }

        public void Cancel() => Hide();

        public bool IsOpen => root != null && root.activeSelf;
    }
}
