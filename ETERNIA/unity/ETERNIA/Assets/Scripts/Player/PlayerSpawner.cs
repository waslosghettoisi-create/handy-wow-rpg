// ETERNIA · PlayerSpawner.cs
// Erzeugt den Spieler aus der Server-Antwort "entered_world" und verbindet
// Motor/Input/HUD. Keine Werte werden lokal initialisiert – alles kommt vom Server.
using UnityEngine;
using Eternia.Net;

namespace Eternia.Player
{
    public class PlayerSpawner : MonoBehaviour
    {
        public GameObject[] classPrefabs;   // Index 0=warrior 1=mage 2=rogue
        public Camera thirdPersonCamera;    // Cinemachine-Follow-Rig (Default)
        public Camera isometricCamera;      // Cinemachine-Isometric-Rig (Diablo-Stil)
        public bool startIsometric = true;

        void Start()
        {
            var net = NetClient.Instance;
            if (net == null) { Debug.LogWarning("[Spawn] kein NetClient"); return; }
            net.OnEnteredWorld += Spawn;
        }

        void Spawn(InEnteredWorld world)
        {
            if (FindFirstObjectByType<PlayerMotor>() != null) return;    // nur einmal

            int index = world.you.cls switch { "warrior" => 0, "mage" => 1, "rogue" => 2, _ => 0 };
            GameObject prefab = (classPrefabs != null && classPrefabs.Length > index) ? classPrefabs[index] : null;

            GameObject go;
            if (prefab != null)
            {
                go = Instantiate(prefab);
            }
            else
            {
                // PLACEHOLDER-Spieler, damit Bewegung/Kamera/Netzwerk ohne Assets testbar sind.
                go = GameObject.CreatePrimitive(PrimitiveType.Capsule);
                go.name = "Player_PLACEHOLDER";
                go.transform.localScale = new Vector3(0.8f, 1f, 0.8f);
            }
            go.name = world.you.name;
            go.transform.position = new Vector3(2f, 1f, 8f);

            var controller = go.GetComponent<CharacterController>() ?? go.AddComponent<CharacterController>();
            controller.height = 2f;
            controller.radius = 0.4f;

            var motor = go.AddComponent<PlayerMotor>();
            motor.gameCamera = ActiveCamera();
            var input = go.AddComponent<EterniaPlayerInput>();
            input.motor = motor;
            go.AddComponent<CharacterAnimator>();
            go.AddComponent<UI.PlayerClassRefs>();

            if (thirdPersonCamera) thirdPersonCamera.gameObject.SetActive(!startIsometric);
            if (isometricCamera) isometricCamera.gameObject.SetActive(startIsometric);

            Debug.Log($"[Spawn] {world.you.name} ({world.you.cls}) Lvl {world.you.level} betritt {world.zone}");
        }

        Camera ActiveCamera() => startIsometric ? isometricCamera : thirdPersonCamera;
    }
}
