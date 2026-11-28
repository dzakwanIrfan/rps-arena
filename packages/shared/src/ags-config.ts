// SECURITY: this module is bundled into the browser too, so it holds names only; secrets and URLs come from env.
// AGS: each value must match the Admin Portal name exactly; renaming it here does not rename it there.
export const AGS_CONFIG = {
  // AGS: party and game session are both sessions; the template sets their rules and cannot be renamed later.
  // duelAms is the same duel with dsSource AMS: Session claims a dedicated server for it (ADR 007).
  // table is Liar's Table (ADR 009): its sessions get attributes.house_rule from the Session Manager override.
  sessionTemplates: { party: 'rps-party', duel: 'rps-duel', duelAms: 'rps-duel-ams', table: 'rps-table' },
  // AGS: Matchmaking v2. The client queues into a pool; the pool points to the ruleset and a duel template.
  // poolAms leads to rps-duel-ams, so its matches are refereed by a dedicated server on AMS.
  // poolTable leads to the rps-table template; its matches are refereed by the Extend app rps-liars-table.
  matchmaking: { pool: 'rps-quick', poolAms: 'rps-quick-ams', poolTable: 'rps-table', ruleset: 'rps-1v1' },
  // AMS (ADR 007): a fleet answers claims carrying claimKey; images are named <imagePrefix>-<version>-<git sha>, and
  // each image gets its own fleet of the same name (production fleet images are immutable). `fleet` names the first
  // one, created before that was known.
  // region: the one AMS region the fleet and the rps-duel-ams template use. It must be in the AMS account's Limits
  // (`ags ams account get`: allowedRegions ["us-east-1"] on the free trial, 2026-11-19), not merely in
  // `ags ams info list-regions`: a us-west-2 fleet stayed at 0 of 1 VMs for 30 minutes.
  ams: { fleet: 'rps-arena-ds', claimKey: 'rps-arena-v1', imagePrefix: 'rps-arena-ds', region: 'us-east-1' },
  // AGS: statistics configured as "Set By Server", so only the backend token can write them.
  stats: { wins: 'rps-wins', matches: 'rps-matches' },
  // AGS: Leaderboard v3 fed by rps-wins; nothing writes to it directly.
  leaderboards: { winsAllTime: 'rps-wins-alltime' },
  // AGS: incremental achievements on rps-wins (goals 1 and 10); AGS unlocks them, our code never does.
  achievements: { firstWin: 'first-win', tenWins: 'ten-wins' },
  // AGS: Platform virtual currency; only the backend credits wallets, players spend it through orders.
  currencies: { coin: 'RPSC' },
  // AGS: In-Game Item SKU; ownership is proven by an ACTIVE entitlement, never by the client.
  itemSkus: { skinRockGold: 'skin-rock-gold' },
  // AGS: every skin SKU in the /skins category, with the one move it repaints. The referee refuses a skin sent with
  // another move, and puts verified skins in the match result. Names and prices live in the Platform catalog.
  skins: {
    'skin-rock-gold': 'rock',
    'skin-rock-moss': 'rock',
    'skin-rock-geode': 'rock',
    'skin-paper-map': 'paper',
    'skin-paper-leaf': 'paper',
    'skin-paper-plane': 'paper',
    'skin-scissors-garden': 'scissors',
    'skin-scissors-gold': 'scissors',
    'skin-scissors-crab': 'scissors',
  },
  // AGS: Cloud Save keys. history = player record set_by SERVER; settings = player record set_by CLIENT;
  // integrity = admin record the player can never read.
  records: { history: 'rps-history', settings: 'rps-settings', integrity: 'rps-integrity' },
  // AGS: IAM platform IDs as registered under Admin Portal → Auth & Account Linking (ADR 008). `device` is the Device ID
  // login that creates a headless (guest) account; `discord` is linked to an existing account, never used to sign in.
  // upgradeCodeContext is the verification-code context IAM expects when a headless account becomes a full one.
  // emailChangeCodeContext: the context of the code mailed to a new address before IAM switches the account to it.
  identity: { devicePlatform: 'device', discordPlatform: 'discord', upgradeCodeContext: 'upgradeHeadlessAccount', emailChangeCodeContext: 'UpdateEmailAddress' },
  // AGS: freeform Lobby notification topic the backend sends when it resolves a match (no Admin Portal setup needed).
  // tableUpdate: rps-liars-table after any table change (payload {sessionId}); tableSettled: rps-table-treasurer once
  // a table's chips or refunds are paid (payload {sessionId}).
  // rematchUpdate (ADR 012): the referee after any rematch change (payload {sessionId, round}); clients re-read the match.
  lobbyTopics: { matchResolved: 'rps_match_resolved', rematchUpdate: 'rps_rematch_update', tableUpdate: 'rps_table_update', tableSettled: 'rps_table_settled' },
  // AGS Extend (ADR 009): app names in namespace dzakwan-rpsarena and the Async Messaging topic between two of them.
  extend: { houseRules: 'rps-house-rules', liarsTable: 'rps-liars-table', treasurer: 'rps-table-treasurer', tableEventsTopic: 'rps-table-events' },
} as const;
