// ============================================================================
// ETERNIA · NetProtocol.cs
// Nachrichten-DTOs – 1:1 das JSON-Protokoll des Servers
// (ETERNIA/server/src/server.js, Abschnitt "Protokoll").
// JsonUtility braucht flache Klassen mit [Serializable]; deshalb sind die
// Server-Nachrichten hier einzeln abgebildet und werden über den `t`-Marker
// unterschieden (siehe NetClient.Route).
// ============================================================================
using System;
using System.Collections.Generic;
using UnityEngine;

namespace Eternia.Net
{
    public static class Msg
    {
        public const string Register = "register";
        public const string Login = "login";
        public const string Resume = "resume";
        public const string CreateCharacter = "create_character";
        public const string SelectCharacter = "select_character";
        public const string Move = "move";
        public const string Attack = "attack";
        public const string Skill = "skill";
        public const string Potion = "potion";
        public const string Equip = "equip";
        public const string InvEquip = "inv_equip";
        public const string InvUnequip = "inv_unequip";
        public const string InvMove = "inv_move";
        public const string InvSplit = "inv_split";
        public const string InvDrop = "inv_drop";
        public const string InvSell = "inv_sell";
        public const string InvSellEquipped = "inv_sell_equipped";
        public const string InvSort = "inv_sort";
        public const string InvFilter = "inv_filter";
        public const string InvUse = "inv_use";
        public const string InvRepair = "inv_repair";
        public const string InvRefresh = "inv_refresh";
        public const string MailboxClaim = "mailbox_claim";
        public const string MailboxClaimAll = "mailbox_claim_all";
        public const string MailboxView = "mailbox_view";
        public const string QuestAccept = "quest_accept";
        public const string QuestComplete = "quest_complete";
        public const string Respawn = "respawn";
        public const string Chat = "chat";
        public const string GroupInvite = "group_invite";
        public const string GroupLeave = "group_leave";
        public const string FriendAdd = "friend_add";
        public const string Ping = "ping";
        public const string VendorView = "vendor_view";
        public const string VendorBuy = "vendor_buy";
        public const string VendorSell = "vendor_sell";
        public const string Travel = "travel";
        public const string ZoneChanged = "zone_changed";
        // Zyklus 11
        public const string Command = "cmd";
        public const string Whisper = "whisper";
        public const string System = "system";
        public const string OpenWindow = "open_window";
        public const string Emote = "emote";
        public const string DuelChallenge = "duel_challenge";
        public const string DuelStart = "duel_start";
        public const string DuelEnd = "duel_end";
        public const string DuelDeclined = "duel_declined";
        public const string DuelState = "duel_state";
        public const string PvpHit = "pvp_hit";
        public const string LogoutPrompt = "logout_prompt";
    }

    /* ---------- Händler ---------- */
    /// <summary>Eine Zeile im Sortiment (Serverform aus vendors.js#vendorView).</summary>
    [Serializable] public class VendorStockEntry
    {
        public string id;
        public string name;
        public string icon;
        public string description;
        public string type;
        public string rarity;
        public int stackSize;
        public int basePrice;
        public float discount;
        public int price;
        public bool affordable;
        public long count;
        public string itemId;
    }

    /// <summary>Sortiment eines Händlers.</summary>
    [Serializable] public class VendorView
    {
        public string id;
        public string name;
        public string kind;
        public string faction;
        public long reputation;
        public long gold;
        public List<VendorStockEntry> stock;
    }

    /* ---------- Client -> Server ---------- */
    [Serializable] public class OutRegister { public string t = Msg.Register; public string username; public string password; }
    [Serializable] public class OutLogin { public string t = Msg.Login; public string username; public string password; }
    [Serializable] public class OutResume { public string t = Msg.Resume; public string token; }
    [Serializable] public class OutCreateCharacter { public string t = Msg.CreateCharacter; public string name; public string cls; }
    [Serializable] public class OutSelectCharacter { public string t = Msg.SelectCharacter; public string characterId; }
    [Serializable] public class OutMove { public string t = Msg.Move; public float x; public float z; public long dt; }
    [Serializable] public class OutAttack { public string t = Msg.Attack; }
    [Serializable] public class OutSkill { public string t = Msg.Skill; public int slot; }
    [Serializable] public class OutPotion { public string t = Msg.Potion; public string kind; }
    [Serializable] public class OutEquip { public string t = Msg.Equip; public int index; }
    [Serializable] public class OutInvIndex { public string t; public int index; }
    [Serializable] public class OutInvSlot { public string t; public string slot; }
    [Serializable] public class OutInvMove { public string t = Msg.InvMove; public int from; public int to; }
    [Serializable] public class OutInvSplit { public string t = Msg.InvSplit; public int index; public int count; }
    [Serializable] public class OutInvFilter { public string t = Msg.InvFilter; public string filter; }
    [Serializable] public class OutMailboxClaim { public string t = Msg.MailboxClaim; public string itemId; }
    [Serializable] public class OutEmpty { public string t; }
    [Serializable] public class OutQuest { public string t; public string quest; }
    [Serializable] public class OutChat { public string t = Msg.Chat; public string channel = "world"; public string text; }
    [Serializable] public class OutGroupInvite { public string t = Msg.GroupInvite; public string name; }
    [Serializable] public class OutName { public string t; public string name; }
    [Serializable] public class OutVendorView { public string t = Msg.VendorView; public string vendorId; }
    [Serializable] public class OutVendorBuy { public string t = Msg.VendorBuy; public string vendorId; public string wareId; public int amount; }
    [Serializable] public class OutVendorSell { public string t = Msg.VendorSell; public int index; public string vendorId; }

