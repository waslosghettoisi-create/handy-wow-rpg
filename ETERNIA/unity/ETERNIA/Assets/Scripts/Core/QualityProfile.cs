// ============================================================================
// ETERNIA · QualityProfile.cs
// Zwei Grafikprofile für Mobilgeräte (Auftrag Kap. 18: 30-FPS- und 60-FPS-Modus).
// Die Werte in Assets/Settings/Quality_Low.asset und Quality_High.asset werden
// beim Start von GameBootstrap/DeviceTier angewendet.
//
// WICHTIG: Die Zahlen sind Erfahrungswerte, KEINE Messungen auf Hardware.
// Messwerte auf echten Geräten (Thermik, Akku, FPS-Verlauf) stehen aus.
// ============================================================================
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

namespace Eternia.Core
{
    [CreateAssetMenu(menuName = "Eternia/Quality Profile", fileName = "Quality_New")]
    public class QualityProfile : ScriptableObject
    {
        public string displayName = "Hoch";
        public int targetFrameRate = 60;
        [Range(0.5f, 1f)] public float renderScale = 1f;
        public bool shadows = true;
        [Range(128, 2048)] public int shadowResolution = 1024;
        public float shadowDistance = 45f;
        public int textureQuality = 0;          // 0 = voll, 1 = halb, 2 = viertel
        public bool anisotropicFiltering = true;
        public float lodBias = 1.2f;
        public int particleBudget = 500;
        public MsaaQuality antiAliasing = MsaaQuality.Disabled;
        public int maxVisibleEnemies = 40;

        /// <summary>Wendet das Profil auf Renderer/URP an. Läuft nur im Gerät, nicht im Editor-Playmode-Warnfall.</summary>
        public void Apply()
        {
            Application.targetFrameRate = targetFrameRate;
            QualitySettings.shadows = shadows ? ShadowQuality.All : ShadowQuality.Disable;
            QualitySettings.shadowResolution = shadowResolution >= 1024 ? ShadowResolution.High : ShadowResolution.Low;
            QualitySettings.shadowDistance = shadowDistance;
            QualitySettings.globalTextureMipmapLimit = textureQuality;
            QualitySettings.anisotropicFiltering = anisotropicFiltering ? AnisotropicFiltering.Enable : AnisotropicFiltering.Disable;
            QualitySettings.lodBias = lodBias;

            var urp = GraphicsSettings.currentRenderPipeline as UniversalRenderPipelineAsset;
            if (urp != null)
            {
                urp.renderScale = renderScale;
                urp.msaaSampleCount = (int)antiAliasing;
            }
        }
    }
}
