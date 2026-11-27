#!/usr/bin/env node
// Sandbox configuration for RPS Arena as code: everything in docs/admin-portal-checklist.md, through the `ags` CLI.
// Usage (runs through tsx because it imports the names from packages/shared/src/ags-config.ts):
//   pnpm ags:setup                                  dry-run: reads current state, prints the requests it would send
//   pnpm ags:setup --apply --namespace <sandbox>    creates what is missing (the namespace must match AB_NAMESPACE)
// Idempotent: every object is read first and only created when AGS answers "not found". Never passes --yes.
// The `ags` CLI uses its own login (`ags auth login`); no token or secret is read or printed here.
import { spawnSync } from 'node:child_process';
import { AGS_CONFIG } from '../packages/shared/src/ags-config.ts';
import { env, loadEnv, run, ScriptError } from './lib/ags.mjs';

const NOT_FOUND = 3; // `ags` exit code for a missing resource

const apply = process.argv.includes('--apply');
const nsArg = (() => {
  const i = process.argv.indexOf('--namespace');
  return i > -1 ? process.argv[i + 1] : undefined;
})();

function ags(args, body) {
  const full = [...args, '--namespace', NS, '--format', 'json', '--no-input'];
  // Inline JSON is safe here: spawnSync passes argv directly, no shell quoting. (`--json @-` is refused with --no-input.)
  if (body !== undefined) full.push('--json', JSON.stringify(body));
  const res = spawnSync('ags', full, { encoding: 'utf8' });
  let data = null;
  try {
    data = res.stdout ? JSON.parse(res.stdout) : null;
  } catch {
    data = res.stdout;
  }
  return { code: res.status, data, stderr: res.stderr };
}

function read(args) {
  const res = ags(args);
  if (res.code === 0) return res.data;
  if (res.code === NOT_FOUND) return null;
  throw new ScriptError(`ags ${args.join(' ')} failed (exit ${res.code}): ${JSON.stringify(res.data ?? res.stderr).slice(0, 300)}`);
}

function mutate(label, args, body) {
  if (!apply) {
    const res = spawnSync('ags', [...args, '--namespace', NS, '--no-input', '--dry-run', ...(body === undefined ? [] : ['--json', JSON.stringify(body)])], {
      encoding: 'utf8',
    });
    console.log(`[DRY-RUN] ${label}\n${(res.stdout || res.stderr).trim().replace(/^/gm, '          ')}`);
    return null;
  }
  const res = ags(args, body);
  if (res.code !== 0) throw new ScriptError(`${label} failed (exit ${res.code}): ${JSON.stringify(res.data ?? res.stderr).slice(0, 400)}`);
  console.log(`[CREATED] ${label}`);
  return res.data;
}

function ensure(label, getArgs, createArgs, body) {
  if (read(getArgs)) return console.log(`[EXISTS]  ${label}`);
  mutate(label, createArgs, body);
}

let NS = '';

// Platform catalog seed for the skins (ADR 006). Prices 30 / 50 / 80 RPSC: three, five, and eight wins.
const SKIN_CATALOG = {
  'skin-rock-gold': { name: 'Gold Rock skin', description: 'A golden rock for your move card.', price: 50 },
  'skin-rock-moss': { name: 'Mossy Rock skin', description: 'A rock that sat in the rain long enough to grow moss.', price: 30 },
  'skin-rock-geode': { name: 'Jade Geode skin', description: 'Cracked open: jade crystals inside a plain shell.', price: 80 },
  'skin-paper-map': { name: 'Old Map skin', description: 'An old map, folded along its creases.', price: 30 },
  'skin-paper-leaf': { name: 'Leaf Letter skin', description: 'A letter written on pressed-leaf paper.', price: 50 },
  'skin-paper-plane': { name: 'Paper Plane skin', description: 'Your paper, folded into a plane mid-throw.', price: 80 },
  'skin-scissors-garden': { name: 'Garden Shears skin', description: 'Garden shears with sage-green grips.', price: 30 },
  'skin-scissors-gold': { name: 'Gold Scissors skin', description: 'Gold-plated scissors, sharp and showy.', price: 50 },
  'skin-scissors-crab': { name: 'Crab Claw skin', description: 'A crab claw does the cutting.', price: 80 },
};

