// ETERNIA · Tag-/Nacht-Zyklus. Steuert Sonnenstand, Lichtfarbe und Nebel.
// PLACEHOLDER-Lichtwerte: echte Atmosphäre pro Region kommt mit den Assets.
using UnityEngine;

namespace Eternia.World
{
    public class DayNightCycle : MonoBehaviour
    {
        public Light sun;
        [Tooltip("Volle Umdrehung in Sekunden (Standard: 20 Minuten)")]
        public float dayLengthSeconds = 1200f;
        [Range(0f, 1f)] public float startTimeOfDay = 0.35f;

        public Gradient sunColorOverDay;
        public AnimationCurve sunIntensityOverDay = AnimationCurve.EaseInOut(0f, 0f, 1f, 1f);
        public Gradient ambientOverDay;

        float time01;

        void Start() => time01 = startTimeOfDay;

        void Update()
        {
            time01 = Mathf.Repeat(time01 + Time.deltaTime / dayLengthSeconds, 1f);
            float angle = time01 * 360f - 90f;
            if (sun)
            {
                sun.transform.rotation = Quaternion.Euler(angle, 35f, 0f);
                sun.intensity = Mathf.Max(0f, Mathf.Sin(time01 * Mathf.PI * 2f - Mathf.PI * 0.5f)) * 1.4f;
                if (sunColorOverDay != null) sun.color = sunColorOverDay.Evaluate(time01);
            }
            if (ambientOverDay != null) RenderSettings.ambientLight = ambientOverDay.Evaluate(time01);
        }
    }
}
