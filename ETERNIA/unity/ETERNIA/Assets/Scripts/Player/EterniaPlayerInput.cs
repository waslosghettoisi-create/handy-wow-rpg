// ============================================================================
// ETERNIA · EterniaPlayerInput.cs
// Brücke zwischen Unity Input System (Touch-Joystick, Buttons, Gamepad, WASD)
// und Spiel-Logik. Die Fähigkeiten werden NICHT lokal ausgeführt, sondern als
// Absicht an den Server geschickt (server/src/zone.js: useSkill).
// ============================================================================
using UnityEngine;
using UnityEngine.InputSystem;

namespace Eternia.Player
{
    [RequireComponent(typeof(PlayerMotor))]
    public class EterniaPlayerInput : MonoBehaviour
    {
        public PlayerMotor motor;

        [Header("Tastatur (Editor-Tests / Desktop)")]
        public bool enableKeyboard = true;

        Vector2 keyboardInput;
        OnScreenStick activeStick;

        void Reset() => motor = GetComponent<PlayerMotor>();

        void Awake()
        {
            if (!motor) motor = GetComponent<PlayerMotor>();
        }

        /// <summary>Wird vom OnScreenStick (UI Toolkit oder uGUI) aufgerufen.</summary>
        public void SetStickInput(OnScreenStick stick, Vector2 value)
        {
            activeStick = stick;
            motor?.SetInput(value);
        }

        public void ReleaseStick(OnScreenStick stick)
        {
            if (activeStick == stick)
            {
                activeStick = null;
                motor?.SetInput(Vector2.zero);
            }
        }

        void Update()
        {
            if (enableKeyboard && activeStick == null)
            {
                var kb = Keyboard.current;
                Vector2 v = Vector2.zero;
                if (kb != null)
                {
                    if (kb.wKey.isPressed || kb.upArrowKey.isPressed) v.y += 1f;
                    if (kb.sKey.isPressed || kb.downArrowKey.isPressed) v.y -= 1f;
                    if (kb.aKey.isPressed || kb.leftArrowKey.isPressed) v.x -= 1f;
                    if (kb.dKey.isPressed || kb.rightArrowKey.isPressed) v.x += 1f;

                    if (kb.spaceKey.wasPressedThisFrame) Attack();
                    if (kb.digit1Key.wasPressedThisFrame) UseAbility(0);
                    if (kb.digit2Key.wasPressedThisFrame) UseAbility(1);
                    if (kb.digit3Key.wasPressedThisFrame) UseAbility(2);
                    if (kb.iKey.wasPressedThisFrame) UI.HudController.Instance?.ToggleInventory();
                }
                keyboardInput = Vector2.ClampMagnitude(v, 1f);
                motor?.SetInput(keyboardInput);
            }
        }

        /* ---------- Absichten an den Server ---------- */

        public void Attack()
        {
            // Kein lokaler Schaden! Nur die Absicht. Antwort: Server-Event "attack".
            Net.NetClient.Instance?.SendAttack();
            if (motor && motor.TryGetComponent(out CharacterAnimator anim)) anim.PlayAttack();
        }

        public void UseAbility(int slot)
        {
            Net.NetClient.Instance?.SendSkill(slot);
            if (motor && motor.TryGetComponent(out CharacterAnimator anim)) anim.PlayCast(slot);
        }

        public void Dodge()
        {
            // Ausweichen = kurzer Dash; serverseitig als Bewegung geprüft.
            Vector3 dir = motor.transform.forward;
            Vector3 target = motor.transform.position + dir * 3f;
            Net.NetClient.Instance?.SendMove(target.x, target.z);
            if (motor && motor.TryGetComponent(out CharacterAnimator anim)) anim.PlayDodge();
        }

        public void Interact() => Net.NetClient.Instance?.SendQuestInteract();
    }
}
