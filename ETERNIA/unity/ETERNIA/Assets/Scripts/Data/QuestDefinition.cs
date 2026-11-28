// ETERNIA · Questdaten. Fortschritt liegt ausschließlich serverseitig.
using UnityEngine;

namespace Eternia.Data
{
    [CreateAssetMenu(menuName = "Eternia/Quest", fileName = "Quest_New")]
    public class QuestDefinition : ScriptableObject
    {
        public string questId = "q1";
        public string title = "Die Wölfe von Ashenmoor";
        [TextArea] public string summary = "Erlege 6 Moorwölfe im Wald.";
        public string killType = "wolf";
        public int goal = 6;
        public int rewardXp = 150;
        public int rewardGold = 45;
        public int rewardItemLevel = 3;
        public QuestDefinition nextQuest;
    }
}
