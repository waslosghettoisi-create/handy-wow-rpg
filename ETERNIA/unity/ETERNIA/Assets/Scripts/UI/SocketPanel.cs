// ============================================================================
// ETERNIA · SocketPanel.cs
//
// Sockel-Oberfläche:
//   • Liste aller ausgerüsteten Gegenstände mit Sockeln
//   • Sockelringe in ihrer Farbe, gefüllt mit Juwelenname
//   • Juwelenauswahl aus dem Beutel (Tippen auf Sockel → Auswahl → Einsetzen)
//   • Ausbauen mit Kostenhinweis (Bestätigung, Gold wird serverseitig belastet)
//   • Hinweiszeile für Serverantworten (falsche Farbe, voller Beutel …)
//
// SERVER-AUTORITÄT: Der Client schlägt vor, der Server entscheidet. Nach jeder
// Aktion wird die komplette Sicht neu gezeichnet — auch wenn der Server die
// Aktion ablehnt (dann bleibt der alte Zustand sichtbar).
// ============================================================================
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UI;
using TMPro;
using Eternia.Net;
using Eternia.Inventory;

namespace Eternia.UI
{
    public class SocketPanel : MonoBehaviour
    {
        public static SocketPanel Instance { get; private set; }

        [Header("Panel")]
        public GameObject root;
        public Button closeButton;
        public TMP_Text titleLabel;
        public TMP_Text hintLabel;

        [Header("Gegenstandsliste")]
        public Transform itemListRoot;
        public GameObject itemRowPrefab;

        [Header("Sockelanzeige")]
        public TMP_Text itemLabel;
        public Transform socketRoot;
        public GameObject socketButtonPrefab;

        [Header("Juwelenauswahl")]
        public GameObject gemPickerRoot;
        public Transform gemListRoot;
        public GameObject gemRowPrefab;
        public TMP_Text gemPickerTitle;

        [Header("Aktionen")]
        public Button removeButton;
        public TMP_Text removeLabel;
        public ConfirmDialog confirmDialog;

        SocketView view;
        SocketedItemView selectedItem;
        int selectedSocket = -1;

        void Awake()
        {
            if (Instance != null && Instance != this) { Destroy(gameObject); return; }
            Instance = this;
        }

        void OnEnable()
        {
            SocketModel.Changed += Redraw;
            if (NetClient.Instance != null)
            {
                NetClient.Instance.OnSockets += OnSockets;
                NetClient.Instance.OnRejected += OnRejected;
            }
            if (root != null) root.SetActive(true);
            if (gemPickerRoot != null) gemPickerRoot.SetActive(false);
            RequestView();
        }

        void OnDisable()
        {
            SocketModel.Changed -= Redraw;
            if (NetClient.Instance != null)
            {
                NetClient.Instance.OnSockets -= OnSockets;
                NetClient.Instance.OnRejected -= OnRejected;
            }
        }

        public void RequestView()
        {
            NetClient.Instance?.SendSocketView();
            ShowHint("Lade Sockel …");
        }

        void OnSockets(SocketView incoming)
        {
            view = incoming;
            SocketModel.Apply(incoming);
            ShowHint(incoming != null && incoming.cost > 0 ? "Ausbau bezahlt: " + incoming.cost + " Gold" : string.Empty);
        }

        void OnRejected(InRejected msg)
        {
            if (msg == null) return;
            if (msg.action != "socket_insert" && msg.action != "socket_remove") return;
            ShowHint(ReasonText(msg.reason));
            RequestView();
        }

        void Redraw(SocketView v)
        {
            if (v != null) view = v;
            if (view == null) return;

            // Auswahl beibehalten, wenn der Gegenstand noch existiert
            if (selectedItem != null)
            {
                SocketedItemView again = null;
                foreach (var it in view.items) if (it != null && it.uid == selectedItem.uid) { again = it; break; }
                selectedItem = again;
                if (selectedItem == null) selectedSocket = -1;
            }

            BuildItemList();
            BuildSockets();
            UpdateRemoveButton();
        }

        void BuildItemList()
        {
            if (itemListRoot == null || itemRowPrefab == null) return;
            for (int i = itemListRoot.childCount - 1; i >= 0; i--) Destroy(itemListRoot.GetChild(i).gameObject);

            var items = view?.items ?? new SocketedItemView[0];
            if (items.Length == 0)
            {
                var go = Instantiate(itemRowPrefab, itemListRoot);
                var label = go.GetComponentInChildren<TMP_Text>();
                if (label != null) label.text = "Keine Ausrüstung mit Sockeln angelegt.";
                var btn = go.GetComponent<Button>();
                if (btn != null) btn.interactable = false;
                return;
            }

            foreach (var item in items)
            {
                var go = Instantiate(itemRowPrefab, itemListRoot);
                var label = go.GetComponentInChildren<TMP_Text>();
                if (label != null)
                    label.text = item.name + " · " + item.sockets.Length + " Sockel (" + item.freeSockets + " frei)";
                var btn = go.GetComponent<Button>();
                if (btn != null)
                {
                    var captured = item;
                    btn.onClick.RemoveAllListeners();
                    btn.onClick.AddListener(() => SelectItem(captured));
                }
            }
        }

