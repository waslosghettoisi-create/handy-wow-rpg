// ============================================================================
// ETERNIA · GameBootstrap.cs
// Startpunkt der App: setzt Qualitätsprofil (30/60 FPS, zwei Stufen), sichert
// die Bildwiederholrate, verbindet den NetClient und lädt die Startzone.
// Bewusst klein gehalten: keine versteckte Logik, alles nachvollziehbar.
// ============================================================================
using System.Collections;
using UnityEngine;
using UnityEngine.SceneManagement;
using Eternia.Net;

namespace Eternia.Core
{
    public class GameBootstrap : MonoBehaviour
    {
        [Header("Server")]
        public string serverUrl = "ws://127.0.0.1:8080";
        [Tooltip("Name der Startzone-Szene")]
        public string startZoneScene = "Zone_Ashenfall";

        [Header("Performance")]
        [Tooltip("Profil für schwache Geräte (30 FPS)")]
        public QualityProfile lowProfile;
        [Tooltip("Profil für leistungsstarke Geräte (60 FPS)")]
        public QualityProfile highProfile;
        [Tooltip("Erzwingt 30 FPS auch auf starken Geräten (Akku/Thermik)")]
        public bool forceBatterySaver = false;

        void Awake()
        {
            QualitySettings.vSyncCount = 0;
            Screen.sleepTimeout = SleepTimeout.NeverSleep;

            int tier = DeviceTier.Detect();
            QualityProfile profile = (tier == 0 || forceBatterySaver) ? lowProfile : highProfile;
            if (profile != null)
            {
                profile.Apply();
                Debug.Log($"[Boot] Profil '{profile.displayName}', Ziel {profile.targetFrameRate} FPS");
            }
            else
            {
                // Kein Profil zugewiesen (z. B. frische Szene): sichere Voreinstellung
                Application.targetFrameRate = tier == 0 ? 30 : 60;
                Debug.LogWarning("[Boot] Kein QualityProfile zugewiesen – nutze Voreinstellung.");
            }

            // NetClient als persistenter Dienst
            if (NetClient.Instance == null)
            {
                var go = new GameObject("NetClient");
                var client = go.AddComponent<NetClient>();
                client.serverUrl = serverUrl;
            }
        }

        IEnumerator Start()
        {
            NetClient.Instance.Connect();
            yield return new WaitForSeconds(0.5f);
            // Zone wird von der Welt-Streaming-Schicht geladen (World/WorldStreamer).
            if (SceneManager.GetActiveScene().name == "Bootstrap" &&
                Application.CanStreamedLevelBeLoaded(startZoneScene))
            {
                yield return SceneManager.LoadSceneAsync(startZoneScene, LoadSceneMode.Additive);
            }
        }

        void OnApplicationPause(bool paused)
        {
            if (paused)
            {
                PlayerPrefs.Save();
                Debug.Log("[Boot] App im Hintergrund – Verbindung wird beim Zurückkehren neu aufgebaut.");
            }
        }
    }

    /// <summary>
    /// Sehr einfache Geräteklassifizierung. Für echte Geräte-Messwerte siehe
    /// docs/03_UMSETZUNGSSTAND.md (Messung auf Hardware steht aus).
    /// </summary>
    public static class DeviceTier
    {
        public static int Detect()
        {
            int mem = SystemInfo.systemMemorySize;     // MB
            int cores = SystemInfo.processorCount;
            bool high = mem >= 4096 && cores >= 6;
            return high ? 1 : 0;
        }
    }
}
