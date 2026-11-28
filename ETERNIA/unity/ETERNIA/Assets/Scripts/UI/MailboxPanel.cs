// ============================================================================
// ETERNIA · MailboxPanel.cs
// Postfach für Überlauf-Beute (Beutel voll). Gegenstände gehen nie verloren:
// der Server legt sie ins Postfach, hier können sie abgeholt werden, sobald
// wieder Platz ist. Auch das Abholen validiert der Server (Beutel voll → Ablehnung).
// ============================================================================
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UI;
using TMPro;
using Eternia.Data;
using Eternia.Net;
using Eternia.Inventory;

namespace Eternia.UI
{
    public class MailboxPanel : MonoBehaviour
    {
        [Header("Panel")]
        public GameObject root;
        public Button closeButton;
        public Button claimAllButton;
        public Button refreshButton;
        public TMP_Text headerLabel;

        [Header("Liste")]
        public Transform listRoot;
        public GameObject rowPrefab;

        readonly List<GameObject> rows = new List<GameObject>();
        NetClient net;

        System.Collections.IEnumerator Start()
        {
            while (NetClient.Instance == null) yield return null;
            net = NetClient.Instance;
            net.OnMailbox += Render;
            net.OnMailboxClaimed += OnClaimed;
            if (root != null) root.SetActive(false);
            if (closeButton) closeButton.onClick.AddListener(Close);
            if (claimAllButton) claimAllButton.onClick.AddListener(() => net.SendMailboxClaimAll());
            if (refreshButton) refreshButton.onClick.AddListener(() => net.SendMailboxView());
        }

        void OnDestroy()
        {
            if (net == null) return;
            net.OnMailbox -= Render;
            net.OnMailboxClaimed -= OnClaimed;
        }

        public void Open()
        {
            if (root != null) root.SetActive(true);
            net?.SendMailboxView();
        }

        public void Close()
        {
            if (root != null) root.SetActive(false);
        }

        void OnClaimed(InMailbox m)
        {
            if (m.item != null) Debug.Log($"[Postfach] abgeholt: {m.item.name}");
            if (m.mailbox != null) Render(m);
        }

        void Render(InMailbox m)
        {
            ClearRows();
            var entries = m.mailbox ?? new MailboxEntry[0];
            if (headerLabel) headerLabel.text = $"Postfach ({entries.Length})";
            if (claimAllButton) claimAllButton.gameObject.SetActive(entries.Length > 0);
            if (root == null || !root.activeSelf) return;

            foreach (var e in entries)
            {
                if (e?.item == null) continue;
                var go = rowPrefab != null ? Instantiate(rowPrefab, listRoot) : null;
                if (go == null) continue;
                var text = go.GetComponentInChildren<TMP_Text>();
                if (text != null)
                {
                    string count = e.item.count > 1 ? $" ×{e.item.count}" : "";
                    text.text = $"{e.item.name}{count}  ({e.item.rarityName})";
                    text.color = e.item.Color;
                }
                var btn = go.GetComponentInChildren<Button>();
                if (btn != null)
                {
                    string itemId = e.item.itemId;
                    btn.onClick.AddListener(() => net.SendMailboxClaim(itemId));
                }
                rows.Add(go);
            }
        }

        void ClearRows()
        {
            foreach (var r in rows) if (r != null) Destroy(r);
            rows.Clear();
        }
    }
}