        public void SelectItem(SocketedItemView item)
        {
            selectedItem = item;
            selectedSocket = -1;
            if (itemLabel != null) itemLabel.text = item != null ? item.name : "—";
            BuildSockets();
            UpdateRemoveButton();
        }

        void BuildSockets()
        {
            if (socketRoot == null || socketButtonPrefab == null) return;
            for (int i = socketRoot.childCount - 1; i >= 0; i--) Destroy(socketRoot.GetChild(i).gameObject);
            if (selectedItem == null) return;

            foreach (var socket in selectedItem.sockets)
            {
                var go = Instantiate(socketButtonPrefab, socketRoot);
                var bg = go.GetComponent<Image>();
                if (bg != null) bg.color = SocketColors.ToColor(socket.color);
                var label = go.GetComponentInChildren<TMP_Text>();
                if (label != null) label.text = socket.Describe();
                var btn = go.GetComponent<Button>();
                if (btn != null)
                {
                    var captured = socket;
                    btn.onClick.RemoveAllListeners();
                    btn.onClick.AddListener(() => OnSocketClicked(captured));
                }
            }
        }

        void OnSocketClicked(SocketEntry socket)
        {
            if (selectedItem == null || socket == null) return;
            selectedSocket = socket.index;
            UpdateRemoveButton();

            if (socket.Empty) OpenGemPicker(socket);
            else ShowHint("Sockel belegt: " + socket.gemName + ". Zum Tauschen zuerst ausbauen.");
        }

        void UpdateRemoveButton()
        {
            bool canRemove = false;
            if (selectedItem != null && selectedSocket >= 0 && selectedSocket < selectedItem.sockets.Length)
                canRemove = !selectedItem.sockets[selectedSocket].Empty;
            if (removeButton != null) removeButton.interactable = canRemove;
            if (removeLabel != null) removeLabel.text = canRemove ? "Juwel ausbauen (kostet Gold)" : "Juwel ausbauen";
        }

        public void OnRemoveClicked()
        {
            if (selectedItem == null || selectedSocket < 0) return;
            string uid = selectedItem.uid;
            int index = selectedSocket;
            if (confirmDialog != null)
            {
                confirmDialog.Show(
                    "Juwel ausbauen?",
                    "Der Ausbau kostet Gold (abhängig von der Juwelenstufe).",
                    "Ausbauen",
                    () => { NetClient.Instance?.SendSocketRemove(uid, index); ShowHint("Baue aus …"); });
            }
            else
            {
                NetClient.Instance?.SendSocketRemove(uid, index);
            }
        }

        void OpenGemPicker(SocketEntry socket)
        {
            if (gemPickerRoot == null || gemListRoot == null || gemRowPrefab == null) return;
            gemPickerRoot.SetActive(true);
            if (gemPickerTitle != null) gemPickerTitle.text = "Juwel für " + SocketColors.ToName(socket.color) + "en Sockel";
            for (int i = gemListRoot.childCount - 1; i >= 0; i--) Destroy(gemListRoot.GetChild(i).gameObject);

            var gems = view?.gems ?? new JewelItem[0];
            if (gems.Length == 0)
            {
                var go = Instantiate(gemRowPrefab, gemListRoot);
                var label = go.GetComponentInChildren<TMP_Text>();
                if (label != null) label.text = "Keine Juwelen im Beutel.";
                var btn = go.GetComponent<Button>();
                if (btn != null) btn.interactable = false;
                return;
            }

            foreach (var gem in gems)
            {
                var go = Instantiate(gemRowPrefab, gemListRoot);
                var label = go.GetComponentInChildren<TMP_Text>();
                if (label != null) label.text = gem.name;
                var btn = go.GetComponent<Button>();
                if (btn != null)
                {
                    var captured = gem;
                    var targetSocket = socket.index;
                    btn.onClick.RemoveAllListeners();
                    btn.onClick.AddListener(() => Insert(captured, targetSocket));
                }
            }
        }

        void Insert(JewelItem gem, int socketIndex)
        {
            if (selectedItem == null || gem == null) return;
            NetClient.Instance?.SendSocketInsert(selectedItem.uid, socketIndex, gem.gemId);
            if (gemPickerRoot != null) gemPickerRoot.SetActive(false);
            ShowHint("Setze " + gem.name + " ein …");
        }

        public void CloseGemPicker()
        {
            if (gemPickerRoot != null) gemPickerRoot.SetActive(false);
        }

        void ShowHint(string text)
        {
            if (hintLabel != null) hintLabel.text = text;
        }

        static string ReasonText(string reason)
        {
            switch (reason)
            {
                case "wrong_color": return "Dieses Juwel passt nicht in den Sockel.";
                case "socket_occupied": return "Der Sockel ist bereits belegt.";
                case "gem_not_owned": return "Dieses Juwel liegt nicht im Beutel.";
                case "not_equipped": return "Der Gegenstand ist nicht angelegt.";
                case "not_enough_gold": return "Nicht genug Gold für den Ausbau.";
                case "socket_empty": return "Der Sockel ist leer.";
                case "no_such_socket": return "Diesen Sockel gibt es nicht.";
                default: return "Aktion abgelehnt: " + reason;
            }
        }
    }
}
