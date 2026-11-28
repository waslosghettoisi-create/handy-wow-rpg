// ============================================================================
// ETERNIA · PlayerMotor.cs
// Bewegung wie im Web-Prototyp (Joystick -> kamerarelative Richtung, 5.4 m/s,
// Blickrichtung gedreht mit 14/s), aber: der Server bleibt autoritativ.
// Der Client sagt "ich möchte mich hierhin bewegen"; der Server bestätigt
// oder korrigiert (siehe Net/NetClient.OnCorrection).
// ============================================================================
using UnityEngine;
using Eternia.Combat;

namespace Eternia.Player
{
    [RequireComponent(typeof(CharacterController))]
    public class PlayerMotor : MonoBehaviour
    {
        [Header("Bewegung")]
        public float baseSpeed = CombatFormulas.PlayerSpeed;
        public float turnSpeed = 14f;
        public float gravity = -20f;
        [Tooltip("Ab dieser Distanz zur Server-Position wird hart korrigiert")]
        public float hardCorrectionDistance = 1.5f;
        public float smoothing = 10f;

        [Header("Referenzen")]
        public Camera gameCamera;
        public Animator animator;

        [Header("Netzwerk")]
        public bool sendPositionToServer = true;

        public Vector2 Input { get; private set; }
        public float Facing => transform.eulerAngles.y;
        public Vector3 ServerPosition { get; private set; }

        readonly float SEND_INTERVAL = 1f / 10f;   // 10 Positions-Updates/s (Server-Tick)
        float sendTimer;
        float verticalVelocity;
        Vector3 lastSent;
        CharacterController controller;
        static readonly int SpeedHash = Animator.StringToHash("Speed");

        void Awake()
        {
            controller = GetComponent<CharacterController>();
            if (!gameCamera) gameCamera = Camera.main;
            ServerPosition = transform.position;
        }

        /// <summary>Wird vom Joystick/Input-System gesetzt (x = rechts, y = vorwärts).</summary>
        public void SetInput(Vector2 input)
        {
            Input = Vector2.ClampMagnitude(input, 1f);
        }

        void Update()
        {
            float dt = Time.deltaTime;

            if (Input.sqrMagnitude > 0.01f)
            {
                Vector3 dir = CameraRelativeDirection(Input);
                float speed = baseSpeed * CurrentSpeedMultiplier();
                controller.Move(dir * (speed * dt));
                RotateTowards(dir, dt);
                if (animator) animator.SetFloat(SpeedHash, Input.magnitude, 0.1f, dt);
            }
            else if (animator)
            {
                animator.SetFloat(SpeedHash, 0f, 0.1f, dt);
            }

            ApplyGravity(dt);

            if (sendPositionToServer)
            {
                sendTimer += dt;
                if (sendTimer >= SEND_INTERVAL)
                {
                    sendTimer = 0f;
                    if ((transform.position - lastSent).sqrMagnitude > 0.0009f)
                    {
                        lastSent = transform.position;
                        Net.NetClient.Instance?.SendMove(transform.position.x, transform.position.z);
                    }
                }
            }
        }

        Vector3 CameraRelativeDirection(Vector2 input)
        {
            if (!gameCamera) return new Vector3(input.x, 0f, input.y).normalized;
            Vector3 fwd = gameCamera.transform.forward; fwd.y = 0f; fwd.Normalize();
            Vector3 right = gameCamera.transform.right; right.y = 0f; right.Normalize();
            Vector3 dir = right * input.x + fwd * input.y;
            return dir.sqrMagnitude > 0.0001f ? dir.normalized : Vector3.zero;
        }

        void RotateTowards(Vector3 dir, float dt)
        {
            Quaternion target = Quaternion.LookRotation(dir, Vector3.up);
            transform.rotation = Quaternion.Slerp(transform.rotation, target, dt * turnSpeed);
        }

        void ApplyGravity(float dt)
        {
            if (controller.isGrounded && verticalVelocity < 0f) verticalVelocity = -2f;
            verticalVelocity += gravity * dt;
            controller.Move(Vector3.up * (verticalVelocity * dt));
        }

        float CurrentSpeedMultiplier()
        {
            // Platzhalter für Slow/Buff-Effekte: der Server gibt die effektive
            // Geschwindigkeit im Zustand mit; bis dahin neutraler Wert.
            return 1f;
        }

        /// <summary>Vom NetClient aufgerufen, wenn der Server widerspricht.</summary>
        public void ApplyServerCorrection(float x, float z)
        {
            ServerPosition = new Vector3(x, transform.position.y, z);
            float dist = Vector3.Distance(transform.position, ServerPosition);
            if (dist > hardCorrectionDistance)
            {
                controller.enabled = false;
                transform.position = ServerPosition;
                controller.enabled = true;
            }
            else
            {
                // weich nachziehen, ohne Spielgefühl zu zerstören
                controller.enabled = false;
                transform.position = Vector3.Lerp(transform.position, ServerPosition, Mathf.Clamp01(Time.deltaTime * smoothing));
                controller.enabled = true;
            }
        }

        /// <summary>Ziel für die Kamera (Kopfhöhe).</summary>
        public Transform CameraTarget => transform;
    }
}
