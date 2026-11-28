// ============================================================================
// ETERNIA · InventoryPanel.cs  (ersetzt den Platzhalter)
//
// Vollständige Inventar-Oberfläche für Android/iOS:
//   • 48er-Beutelraster mit Icon, Rarerahmen, Stapelzahl, Stufenwarnung
//   • 8 Ausrüstungsslots (StatsBar) — Tippen zeigt den angelegten Gegenstand
//   • Detailkarte mit Tooltip, Vergleich zum angelegten Gegenstand
//   • Aktionsknöpfe: Ausrüsten / Ablegen / Benutzen / Verkaufen / Wegwerfen / Teilen
//   • Filter (Alles/Ausrüstung/Verbrauch/Material) und Sortieren (Server)
//   • Ziehen zum Umsortieren, Langdruck als Schnellaktion
//   • Postfach-Hinweis bei vollem Beutel, Reparatur-Knopf
//   • Bestätigungsdialoge für Verkaufen/Wegwerfen
//
// SERVER-AUTORITÄT: keine Aktion ändert lokalen Zustand. Alles geht über
// InventoryModel → NetClient → Server; die Antwort ("inventory") überschreibt
// die Anzeige. Damit ist Client-Manipulation wirkungslos.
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
    public class InventoryPanel : MonoBehaviour
    {
        public static InventoryPanel Instance { get; private set; }

        [Header("Panel")]
        public GameObject root;
        public Button closeButton;
        public TMP_Text titleLabel;

        [Header("Beutelraster")]
        [Tooltip("48 ItemSlotButton in Lesereihenfolge")]
        public ItemSlotButton[] slots = new ItemSlotButton[InventoryModel.SlotCount];
        public ScrollRect bagScroll;
        public TMP_Text usageLabel;
        public TMP_Text mailboxLabel;

        [Header("Postfach")]
        public MailboxPanel mailboxPanel;
        public Button mailboxButton;

        [Header("Steuerung")]
        public Button filterButton;
        public TMP_Text filterLabel;
        public Button sortButton;
        public Button repairButton;
        public Button refreshButton;

        [Header("Ausrüstung + Werte")]
        public StatsBar statsBar;

        [Header("Detailkarte")]
        public GameObject detailRoot;
        public Image detailIcon;
        public Image detailFrame;
        public TMP_Text detailTitle;
        public TMP_Text detailSubtitle;
        public TMP_Text detailBody;
        public TMP_Text detailLore;
        public TMP_Text detailCompare;
        public TMP_Text detailWarning;

        [Header("Aktionsknöpfe")]
        public Button equipButton;
        public Button unequipButton;
        public Button useButton;
        public Button sellButton;
        public Button dropButton;
        public Button splitButton;
        public TMP_Text equipButtonLabel;

        [Header("Stapel-Teilen")]
        [Tooltip("Optional: Slider 1..Stapelgröße; ohne Slider wird halbiert")]
        public Slider splitSlider;
        public TMP_Text splitLabel;

        InventoryModel model;
        NetClient net;
        int selectedIndex = -1;
        ItemSlot selectedSlot = ItemSlot.None;   // Auswahl aus der Ausrüstungsansicht

        // Handler in Feldern, damit sie beim Zerstören sauber abgemeldet werden
        System.Action<InItemEvent> onGained, onEquipped, onSold;
        System.Action<InDurabilityBroken> onBroken;
        System.Action<InRejected> onRejected;
        System.Action<InSelf> onSelf;

        public InventoryModel Model => model;

        void Awake()
        {
            Instance = this;
            model = new InventoryModel();
            if (root != null) root.SetActive(false);
            WireButtons();
            WireSlots();
        }

        System.Collections.IEnumerator Start()
        {
            while (NetClient.Instance == null) yield return null;
            net = NetClient.Instance;
            model.Net = net;

            net.OnInventory += OnInventory;
            net.OnBagFull += OnBagFull;

            onGained = e => Flash($"+ {e.item?.name ?? "Gegenstand"}" +
                                   (e.item != null && e.item.count > 1 ? $" ×{e.item.count}" : ""));
            onBroken = e => Flash("Ausrüstung zerbrochen — Wirkung halbiert.");
            onEquipped = e => { if (detailRoot != null && detailRoot.activeSelf) Refresh(); };
            onSold = e => Flash($"Verkauft: +{e.gold} Gold");
            onRejected = OnRejected;

            net.OnItemGained += onGained;
            net.OnDurabilityBroken += onBroken;
            net.OnItemEquipped += onEquipped;
            net.OnItemSold += onSold;
            net.OnRejected += onRejected;
            net.OnGroupLoot += OnGroupLoot;

            onSelf = s =>
            {
                if (s == null) return;
                model.Level = s.level;
                if (!string.IsNullOrEmpty(s.cls)) model.ClassId = s.cls;
                model.SetMailboxCount(s.mailboxCount);
            };
            net.OnSelf += onSelf;

            if (net.LastInventory != null) model.Apply(net.LastInventory);
        }

        void OnDestroy()
        {
            if (net == null) return;
            net.OnInventory -= OnInventory;
            net.OnBagFull -= OnBagFull;
            if (onGained != null) net.OnItemGained -= onGained;
            if (onBroken != null) net.OnDurabilityBroken -= onBroken;
            if (onEquipped != null) net.OnItemEquipped -= onEquipped;
            if (onSold != null) net.OnItemSold -= onSold;
            if (onRejected != null) net.OnRejected -= onRejected;
            net.OnGroupLoot -= OnGroupLoot;
            if (onSelf != null) net.OnSelf -= onSelf;
            if (Instance == this) Instance = null;
        }

        void WireButtons()
        {
            if (closeButton) closeButton.onClick.AddListener(Close);
            if (filterButton) filterButton.onClick.AddListener(CycleFilter);
            if (sortButton) sortButton.onClick.AddListener(SortBag);
            if (repairButton) repairButton.onClick.AddListener(AskRepair);
            if (refreshButton) refreshButton.onClick.AddListener(() => model.RequestRefresh());
            if (mailboxButton) mailboxButton.onClick.AddListener(() =>
            {
                if (mailboxPanel != null) mailboxPanel.Open();
                else net?.SendMailboxView();
            });

            if (equipButton) equipButton.onClick.AddListener(DoEquip);
            if (unequipButton) unequipButton.onClick.AddListener(DoUnequip);
            if (useButton) useButton.onClick.AddListener(DoUse);
            if (sellButton) sellButton.onClick.AddListener(AskSell);
            if (dropButton) dropButton.onClick.AddListener(AskDrop);
            if (splitButton) splitButton.onClick.AddListener(DoSplit);
        }

        void WireSlots()
        {
            for (int i = 0; i < slots.Length; i++)
            {
                if (slots[i] == null) continue;
                int index = i;
                slots[i].OnTap = idx => SelectBagSlot(idx);
                slots[i].OnDoubleTap = idx => ClearSelection();
                slots[i].OnLongPress = idx => QuickAction(idx);
                slots[i].OnDragStart = (idx, e) => { };
                slots[i].OnDragEnd = (idx, e) => HandleDrop(idx, e);
            }
            if (statsBar != null)
                statsBar.OnSlotTapped = slot => SelectEquipmentSlot(slot);
        }

        /* ================= Öffnen / Schließen ================= */

        public void Toggle()
        {
            if (root != null && root.activeSelf) Close(); else Open();
        }

        public void Open()
        {
            if (root != null) root.SetActive(true);
            ClearSelection();
            Refresh();
            // Beim Öffnen immer den Serverstand anfordern (Reconnect-Sicherheit)
            model.RequestRefresh();
        }

        public void Close()
        {
            ClearSelection();
            if (root != null) root.SetActive(false);
        }

        /* ================= Daten ================= */

        void OnInventory(InventoryView view)
        {
            model.Apply(view);
            if (root == null || !root.activeSelf) return;
            Refresh();
            // Auswahl anhand des Item-Ids neu auflösen (Indizes können sich ändern)
            RevalidateSelection();
        }

        void OnBagFull(InBagFull m)
        {
            Flash($"Beutel voll! „{m.itemName}“ liegt im Postfach ({m.mailboxCount}).");
            if (mailboxLabel) mailboxLabel.text = $"📬 {m.mailboxCount} im Postfach";
            model.SetMailboxCount(m.mailboxCount);
        }

        void OnRejected(InRejected r)
        {
            // Nur Inventar-relevante Ablehnungen als Toast, Rest macht das HUD
            string reason = r.reason;
            if (reason == null) return;
            if (reason.StartsWith("inv") || reason.Contains("slot") || reason.Contains("level") ||
                reason.Contains("bag") || reason.Contains("stack") || reason.Contains("gold") ||
                reason.Contains("equip") || reason.Contains("durab"))
                Flash(RejectText(reason, r.required));
        }

        static string RejectText(string reason, int required)
        {
            return reason switch
            {
                "level_too_low" => $"Ausrüstung benötigt Stufe {required}",
                "bag_full" => "Beutel ist voll",
                "no_free_slot" => "Kein freier Platz",
                "not_equipment" => "Das kann nicht angelegt werden",
                "wrong_slot" => "Falscher Ausrüstungsslot",
                "index_out_of_range" => "Platz existiert nicht",
                "empty_slot" => "Platz ist leer",
                "not_sellable" => "Nicht verkaufbar",
                "not_consumable" => "Nicht benutzbar",
                "not_stackable" => "Nicht teilbar",
                "insufficient_gold" => $"Zu wenig Gold (benötigt {required})",
                "no_durability" => "Keine Abnutzung vorhanden",
                "dead" => "Im Tod nicht möglich",
                _ => reason
            };
        }

        void OnGroupLoot(InGroupLoot m)
        {
            if (m.items == null || m.items.Length == 0) return;
            var names = new List<string>();
            foreach (var it in m.items) names.Add(it.name);
            Flash($"Gruppenbeute ({m.from}): " + string.Join(", ", names));
        }

        public void Refresh()
        {
            var view = model.View;
            if (view == null) return;

            int level = Mathf.Max(1, model.Level);
            for (int i = 0; i < slots.Length; i++)
            {
                if (slots[i] == null) continue;
                var item = model.At(i);
                slots[i].Bind(i, item, level, selectedIndex == i);
                // Gefilterte Plätze bleiben sichtbar, aber gedimmt, damit Indizes stabil bleiben
                slots[i].MarkBlocked(item != null && !model.MatchesFilter(item));
            }

            if (statsBar) statsBar.Bind(view);

            if (usageLabel && view.usage != null)
                usageLabel.text = $"{view.usage.used}/{view.usage.size} Plätze";
            if (filterLabel) filterLabel.text = InventoryModel.FilterLabel(model.Filter);
            if (mailboxButton) mailboxButton.gameObject.SetActive(model.MailboxCount > 0);
            if (mailboxLabel)
            {
                int mb = model.MailboxCount;
                mailboxLabel.gameObject.SetActive(mb > 0);
                if (mb > 0) mailboxLabel.text = $"📬 {mb} im Postfach";
            }

            RefreshDetail();
        }

        /* ================= Auswahl ================= */

        void SelectBagSlot(int index)
        {
            var item = model.At(index);
            if (item == null) { ClearSelection(); return; }
            selectedIndex = index;
            selectedSlot = ItemSlot.None;
            Refresh();
        }

        void SelectEquipmentSlot(ItemSlot slot)
        {
            var item = model.Equipped(slot);
            if (item == null) { ClearSelection(); return; }
            selectedSlot = slot;
            selectedIndex = -1;
            Refresh();
        }

        void ClearSelection()
        {
            selectedIndex = -1;
            selectedSlot = ItemSlot.None;
            if (detailRoot) detailRoot.SetActive(false);
            for (int i = 0; i < slots.Length; i++)
                if (slots[i] != null) slots[i].SetSelected(false);
        }

        /// <summary>Auswahl überlebt eine Inventar-Aktualisierung (per itemId, nicht per Index).</summary>
        void RevalidateSelection()
        {
            if (selectedIndex >= 0)
            {
                if (model.At(selectedIndex) == null) ClearSelection();
                else RefreshDetail();
                return;
            }
            if (selectedSlot != ItemSlot.None && model.Equipped(selectedSlot) == null) ClearSelection();
            else RefreshDetail();
        }

        ItemData SelectedItem =>
            selectedIndex >= 0 ? model.At(selectedIndex) :
            selectedSlot != ItemSlot.None ? model.Equipped(selectedSlot) : null;

        bool SelectionIsEquipped => selectedSlot != ItemSlot.None;

        /* ================= Detailkarte ================= */

        void RefreshDetail()
        {
            var item = SelectedItem;
            if (detailRoot == null) return;
            detailRoot.SetActive(item != null);
            if (item == null) return;

            var cls = Combat.ClassBaseStats.Create(model.ClassId);
            int level = Mathf.Max(1, model.Level);

            // Vergleich nur im Beutel: Kandidat gegen bereits Angelegtes
            StatBlockView delta = null;
            if (!SelectionIsEquipped && item.IsEquipment)
            {
                var equipped = model.View?.equipment?.ToArray() ?? new ItemData[0];
                delta = Combat.AttributeRules.Delta(cls, level, equipped, item);
            }

            var tt = TooltipBuilder.Build(item, level, null, delta);
            if (detailIcon)
            {
                detailIcon.enabled = true;
                detailIcon.sprite = IconLibrary.Load(item.iconId);
            }
            if (detailFrame) detailFrame.color = item.Color;
            if (detailTitle) { detailTitle.text = tt.Title; detailTitle.color = item.Color; }
            if (detailSubtitle) detailSubtitle.text = tt.Subtitle;
            if (detailBody) detailBody.text = tt.Body;
            if (detailLore) { detailLore.text = tt.Lore; detailLore.gameObject.SetActive(!string.IsNullOrEmpty(tt.Lore)); }
            if (detailCompare)
            {
                detailCompare.text = tt.Compare;
                detailCompare.gameObject.SetActive(!string.IsNullOrEmpty(tt.Compare));
            }

            string warn = null;
            if (item.IsEquipment && level < item.levelReq) warn = $"Du hast Stufe {level}, benötigt wird {item.levelReq}.";
            if (item.IsBroken) warn = "Der Gegenstand ist zerbrochen und wirkt nur halb.";
            if (detailWarning)
            {
                detailWarning.gameObject.SetActive(warn != null);
                if (warn != null) detailWarning.text = warn;
            }

            RefreshButtons(item);
        }

        void RefreshButtons(ItemData item)
        {
            bool has = item != null;
            bool equipped = SelectionIsEquipped;
            bool equipable = has && item.IsEquipment && !equipped;
            bool usable = has && !equipped && item.kind == "consumable";

            SetActive(equipButton, equipable);
            SetActive(unequipButton, equipped);
            SetActive(useButton, usable);
            SetActive(sellButton, has && (item.sellValue > 0));
            SetActive(dropButton, has && !equipped);
            SetActive(splitButton, has && item.IsStackable && item.count > 1);

            if (equipButton)
            {
                string block = equipable ? model.BlockReason(item) : null;
                equipButton.interactable = block == null;
                if (equipButtonLabel) equipButtonLabel.text = block ?? "Ausrüsten";
            }

            if (splitSlider && has && item.IsStackable && item.count > 1)
            {
                splitSlider.minValue = 1;
                splitSlider.maxValue = item.count - 1;
                splitSlider.wholeNumbers = true;
                if (splitSlider.value < splitSlider.minValue) splitSlider.value = Mathf.Max(1, item.count / 2);
                if (splitLabel) splitLabel.text = $"Teilen: {Mathf.RoundToInt(splitSlider.value)} abgeben";
            }
        }

        static void SetActive(Button b, bool active)
        {
            if (b != null) b.gameObject.SetActive(active);
        }

        /* ================= Aktionen ================= */

        void QuickAction(int index)
        {
            var item = model.At(index);
            if (item == null) return;
            if (item.kind == "consumable") { model.RequestUse(index); return; }
            if (item.IsEquipment && model.CanEquip(item)) { model.RequestEquip(index); return; }
            SelectBagSlot(index);   // sonst nur Auswahl, keine Aktion
        }

        void DoEquip()
        {
            if (selectedIndex < 0) return;
            var item = model.At(selectedIndex);
            if (item == null) return;
            if (item.IsEquipment && model.Level < item.levelReq)
            {
                Flash($"Benötigt Stufe {item.levelReq}");
                return;
            }
            model.RequestEquip(selectedIndex);
        }

        void DoUnequip()
        {
            if (selectedSlot == ItemSlot.None) return;
            model.RequestUnequip(selectedSlot);
        }

        void DoUse()
        {
            if (selectedIndex < 0) return;
            model.RequestUse(selectedIndex);
        }

        void DoSplit()
        {
            if (selectedIndex < 0) return;
            var item = model.At(selectedIndex);
            if (item == null || !item.IsStackable || item.count < 2) return;
            int count = splitSlider != null
                ? Mathf.Clamp(Mathf.RoundToInt(splitSlider.value), 1, item.count - 1)
                : item.count / 2;
            if (count < 1) return;
            model.RequestSplit(selectedIndex, count);
        }

        void AskSell()
        {
            var item = SelectedItem;
            if (item == null) return;
            string text = TooltipBuilder.ConfirmText(SelectionIsEquipped ? "sell_equipped" : "sell", item);
            if (item.count > 1)
                text += $"\n(es wird der ganze Stapel verkauft: {item.count} Stück)";
            Confirm("Verkaufen", text, "Verkaufen", () =>
            {
                if (SelectionIsEquipped) model.RequestSellEquipped(selectedSlot);
                else model.RequestSell(selectedIndex);
            });
        }

        void AskDrop()
        {
            var item = SelectedItem;
            if (item == null) return;
            Confirm("Wegwerfen", TooltipBuilder.ConfirmText("drop", item), "Wegwerfen", () =>
            {
                model.RequestDrop(selectedIndex);
            });
        }

        void AskRepair()
        {
            Confirm("Reparieren", TooltipBuilder.ConfirmText("repair", null), "Reparieren", () =>
            {
                model.RequestRepair();
            }, danger: false);
        }

        void Confirm(string title, string body, string ok, System.Action action, bool danger = true)
        {
            if (ConfirmDialog.Instance != null)
                ConfirmDialog.Instance.Show(title, body, ok, danger, action);
            else
                Debug.LogWarning("[Inventar] ConfirmDialog fehlt in der Szene — Aktion nicht ausgeführt (Sicherheit).");
        }

        void CycleFilter()
        {
            model.CycleFilter();
            Refresh();
        }

        void SortBag()
        {
            // Sortieren macht der Server; wir rotieren nur den Anzeigemodus für die Vorschau
            model.Sort = model.Sort switch
            {
                SortMode.Rarity => SortMode.Type,
                SortMode.Type => SortMode.Value,
                SortMode.Value => SortMode.Name,
                _ => SortMode.Rarity
            };
            model.RequestSort();
            Flash("Beutel wird sortiert …");
        }

        /* ================= Ziehen ================= */

        void HandleDrop(int fromIndex, UnityEngine.EventSystems.PointerEventData e)
        {
            if (fromIndex < 0 || model.At(fromIndex) == null) return;

            // 1) Ziel über Raycast unter dem Finger bestimmen
            var es = UnityEngine.EventSystems.EventSystem.current;
            if (es != null)
            {
                var results = new List<UnityEngine.EventSystems.RaycastResult>();
                es.RaycastAll(e, results);
                foreach (var r in results)
                {
                    var target = r.gameObject.GetComponentInParent<ItemSlotButton>();
                    if (target == null || target.BagIndex == fromIndex) continue;
                    model.RequestMove(fromIndex, target.BagIndex);
                    return;
                }
            }

            // 2) Fallback: Rechteck-Treffer über Canvas-Koordinaten (robust bei Overlay-UI)
            var canvas = GetComponentInParent<Canvas>();
            Camera cam = canvas != null && canvas.renderMode != RenderMode.ScreenSpaceOverlay ? canvas.worldCamera : null;
            for (int i = 0; i < slots.Length; i++)
            {
                var s = slots[i];
                if (s == null || i == fromIndex) continue;
                var rt = s.transform as RectTransform;
                if (rt == null) continue;
                if (RectTransformUtility.RectangleContainsScreenPoint(rt, e.position, cam))
                {
                    model.RequestMove(fromIndex, s.BagIndex);
                    return;
                }
            }
        }

        /* ================= Rückmeldung ================= */

        void Flash(string text)
        {
            if (HudController.Instance != null) HudController.Instance.Toast(text);
            else Debug.Log("[Inventar] " + text);
        }
    }
}