    /* ---------- Server -> Client ---------- */
    [Serializable] public class InWelcome { public string t; public string token; public AccountInfo account; }
    [Serializable] public class AccountInfo { public string id; public string username; }

    [Serializable] public class InCharacters { public string t; public List<CharacterSummary> characters; }
    [Serializable] public class CharacterSummary { public string id; public string name; public string cls; public int level; public long gold; }

    [Serializable] public class InEnteredWorld
    {
        public string t; public string zone; public string name;
        public float x; public float z; public SelfView you;
        public ZoneLink[] links;
    }

    /// <summary>Übergang in eine Nachbarzone (kommt mit `entered_world`/`zone_changed`).</summary>
    [Serializable] public class ZoneLink
    {
        public string to; public string name;
        public float x; public float z;
        public int level; public bool blocked;
    }

    /// <summary>Server hat den Spieler in eine andere Zone gesetzt.</summary>
    [Serializable] public class InZoneChanged
    {
        public string t; public string zone; public string name;
        public float x; public float z; public SelfView you;
        public ZoneLink[] links;
    }

    [Serializable] public class OutTravel { public string t = Msg.Travel; public string zone; }

    /* ------------------------------------------------------------------
       Zyklus 11: Befehle, Flüstern, Duelle, Emotes
       Der Unity-Client kennt die Typen, wertet sie aber noch nicht alle aus.
       Das ist Absicht und steht so in `docs/11_BEFEHLE_DUELLE_FAEHIGKEITEN.md`:
       Bekannt ist nicht gleich umgesetzt.
       ------------------------------------------------------------------ */

    /// <summary>Systemzeile vom Server (Antwort auf einen Befehl).</summary>
    [Serializable] public class InSystem { public string t; public string channel; public string text; }

    /// <summary>Private Nachricht — eingehend oder die eigene Kopie (`own`).</summary>
    [Serializable] public class InWhisper
    {
        public string t; public string from; public string fromId; public string to;
        public string text; public long at; public bool own;
    }

    /// <summary>Ein anderer Spieler fordert zum Duell.</summary>
    [Serializable] public class InDuelChallenge
    {
        public string t; public string from; public int expiresIn;
    }

    /// <summary>Duell beginnt (nach Annahme, mit Vorbereitungszeit).</summary>
    [Serializable] public class InDuelStart
    {
        public string t; public string id; public string a; public string b;
        public int countdown; public string word;
    }

    /// <summary>Duell beendet. `winner`/`loser` sind null bei Zeitablauf.</summary>
    [Serializable] public class InDuelEnd
    {
        public string t; public string winner; public string loser; public string reason; public string text;
    }

    [Serializable] public class InDuelDeclined { public string t; public string by; }

    /// <summary>Zustand der Duelle (offene Forderungen, laufendes Duell).</summary>
    [Serializable] public class InDuelState
    {
        public string t; public DuelView duel; public DuelRequest incoming; public DuelRequest outgoing;
    }

    [Serializable] public class DuelView
    {
        public string id; public string state; public string against; public int inSeconds; public int endsIn;
    }

    [Serializable] public class DuelRequest { public string from; public string to; public int expiresIn; }

    /// <summary>Server öffnet ein Fenster (Befehl wie `/beutel`).</summary>
    [Serializable] public class InOpenWindow { public string t; public string panel; }

    /// <summary>Emote eines Spielers (`/tanz`, `/winken`, `/verbeugen`).</summary>
    [Serializable] public class InEmote
    {
        public string t; public string id; public string name; public string kind; public float x; public float z;
    }

    /// <summary>Spieler-auf-Spieler-Treffer (Duell, PvP-Zone).</summary>
    [Serializable] public class InPvpHit
    {
        public string t; public string from; public string fromName; public string to; public string toName; public int dmg;
    }

