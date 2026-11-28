// ETERNIA · InventoryPanel.cs
// Zeigt Ausrüstung und Beutel. Aktionen gehen an den Server (equip).
using UnityEngine;
using UnityEngine.UI;
using TMPro;
using Eternia.Net;

namespace Eternia.UI
{
    public class InventoryPanel : MonoBehaviour
    {
        public static InventoryPanel Instance { get; private set; }

        [Header("Ausrüstung")]
        public TMP_Text weaponLabel, armorLabel, amuletLabel;
        [Header("Werte")]
        public TMP_Text damageLabel, armorStatLabel, critLabel, healthLabel, manaLabel;
        [Header("Beutel")]
        public Transform itemListRoot;
        public GameObject itemRowPrefab;

        InSnapshot lastSnapshot;

        void Awake() => Instance = this;

        void Start()
        {
            var net = NetClient.Instance;
            if (net != null) net.OnSnapshot += snap => { lastSnapshot = snap; if (gameObject.activeSelf) Refresh(); };
        }

        public void Refresh()
        {
            // ⚠️ NOCH NICHT FERTIG (bewusst markiert, keine Fake-Anzeige):
            // Der Server liefert Ausrüstung/Beutel bereits in der "self"-Nachricht
            // (siehe server/src/zone.js: selfView). Was fehlt, ist das C#-DTO für
            // Items und die Zeilen-Erzeugung. Bis dahin zeigt das Panel klar
            // "nicht geladen" statt erfundener Werte.
            if (weaponLabel) weaponLabel.text = "(Item-DTO folgt)";
            if (armorLabel) armorLabel.text = "(Item-DTO folgt)";
            if (amuletLabel) amuletLabel.text = "(Item-DTO folgt)";
        }
    }
}
