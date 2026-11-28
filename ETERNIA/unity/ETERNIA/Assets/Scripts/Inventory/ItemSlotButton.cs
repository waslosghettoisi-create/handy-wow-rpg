// ============================================================================
// ETERNIA · ItemSlotButton.cs
// Ein Platz im 48er-Beutelraster.
//
// Touch-Bedienung (Handy, ohne Hover):
//   • kurz tippen            → auswählen (Detailkarte + Aktionsknöpfe öffnen)
//   • lang drücken (0,45 s)  → Schnellaktion: Ausrüsten / Benutzen
//   • doppelt tippen         → Detailkarte schließen (Sicherheit gegen Fehltipps)
//   • Ziehen (Drag)          → Platz tauschen (Move), ausgelöst vom GridController
//
// Es wird NIE lokal ein Item verändert: jeder Tipp erzeugt eine Server-Anfrage.
// ============================================================================
using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.UI;
using TMPro;
using Eternia.Data;

namespace Eternia.Inventory
{
    public class ItemSlotButton : MonoBehaviour, IPointerClickHandler, IPointerDownHandler,
                                  IPointerUpHandler, IBeginDragHandler, IDragHandler, IEndDragHandler
    {
        public const float LongPressSeconds = 0.45f;

        [Header("Referenzen")]
        public Image background;
        public Image icon;
        public Image rarityFrame;
        public TMP_Text countLabel;
        public TMP_Text levelWarning;
        public GameObject selectedMark;
        public GameObject brokenBadge;
        public Image durabilityFill;

        [Header("Farben")]
        public Color emptyColor = new Color(1f, 1f, 1f, 0.06f);
        public Color selectedColor = new Color(1f, 1f, 1f, 0.22f);
        public Color blockedColor = new Color(0.55f, 0.2f, 0.2f, 0.5f);

        public int BagIndex { get; private set; } = -1;
        public ItemData Item { get; private set; }

        public System.Action<int> OnTap;
        public System.Action<int> OnDoubleTap;
        public System.Action<int> OnLongPress;
        public System.Action<int, PointerEventData> OnDragStart;
        public System.Action<int, PointerEventData> OnDragging;
        public System.Action<int, PointerEventData> OnDragEnd;

        bool pointerDown;
        float downTime;
        bool longPressFired;
        bool dragging;
        float lastTapTime = -1f;
        bool selected;
        int level;

        void Update()
        {
            if (!pointerDown || longPressFired) return;
            if (Time.unscaledTime - downTime >= LongPressSeconds && Item != null)
            {
                longPressFired = true;
                OnLongPress?.Invoke(BagIndex);
            }
        }

        public void Bind(int index, ItemData item, int playerLevel, bool isSelected)
        {
            BagIndex = index;
            Item = item;
            level = playerLevel;
            selected = isSelected;

            if (background) background.color = isSelected ? selectedColor : emptyColor;

            bool has = item != null;
            if (icon)
            {
                icon.enabled = has;
                icon.sprite = has ? IconLibrary.Load(item.iconId) : null;
            }
            if (rarityFrame)
            {
                rarityFrame.enabled = has;
                if (has) rarityFrame.color = item.Color;
            }
            if (countLabel)
            {
                countLabel.gameObject.SetActive(has && item.count > 1);
                if (has && item.count > 1) countLabel.text = item.count.ToString();
            }
            if (levelWarning)
                levelWarning.gameObject.SetActive(has && item.IsEquipment && playerLevel < item.levelReq);
            if (brokenBadge) brokenBadge.SetActive(has && item.IsBroken);
            if (durabilityFill)
            {
                bool showDur = has && item.maxDurability > 0;
                durabilityFill.transform.parent.gameObject.SetActive(showDur);
                if (showDur) durabilityFill.fillAmount = Mathf.Clamp01((float)item.durability / item.maxDurability);
            }
        }

        public void SetSelected(bool value)
        {
            selected = value;
            if (selectedMark) selectedMark.SetActive(value);
            if (background && Item == null) background.color = emptyColor;
            else if (background) background.color = value ? selectedColor : new Color(1f, 1f, 1f, 0.1f);
        }

        public void MarkBlocked(bool blocked)
        {
            if (background == null || selected) return;
            background.color = blocked ? blockedColor : (Item == null ? emptyColor : new Color(1f, 1f, 1f, 0.1f));
        }

        // ---------- Touch ----------

        public void OnPointerDown(PointerEventData e)
        {
            pointerDown = true;
            downTime = Time.unscaledTime;
            longPressFired = false;
            dragging = false;
        }

        public void OnPointerUp(PointerEventData e)
        {
            pointerDown = false;
        }

        public void OnPointerClick(PointerEventData e)
        {
            if (longPressFired) return;
            float now = Time.unscaledTime;
            if (lastTapTime > 0 && now - lastTapTime < 0.3f)
            {
                lastTapTime = -1f;
                OnDoubleTap?.Invoke(BagIndex);
                return;
            }
            lastTapTime = now;
            OnTap?.Invoke(BagIndex);
        }

        public void OnBeginDrag(PointerEventData e)
        {
            if (Item == null) return;
            dragging = true;
            longPressFired = true;   // kein Langdruck, während gezogen wird
            OnDragStart?.Invoke(BagIndex, e);
        }

        public void OnDrag(PointerEventData e)
        {
            if (!dragging) return;
            OnDragging?.Invoke(BagIndex, e);
        }

        public void OnEndDrag(PointerEventData e)
        {
            if (!dragging) return;
            dragging = false;
            OnDragEnd?.Invoke(BagIndex, e);
        }
    }
}
