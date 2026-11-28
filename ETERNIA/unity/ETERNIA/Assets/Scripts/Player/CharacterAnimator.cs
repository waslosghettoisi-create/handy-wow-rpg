// ============================================================================
// ETERNIA · CharacterAnimator.cs
// Dünne Schicht über dem Animator. Solange keine Animations-Assets importiert
// sind, laufen hier PLATZHALTER-Zustände (keine Animation = sichtbarer Fehler).
// Benötigte States im Controller: Idle, Run, Attack01, Cast, Dodge, Hit, Death.
// ============================================================================
using UnityEngine;

namespace Eternia.Player
{
    [RequireComponent(typeof(Animator))]
    public class CharacterAnimator : MonoBehaviour
    {
        static readonly int AttackHash = Animator.StringToHash("Attack");
        static readonly int CastHash = Animator.StringToHash("Cast");
        static readonly int DodgeHash = Animator.StringToHash("Dodge");
        static readonly int HitHash = Animator.StringToHash("Hit");
        static readonly int DeathHash = Animator.StringToHash("Death");

        Animator animator;

        void Awake() => animator = GetComponent<Animator>();

        public void PlayAttack()
        {
            if (animator) animator.SetTrigger(AttackHash);
        }

        public void PlayCast(int slot)
        {
            if (!animator) return;
            if (slot >= 0 && slot < 3) animator.SetInteger("CastSlot", slot);
            animator.SetTrigger(CastHash);
        }

        public void PlayDodge() { if (animator) animator.SetTrigger(DodgeHash); }
        public void PlayHit() { if (animator) animator.SetTrigger(HitHash); }
        public void PlayDeath() { if (animator) animator.SetBool(DeathHash, true); }
        public void Revive() { if (animator) animator.SetBool(DeathHash, false); }
    }
}