    /// <summary>`/abmelden` wurde angenommen — zurück zur Charakterauswahl.</summary>
    [Serializable] public class InLogoutPrompt { public string t; public string reason; }

    /// <summary>Befehlzeile senden. Alles, was mit `/` beginnt, geht hier durch.</summary>
    [Serializable] public class OutCommand { public string t = Msg.Command; public string line; }

    /// <summary>Flüstern an einen Spieler.</summary>
    [Serializable] public class OutWhisper { public string t = Msg.Whisper; public string name; public string text; }

    [Serializable] public class SelfView
    {
        public string id; public string characterId; public string name; public string cls;
        public int level; public int xp; public int xpNext;
        public int hp; public int maxHp; public int mp; public int maxMp;
        public long gold; public int kills; public bool dead;
        public Data.InventoryView inventory;
        public int mailboxCount;
    }

    [Serializable] public class InSnapshot
    {
        public string t; public long serverTime;
        public SelfView you;
        public List<PlayerView> players;
        public List<EnemyState> enemies;
    }

    [Serializable] public class PlayerView
    {
        public string id; public string name; public string cls; public int level;
        public float x; public float z; public float facing; public int hp; public int maxHp;
    }

    [Serializable] public class EnemyState
    {
        public string id; public string type; public string name;
        public float x; public float z; public float facing;
        public int hp; public int maxHp; public bool aggro;
    }

    [Serializable] public class InState
    {
        public string t; public long time;
        public List<PlayerView> players;
        public List<EnemyState> enemies;
    }

    [Serializable] public class InSelf
    {
        public string t;
        public int hp; public int maxHp; public int mp; public int maxMp;
        public int xp; public int xpNext; public int level; public long gold;
        public string cls;                 // Klassen-ID (warrior/mage/rogue)
        public int mailboxCount;           // liegt etwas im Postfach?
        public bool dead; public bool inCombat;
        public float[] cooldowns;
    }

    [Serializable] public class InCorrection { public string t; public float x; public float z; public string reason; }

    [Serializable] public class InError { public string t; public string reason; }

    [Serializable] public class InRejected { public string t; public string action; public string reason; public int slot; }

    [Serializable] public class InChat { public string t; public string channel; public string from; public string fromId; public string text; public long at; }

    [Serializable] public class InLevelUp { public string t; public string id; public int level; public int hp; public int maxHp; }

    [Serializable] public class InQuestProgress { public string t; public string quest; public int count; public int goal; public bool done; }

    [Serializable] public class InQuestCompleted { public string t; public string quest; public long gold; public int xp; }

    [Serializable] public class InEnemyDied { public string t; public string enemyId; public string by; public int xp; public long gold; public bool boss; }

    [Serializable] public class InGroupUpdate { public string t; public List<string> members; public string leader; }

    /* ---------- Inventar ---------- */
    [Serializable] public class InInventory { public string t; public Data.InventoryView inventory; }

    /* ---------- Händler (Server → Client) ---------- */
    [Serializable] public class InVendor { public string t; public VendorView vendor; }

    [Serializable] public class InVendorBought
    {
        public string t;
        public string vendorId;
        public Data.ItemData item;
        public int count;
        public int price;
        public int total;
        public long gold;
        public VendorView vendor;
        public Data.InventoryView inventory;
        public Data.SelfView you;
    }

    [Serializable] public class InVendorSold
    {
        public string t;
        public string vendorId;
        public long amount;
        public long gold;
        public Data.InventoryView inventory;
        public Data.SelfView you;
    }

    [Serializable] public class InFriends { public string t; public List<string> friends; }

    [Serializable] public class InItemEvent
    {
        public string t;
        public Data.ItemData item;
        public string slot;
        public string itemName;
        public long amount;
        public long gold;
        public int cost;
        public string filter;
        public int mailboxCount;
        public int count;
        public int partial;
        public Data.StatBlockView stats;
    }

    [Serializable] public class InBagFull { public string t; public string itemName; public int mailboxCount; }

    [Serializable] public class InDurabilityBroken { public string t; public string[] slots; }

    [Serializable] public class GroupLootEntry { public string name; public string rarity; public bool equipped; }

    [Serializable] public class InGroupLoot
    {
        public string t;
        public string from;
        public GroupLootEntry[] items;
    }

    [Serializable] public class MailboxEntry
    {
        public Data.ItemData item;
        public long at;
    }

    [Serializable] public class InMailbox
    {
        public string t;
        public MailboxEntry[] mailbox;
        public int mailboxCount;
        public Data.ItemData item;
        public int count;
    }

    /// <summary>Roh-Nachricht: liefert nur den Typ, damit NetClient weiterrouten kann.</summary>
    [Serializable] public class InEnvelope { public string t; }
}
