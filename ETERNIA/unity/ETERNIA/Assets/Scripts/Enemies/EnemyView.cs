// ============================================================================
// ETERNIA · EnemyView.cs
// Stellt einen SERVER-Gegner dar. Der Client rechnet keine Gegner-KI:
// Position, HP und Aggro kommen aus der "state"-Nachricht des Servers.
// Interpoliert wird nur weich, damit 10 Hz Server-Ticks flüssig aussehen.
// ============================================================================
using UnityEngine;
using UnityEngine.UI;
using TMPro;

namespace Eternia.Enemies
{
    public class EnemyView : MonoBehaviour
    {
        public string EnemyId { get; private set; }
        public string EnemyType { get; private set; }

        [Header("Darstellung")]
        public Transform modelRoot;
        public Slider healthBar;
        public TMP_Text nameLabel;

        Vector3 targetPosition;
        Quaternion targetRotation;
        int maxHp = 1;

        public void Bind(Net.EnemyView view)
        {
            EnemyId = view.id;
            EnemyType = view.type;
            maxHp = Mathf.Max(1, view.maxHp);
            if (nameLabel) nameLabel.text = view.name;
            if (healthBar)
            {
                healthBar.minValue = 0;
                healthBar.maxValue = maxHp;
                healthBar.value = view.hp;
            }
            targetPosition = new Vector3(view.x, transform.position.y, view.z);
            targetRotation = Quaternion.Euler(0f, view.facing * Mathf.Rad2Deg, 0f);
        }

        void Update()
        {
            // Interpolation: Position weich nachziehen (10 Hz -> 60 FPS)
            transform.position = Vector3.Lerp(transform.position, targetPosition, Time.deltaTime * 12f);
            transform.rotation = Quaternion.Slerp(transform.rotation, targetRotation, Time.deltaTime * 10f);
        }
    }
}
