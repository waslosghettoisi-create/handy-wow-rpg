// ============================================================================
// ETERNIA · InventoryModel.cs
// Clientseitiger Zustand des Inventars: hält NUR die Serverdaten und leitet
// Anzeige-Reihenfolgen ab (Filter/Sortierung sind reine Sichtbarkeitslogik).
//
// Server-Autorität: Dieses Model verändert NIE einen Gegenstand. Jede Aktion
// geht als Nachricht an den Server; der Server antwortet mit einer neuen
// Inventarsicht ("inventory") und die wird hier übernommen.
// ============================================================================
using System;
using System.Collections.Generic;
using System.Linq;
using Eternia.Data;

namespace Eternia.Inventory
{
    public enum BagFilter { All, Equipment, Consumable, Material }

    public enum SortMode { Rarity, Type, Value, Name }

    public class InventoryModel
    {
        public const int SlotCount = 48;

        public InventoryView View { get; private set; }
        public BagFilter Filter { get; private set; } = BagFilter.All;
        public SortMode Sort { get; set; } = SortMode.Rarity;

        public event Action Changed;

        public string ClassId { get; set; } = "warrior";
        public int Level { get; set; } = 1;

        public IEnumerable<ItemData> AllItems => View?.bag?.Where(i => i != null) ?? Enumerable.Empty<ItemData>();

        public void Apply(InventoryView view)
        {
            if (view == null) return;
            View = view;
            if (view.bagSize > 0 && view.bagSize != SlotCount)
                UnityEngine.Debug.LogWarning($"[Inventar] Server meldet {view.bagSize} Plätze, Client erwartet {SlotCount}.");
            Changed?.Invoke();
        }

        public ItemData At(int index)
        {
            if (View?.bag == null || index < 0 || index >= View.bag.Length) return null;
            return View.bag[index];
        }

        public ItemData Equipped(ItemSlot slot) => View?.EquipmentBySlot(slot);

        public void SetFilter(BagFilter f)
        {
            if (Filter == f) return;
            Filter = f;
            Changed?.Invoke();
        }

        public void CycleFilter()
        {
            var next = (BagFilter)(((int)Filter + 1) % Enum.GetValues(typeof(BagFilter)).Length);
            SetFilter(next);
        }

        public static string FilterLabel(BagFilter f) => f switch
        {
            BagFilter.Equipment => "Ausrüstung",
            BagFilter.Consumable => "Verbrauch",
            BagFilter.Material => "Material",
            _ => "Alles"
        };

        public bool MatchesFilter(ItemData item)
        {
            if (item == null) return false;
            if (Filter == BagFilter.All) return true;
            return Filter switch
            {
                BagFilter.Equipment => item.kind == "equipment",
                BagFilter.Consumable => item.kind == "consumable",
                BagFilter.Material => item.kind == "material",
                _ => true
            };
        }

        /// <summary>
        /// Sichtbare Plätze inklusive leerer Slots — die UI zeigt immer das 48er-Raster.
        /// Gefilterte Items behalten ihren echten Index (kein Umnummerieren!).
        /// </summary>
        public List<int> VisibleIndices()
        {
            var list = new List<int>();
            if (View?.bag == null) return list;
            for (int i = 0; i < View.bag.Length; i++)
            {
                var it = View.bag[i];
                if (it == null || MatchesFilter(it)) list.Add(i);
            }
            return list;
        }

        public bool IsIndexVisible(int index) => MatchesFilter(At(index));

        /// <summary>
        /// "Sortieren" ist eine Server-Aktion (inv_sort) — der Client schlägt nur vor.
        /// Hier wird ausschließlich die Vorschau-Reihenfolge einer Liste bestimmt.
        /// </summary>
        public static List<ItemData> Sorted(IEnumerable<ItemData> items, SortMode mode)
        {
            var list = items.Where(i => i != null).ToList();
            switch (mode)
            {
                case SortMode.Rarity:
                    list.Sort((a, b) =>
                    {
                        int c = ((int)b.RarityEnum).CompareTo((int)a.RarityEnum);
                        return c != 0 ? c : b.Score.CompareTo(a.Score);
                    });
                    break;
                case SortMode.Type:
                    list.Sort((a, b) =>
                    {
                        int c = string.CompareOrdinal(a.kind, b.kind);
                        return c != 0 ? c : string.CompareOrdinal(a.slot, b.slot);
                    });
                    break;
                case SortMode.Value:
                    list.Sort((a, b) => b.sellValue.CompareTo(a.sellValue));
                    break;
                case SortMode.Name:
                    list.Sort((a, b) => string.CompareOrdinal(a.name, b.name));
                    break;
            }
            return list;
        }

        // ---------- Aktionen: ausschließlich Server-Aufträge ----------

        public Net.NetClient Net { get; set; }

        public void RequestEquip(int bagIndex) => Net?.SendInvEquip(bagIndex);
        public void RequestUnequip(ItemSlot slot) => Net?.SendInvUnequip(ItemData.SlotToString(slot));
        public void RequestMove(int from, int to) => Net?.SendInvMove(from, to);
        public void RequestSplit(int index, int count) => Net?.SendInvSplit(index, count);
        public void RequestDrop(int index) => Net?.SendInvDrop(index);
        public void RequestSell(int index) => Net?.SendInvSell(index);
        public void RequestSellEquipped(ItemSlot slot) => Net?.SendInvSellEquipped(ItemData.SlotToString(slot));
        public void RequestUse(int index) => Net?.SendInvUse(index);
        public void RequestSort() => Net?.SendInvSort();
        public void RequestFilter(string filter) => Net?.SendInvFilter(filter);
        public void RequestRepair() => Net?.SendInvRepair();
        public void RequestRefresh() => Net?.SendInvRefresh();

        public bool CanEquip(ItemData item) => item != null && item.IsEquipment && Level >= item.levelReq;

        /// <summary>Warum eine Aktion gesperrt ist (für ausgegraute Buttons).</summary>
        public string BlockReason(ItemData item)
        {
            if (item == null) return "Leerer Platz";
            if (!item.IsEquipment) return "Kein Ausrüstungsgegenstand";
            if (Level < item.levelReq) return $"Benötigt Stufe {item.levelReq}";
            return null;
        }

        public bool HasFreeSlot => View?.usage != null && View.usage.free > 0;

        public int MailboxCount { get; private set; }
        public void SetMailboxCount(int n) { if (n == MailboxCount) return; MailboxCount = n; Changed?.Invoke(); }
    }
}
