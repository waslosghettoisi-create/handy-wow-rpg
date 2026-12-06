// ============================================================================
// ETERNIA · TalentTreePanel.cs
//
// Talentbaum-Oberfläche für Handys:
//   • Drei Spec-Spalten mit Rolle (Schaden/Tank/Heilung) und Punkteanzeige
//   • Talentreiter mit Rang (0/5), Sperre durch Tier-Barriere, Aktiv-Markierung
//   • Kopfzeile: freie Punkte, verteilte Punkte, Umskillkosten
//   • Spezialisierung wählen (bestimmt die aktive Fähigkeit auf Slot 3)
//   • Umskillen mit Bestätigung (kostet Gold)
//
// SERVER-AUTORITÄT: Jeder Klick sendet nur eine Absicht an den Server. Die
// Anzeige wird ausschließlich aus der Serverantwort (TalentView) aufgebaut.
// Ist der Server nicht erreichbar, passiert nichts — es gibt keine
// "optimistische" lokale Verbuchung.
// ============================================================================
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UI;
using TMPro;
using Eternia.Net;
using Eternia.Talents;

namespace Eternia.UI
{
    public class TalentTreePanel : MonoBehaviour
    {
        public static TalentTreePanel Instance { get; private set; }

        [Header("Panel")]
        public GameObject root;
        public Button closeButton;
        public TMP_Text titleLabel;

        [Header("Kopfzeile")]
        public TMP_Text pointsLabel;
        public TMP_Text specLabel;
        public TMP_Text bonusLabel;
        public Button respecButton;
        public TMP_Text respecLabel;

        [Header("Spec-Spalten")]
        [Tooltip("Drei SpecKarte-Views in Lesereihenfolge")]
        public TalentSpecView[] specColumns = new TalentSpecView[3];

        [Header("Aktive Fähigkeiten")]
        public Transform activeRoot;
        public GameObject activeRowPrefab;

        [Header("Meldungen")]
        public TMP_Text hintLabel;
        public ConfirmDialog confirmDialog;

        TalentView view;

        void Awake()
        {
            if (Instance != null && Instance != this) { Destroy(gameObject); return; }
            Instance = this;
        }

        void OnEnable()
        {
            TalentModel.Changed += Redraw;
            if (NetClient.Instance != null)
                NetClient.Instance.OnTalents += OnTalents;
            if (root != null) root.SetActive(true);
            RequestView();
        }

        void OnDisable()
        {
            TalentModel.Changed -= Redraw;
            if (NetClient.Instance != null)
                NetClient.Instance.OnTalents -= OnTalents;
        }

        public void Toggle()
        {
            if (root == null) return;
            bool show = !root.activeSelf;
            root.SetActive(show);
            if (show) RequestView();
        }

        public void RequestView()
        {
            if (NetClient.Instance == null) return;
            NetClient.Instance.SendTalentView();
            ShowHint("Lade Talentansicht …");
        }

        void OnTalents(TalentView incoming)
        {
            if (incoming == null) return;
            view = incoming;
            TalentModel.Apply(incoming);
            ShowHint(string.Empty);
        }

        void Redraw(TalentView v)
        {
            if (v != null) view = v;
            if (view == null) return;

            if (titleLabel != null) titleLabel.text = "Talente · Stufe " + view.level;
            if (pointsLabel != null)
                pointsLabel.text = view.pointsFree + " frei · " + view.pointsSpent + "/" + view.pointsTotal + " verteilt";
            if (specLabel != null)
            {
                var spec = view.SpecOf(view.activeSpec);
                specLabel.text = spec != null ? spec.icon + " " + spec.name + " (" + spec.role + ")" : "Keine Spezialisierung";
            }
            if (bonusLabel != null) bonusLabel.text = view.bonuses != null ? view.bonuses.Describe() : string.Empty;
            if (respecLabel != null) respecLabel.text = "Umskillen (" + view.respecCost + " Gold)";
            if (respecButton != null) respecButton.interactable = view.pointsSpent > 0;

            var specs = view.specs ?? new TalentSpec[0];
            for (int i = 0; i < specColumns.Length; i++)
            {
                if (specColumns[i] == null) continue;
                var spec = i < specs.Length ? specs[i] : null;
                specColumns[i].Bind(spec, view, OnLearn, OnChooseSpec);
            }

            BuildActives();
        }

        void BuildActives()
        {
            if (activeRoot == null || activeRowPrefab == null) return;
            for (int i = activeRoot.childCount - 1; i >= 0; i--) Destroy(activeRoot.GetChild(i).gameObject);
            var actives = view?.actives ?? new TalentActive[0];
            if (actives.Length == 0)
            {
                var go = Instantiate(activeRowPrefab, activeRoot);
                var label = go.GetComponentInChildren<TMP_Text>();
                if (label != null) label.text = "Noch keine aktive Talentfähigkeit (Tier 3 + Spezialisierung wählen).";
                return;
            }
            foreach (var a in actives)
            {
                var go = Instantiate(activeRowPrefab, activeRoot);
                var label = go.GetComponentInChildren<TMP_Text>();
                if (label != null) label.text = a.icon + " " + a.name + " · " + a.cost + " MP · " + a.cd + " s";
            }
        }

        void OnLearn(string talentId)
        {
            if (string.IsNullOrEmpty(talentId)) return;
            if (NetClient.Instance == null) { ShowHint("Nicht verbunden."); return; }
            NetClient.Instance.SendTalentLearn(talentId);
            ShowHint("Talent wird geprüft …");
        }

        void OnChooseSpec(string specId)
        {
            if (string.IsNullOrEmpty(specId)) return;
            if (NetClient.Instance == null) { ShowHint("Nicht verbunden."); return; }
            NetClient.Instance.SendTalentSpec(specId);
            ShowHint("Spezialisierung wird gesetzt …");
        }

        public void OnRespecClicked()
        {
            if (view == null || view.pointsSpent <= 0) return;
            if (confirmDialog != null)
            {
                confirmDialog.Show(
                    "Talente zurücksetzen?",
                    "Das kostet " + view.respecCost + " Gold und setzt alle Ränge zurück.",
                    "Zurücksetzen",
                    () => { NetClient.Instance?.SendTalentReset(); ShowHint("Talente werden zurückgesetzt …"); });
            }
            else
            {
                NetClient.Instance?.SendTalentReset();
            }
        }

        void ShowHint(string text)
        {
            if (hintLabel != null) hintLabel.text = text;
        }
    }
}