run(async () => {
  loadEnv();
  NS = env('AB_NAMESPACE');
  if (apply && nsArg !== NS) throw new ScriptError(`--apply needs --namespace ${NS} (the sandbox from AB_NAMESPACE) to confirm the target`);
  console.log(`${apply ? 'APPLY' : 'DRY-RUN'} on namespace ${NS}\n`);
  const { sessionTemplates: T, matchmaking: M, stats: S, leaderboards: L, achievements: A, currencies: C } = AGS_CONFIG;

  // Phase 3 · Session and Matchmaking v2
  const template = { type: 'NONE', persistent: false, clientVersion: '', deployment: '', requestedRegions: [], textChat: true, inviteTimeout: 60, inactiveTimeout: 60 };
  ensure(`session template ${T.party}`, ['session', 'templates', 'get', '--name', T.party], ['session', 'templates', 'create'], {
    ...template,
    name: T.party,
    joinability: 'INVITE_ONLY',
    minPlayers: 1,
    maxPlayers: 4,
  });
  ensure(`session template ${T.duel}`, ['session', 'templates', 'get', '--name', T.duel], ['session', 'templates', 'create'], {
    ...template,
    name: T.duel,
    joinability: 'INVITE_ONLY',
    minPlayers: 2,
    maxPlayers: 2,
    autoJoin: true,
  });
  // Phase 9 · AMS (ADR 007): the same duel, refereed by a dedicated server that Session claims from the AMS fleet.
  // Its own template and pool, so the default Quick Match keeps working while the fleet is switched off.
  const R = AGS_CONFIG.ams;
  if (!R.region) {
    console.log(`[SKIP]    session template ${T.duelAms} and pool ${M.poolAms}: set AGS_CONFIG.ams.region first (needs the AMS account)`);
  } else {
    const duelAms = {
      ...template,
      name: T.duelAms,
      type: 'DS',
      dsSource: 'AMS',
      // AMS: Session asks for a server with these keys, in order: preferredClaimKeys, clientVersion, fallbackClaimKeys.
      preferredClaimKeys: [R.claimKey],
      fallbackClaimKeys: [],
      requestedRegions: [R.region],
      joinability: 'INVITE_ONLY',
      minPlayers: 2,
      maxPlayers: 2,
      autoJoin: true,
    };
    const current = read(['session', 'templates', 'get', '--name', T.duelAms]);
    if (!current) mutate(`session template ${T.duelAms}`, ['session', 'templates', 'create'], duelAms);
    // Unlike the other resources, this one is also corrected in place: its region and claim key follow ags-config.ts
    // (the region moved once already, when the account's allowedRegions turned out to be us-east-1 only).
    else if (JSON.stringify(current.requestedRegions) !== JSON.stringify(duelAms.requestedRegions) || JSON.stringify(current.preferredClaimKeys) !== JSON.stringify(duelAms.preferredClaimKeys)) {
      mutate(`session template ${T.duelAms}: regions ${duelAms.requestedRegions}, claim keys ${duelAms.preferredClaimKeys}`, ['session', 'templates', 'update', '--name', T.duelAms], duelAms);
    } else console.log(`[EXISTS]  session template ${T.duelAms}`);
  }
  // Phase 11 · Liar's Table (ADR 009): an rps-duel twin whose creation goes through the Session Manager override.
  // AGS: functionFlag is a bitmask of the session events forwarded to the Extend app; 1 = OnSessionCreated only.
  // Create the Extend app rps-house-rules first (docs/admin-portal-checklist.md Phase 11); a session whose override
  // is down is still created, without a house rule, and the referee plays NONE.
  ensure(`session template ${T.table}`, ['session', 'templates', 'get', '--name', T.table], ['session', 'templates', 'create'], {
    ...template,
    name: T.table,
    joinability: 'INVITE_ONLY',
    minPlayers: 2,
    maxPlayers: 2,
    autoJoin: true,
    grpcSessionConfig: { appName: AGS_CONFIG.extend.houseRules, functionFlag: 1 },
  });
  ensure(`ruleset ${M.ruleset}`, ['matchmaking', 'rule-sets', 'get', '--ruleset', M.ruleset], ['matchmaking', 'rule-sets', 'create'], {
    name: M.ruleset,
    enable_custom_match_function: false,
    data: { alliance: { min_number: 2, max_number: 2, player_min_number: 1, player_max_number: 1 }, auto_backfill: false },
  });
  ensure(`match pool ${M.pool}`, ['matchmaking', 'match-pools', 'get', '--pool', M.pool], ['matchmaking', 'match-pools', 'create'], {
    name: M.pool,
    rule_set: M.ruleset,
    session_template: T.duel,
    match_function: 'default',
    match_function_override: {},
    ticket_expiration_seconds: 120,
    backfill_ticket_expiration_seconds: 60,
    backfill_proposal_expiration_seconds: 60,
    auto_accept_backfill_proposal: false,
  });
  ensure(`match pool ${M.poolTable}`, ['matchmaking', 'match-pools', 'get', '--pool', M.poolTable], ['matchmaking', 'match-pools', 'create'], {
    name: M.poolTable,
    rule_set: M.ruleset,
    session_template: T.table,
    match_function: 'default',
    match_function_override: {},
    ticket_expiration_seconds: 120,
    backfill_ticket_expiration_seconds: 60,
    backfill_proposal_expiration_seconds: 60,
    auto_accept_backfill_proposal: false,
  });
  if (R.region) {
    ensure(`match pool ${M.poolAms}`, ['matchmaking', 'match-pools', 'get', '--pool', M.poolAms], ['matchmaking', 'match-pools', 'create'], {
      name: M.poolAms,
      rule_set: M.ruleset,
      session_template: T.duelAms,
      match_function: 'default',
      match_function_override: {},
      ticket_expiration_seconds: 120,
      backfill_ticket_expiration_seconds: 60,
      backfill_proposal_expiration_seconds: 60,
      auto_accept_backfill_proposal: false,
    });
  }

  // Phase 5 · Statistics, Leaderboard v3, Achievement
  for (const [code, name] of [
    [S.wins, 'RPS wins'],
    [S.matches, 'RPS matches played'],
  ]) {
    ensure(`stat ${code}`, ['social', 'stat-definitions', 'get', '--stat-code', code], ['social', 'stat-definitions', 'create'], {
      statCode: code,
      name,
      setBy: 'SERVER',
      incrementOnly: true,
      minimum: 0,
      defaultValue: 0,
    });
  }
  ensure(`leaderboard ${L.winsAllTime}`, ['leaderboard', 'leaderboards', 'get', '--leaderboard-code', L.winsAllTime], ['leaderboard', 'leaderboards', 'create'], {
    leaderboardCode: L.winsAllTime,
    name: 'All-time wins',
    statCode: S.wins,
    allTime: true,
    descending: true,
  });
  for (const [code, goal, name, description] of [
    [A.firstWin, 1, 'First win', 'Win your first match.'],
    [A.tenWins, 10, 'Ten wins', 'Win ten matches.'],
  ]) {
    ensure(`achievement ${code}`, ['achievement', 'achievements', 'get', '--achievement-code', code], ['achievement', 'achievements', 'create'], {
      achievementCode: code,
      defaultLanguage: 'en',
      name: { en: name },
      description: { en: description },
      goalValue: goal,
      incremental: true,
      statCode: S.wins,
      hidden: false,
      tags: [],
      lockedIcons: [],
      unlockedIcons: [],
    });
  }

  // Phase 6 · Platform: currency, store, category, item, publish
  const currencies = read(['platform', 'currencies', 'list']) ?? [];
  if (currencies.some((c) => c.currencyCode === C.coin)) console.log(`[EXISTS]  currency ${C.coin}`);
  else
    mutate(`currency ${C.coin}`, ['platform', 'currencies', 'create'], {
      currencyCode: C.coin,
      currencySymbol: C.coin,
      currencyType: 'VIRTUAL',
      decimals: 0,
      localizationDescriptions: { en: 'RPS Arena coins' },
    });

  const STORE_TITLE = 'RPS Arena';
  const stores = read(['platform', 'stores', 'list']) ?? [];
  let store = stores.find((s) => s.title === STORE_TITLE && !s.published);
  if (store) console.log(`[EXISTS]  draft store "${STORE_TITLE}"`);
  else
    store = mutate(`draft store "${STORE_TITLE}"`, ['platform', 'stores', 'create'], {
      title: STORE_TITLE,
      defaultLanguage: 'en',
      defaultRegion: 'US',
      supportedLanguages: ['en'],
      supportedRegions: ['US'],
    });
  const storeId = store?.storeId ?? '<new-store-id>';
  const inStore = ['--store-id', storeId];

  const hasStore = Boolean(store?.storeId);
  let catalogChanged = !hasStore;
  if (hasStore && read(['platform', 'categories', 'get', '--category-path', '/skins', ...inStore])) console.log('[EXISTS]  category /skins');
  else {
    mutate('category /skins', ['platform', 'categories', 'create', ...inStore], { categoryPath: '/skins', localizationDisplayNames: { en: 'Skins' } });
    catalogChanged = true;
  }

  // ADR 006: three skins per move. The SKU list and each skin's move come from ags-config.ts; AGS keeps the name,
  // description, and price below. Every SKU needs a seed, so code and catalog cannot drift apart.
  for (const sku of Object.keys(AGS_CONFIG.skins)) {
    const seed = SKIN_CATALOG[sku];
    if (!seed) throw new ScriptError(`no catalog seed for ${sku}; add it to SKIN_CATALOG in scripts/ags-setup.mjs`);
    if (hasStore && read(['platform', 'items', 'get-by-sku', '--sku', sku, ...inStore])) {
      console.log(`[EXISTS]  item ${sku}`);
      continue;
    }
    mutate(`item ${sku} (${seed.price} ${C.coin})`, ['platform', 'items', 'create', ...inStore], {
      name: seed.name,
      sku,
      itemType: 'INGAMEITEM',
      entitlementType: 'DURABLE',
      categoryPath: '/skins',
      status: 'ACTIVE',
      listable: true,
      purchasable: true,
      maxCountPerUser: 1,
      localizations: { en: { title: seed.name, description: seed.description } },
      regionData: { US: [{ price: seed.price, currencyCode: C.coin, currencyNamespace: NS, currencyType: 'VIRTUAL' }] },
    });
    catalogChanged = true;
  }

  // AGS: players only ever see the published copy; publishing is what makes the item buyable.
  const published = stores.some((s) => s.published);
  if (published && !catalogChanged) console.log(`[EXISTS]  published store "${STORE_TITLE}"`);
  else mutate(`publish store "${STORE_TITLE}"`, ['platform', 'catalog-changes', 'publish-all', ...inStore]);

  // Phase 1 · rps-web: exact redirect URI for PKCE, and a 5-minute access token so refresh is observable in dev.
  const webId = env('VITE_AB_CLIENT_ID');
  const web = read(['iam', 'clients', 'get', '--client-id', webId]);
  const redirects = String(web?.redirectUri ?? '').split(',').map((u) => u.trim()).filter(Boolean);
  const callback = env('VITE_AB_REDIRECT_URI');
  if (redirects.includes(callback) && web?.oauthAccessTokenExpiration === 300) console.log('[EXISTS]  rps-web redirect URI and 300 s token');
  else
    mutate('rps-web redirect URI + 300 s access token', ['iam', 'clients', 'update', '--client-id', webId], {
      redirectUri: [...new Set([...redirects, callback])].join(','),
      oauthAccessTokenExpiration: 300,
      // AGS: IAM refuses an access-token override without a refresh-token one (errorCode 20002). 24 h keeps sessions usable.
      oauthRefreshTokenExpiration: web?.oauthRefreshTokenExpiration ?? 86_400,
    });

  // Phases 4–6 · rps-backend: the minimum the referee needs, as IAM permission modules.
  // AGS: this namespace rejects custom permission strings ("Invalid custom permission", errorCode 20002); clients get
  // module groups from `ags iam client-config list-permissions`, and the chosen actions apply to every resource in a group.
  // Actions: CREATE=1, READ=2, UPDATE=4. SECURITY: groups and actions below are the narrowest that cover the referee;
  // the Wallet group's UPDATE also covers WALLET:CONFIG and Game Session READ also covers ADMIN:...:SESSION:GAME (catalog limits).
  const modules = [
    { moduleId: 'm_session', selectedGroups: [{ groupId: 'g_game_session', selectedActions: [2] }] }, // read members before accepting a move
    { moduleId: 'm_lobby_friends_presence_and_notifications', selectedGroups: [{ groupId: 'g_notification', selectedActions: [1] }] }, // result notification
    { moduleId: 'm_statistics', selectedGroups: [{ groupId: 'g_user_statistics_value', selectedActions: [4] }] }, // bulk stat increment
    { moduleId: 'm_cloud_save', selectedGroups: [{ groupId: 'g_player_records', selectedActions: [2, 4] }] }, // rps-history, rps-integrity (GET/PUT)
    {
      moduleId: 'm_platform_store',
      selectedGroups: [
        { groupId: 'g_wallet', selectedActions: [4] }, // credit the win reward
        { groupId: 'g_entitlement', selectedActions: [2] }, // check skin ownership
      ],
    },
  ];
  const backendId = env('AB_BACKEND_CLIENT_ID');
  const backend = read(['iam', 'clients', 'get', '--client-id', backendId]);
  const key = (list) =>
    JSON.stringify(
      (list ?? [])
        .flatMap((m) => (m.selectedGroups ?? []).map((g) => `${m.moduleId}/${g.groupId}:${[...(g.selectedActions ?? [])].sort().join(',')}`))
        .sort(),
    );
  if (key(backend?.modulePermissions) === key(modules)) console.log('[EXISTS]  rps-backend permission modules');
  else mutate(`rps-backend permission modules: ${JSON.parse(key(modules)).join(' ')}`, ['iam', 'clients', 'update', '--client-id', backendId], { modulePermissions: modules });

  // Phase 9 · AMS clients (ADR 007), created by the user in Admin Portal (the secret is shown once, there only).
  // rps-ds runs the same referee on AMS VMs, so it gets exactly rps-backend's modules and nothing more.
  // rps-ams-tools stays on the dev machine: AMS:UPLOAD lives in the Dedicated Server Toolkit group (Create, Update;
  // that group's actions also cover fleets and images), and AMS:LOCALDS [Create] registers amssim servers.
  const amsClients = [
    ['rps-ds', 'AB_DS_CLIENT_ID', modules],
    [
      'rps-ams-tools',
      'AB_AMS_TOOLS_CLIENT_ID',
      [
        {
          moduleId: 'm_ams',
          selectedGroups: [
            { groupId: 'g_dedicated_server_toolkit', selectedActions: [1, 4] },
            { groupId: 'g_watchdogs', selectedActions: [1] },
          ],
        },
      ],
    ],
  ];
  for (const [label, idVar, wanted] of amsClients) {
    const id = env(idVar, { required: false });
    if (!id) {
      console.log(`[SKIP]    ${label} permission modules: ${idVar} is empty (create the client first, docs/admin-portal-checklist.md Phase 9)`);
      continue;
    }
    const client = read(['iam', 'clients', 'get', '--client-id', id]);
    if (!client) throw new ScriptError(`${label}: IAM client ${idVar} not found in ${NS}`);
    // SECURITY: both must be confidential clients that only do client_credentials.
    if (client.oauthClientType !== 'Confidential') throw new ScriptError(`${label} must be a Confidential IAM client (is ${client.oauthClientType})`);
    if (key(client.modulePermissions) === key(wanted)) console.log(`[EXISTS]  ${label} permission modules`);
    else mutate(`${label} permission modules: ${JSON.parse(key(wanted)).join(' ')}`, ['iam', 'clients', 'update', '--client-id', id], { modulePermissions: wanted });
  }

  // Phase 11 · Extend apps (ADR 009). AGS: CSM creates one confidential IAM client per app, named extend-<app>, with no
  // permissions; they are set on that IAM client, not on the Extend page. A recreated app leaves its old client behind
  // under the same name (seen 2026-11-27), so the newest one is the app's. rps-house-rules calls no AGS API.
  const extendClients = [
    [
      AGS_CONFIG.extend.liarsTable,
      [
        { moduleId: 'm_session', selectedGroups: [{ groupId: 'g_game_session', selectedActions: [2] }] }, // members, house_rule
        { moduleId: 'm_platform_store', selectedGroups: [{ groupId: 'g_wallet', selectedActions: [2, 4] }] }, // buy-in debit, transaction check
        { moduleId: 'm_lobby_friends_presence_and_notifications', selectedGroups: [{ groupId: 'g_notification', selectedActions: [1] }] }, // rps_table_update
      ],
    ],
    [
      AGS_CONFIG.extend.treasurer,
      [
        { moduleId: 'm_platform_store', selectedGroups: [{ groupId: 'g_wallet', selectedActions: [2, 4] }] }, // payout and refund, transaction check
        { moduleId: 'm_statistics', selectedGroups: [{ groupId: 'g_user_statistics_value', selectedActions: [4] }] }, // rps-wins, rps-matches
        { moduleId: 'm_cloud_save', selectedGroups: [{ groupId: 'g_player_records', selectedActions: [2, 4] }] }, // rps-history
        { moduleId: 'm_lobby_friends_presence_and_notifications', selectedGroups: [{ groupId: 'g_notification', selectedActions: [1] }] }, // rps_table_settled
      ],
    ],
  ];
  const listed = read(['iam', 'clients', 'list']);
  const allClients = Array.isArray(listed) ? listed : (listed?.data ?? []);
  for (const [app, wanted] of extendClients) {
    const label = `extend-${app}`;
    const candidates = allClients.filter((c) => c.clientName === label).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    if (candidates.length === 0) {
      console.log(`[SKIP]    ${label} permission modules: create the Extend app ${app} first (docs/admin-portal-checklist.md Phase 11)`);
      continue;
    }
    if (candidates.length > 1) console.log(`[NOTE]    ${candidates.length} IAM clients named ${label}; using the newest (${candidates[0].createdAt}). The others belong to deleted apps.`);
    const client = candidates[0];
    if (key(client.modulePermissions) === key(wanted)) console.log(`[EXISTS]  ${label} permission modules`);
    else mutate(`${label} permission modules: ${JSON.parse(key(wanted)).join(' ')}`, ['iam', 'clients', 'update', '--client-id', client.clientId], { modulePermissions: wanted });
  }

  console.log(apply ? '\nDone. Verify with the read-only probes in docs/admin-portal-checklist.md.' : '\nNothing was changed. Re-run `pnpm ags:setup --apply --namespace <sandbox>` to create what is missing.');
});
