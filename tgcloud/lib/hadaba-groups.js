import {crypto,structuredClone,TextEncoder} from "./portable.js";
export const PRIVATE_SCOPE = "private";
export const PRIVATE_TITLE = "الخاص / الردود المحفوظة";
export const validScope = value => value === PRIVATE_SCOPE || (typeof value === "string" && /^-\d{1,16}$/.test(value) && Number.isSafeInteger(Number(value)));
export const selectionToken = () => crypto.randomUUID().replaceAll("-", "").slice(0, 12);

// The first transaction after upgrading saves a snapshot of the original state.
// Legacy shared replies become independent copies in each already linked group.
// Their originals stay in the private collection, including historical counters.
export function upgradeGroups(state) {
  const s = structuredClone(state);
  if (s.schemaVersion >= 3) return {state:s, migrated:false};
  if (s.schemaVersion >= 2) return upgradeHelperScopes(s);
  const columns = [1,2,3].includes(s.columns) ? s.columns : 2;
  s.collections = {[PRIVATE_SCOPE]:{title:PRIVATE_TITLE, columns, revision:1}};
  s.selections = {};
  s.nextId = Math.max(s.nextId || 1, ...s.buttons.map(b => b.id + 1));
  const originals = s.buttons.map(b => ({...b, scope:PRIVATE_SCOPE}));
  s.buttons = [...originals];
  for (const [scope,title] of Object.entries(s.groups)) {
    s.collections[scope] = {title, columns, revision:1};
    for (const b of originals) s.buttons.push({...structuredClone(b), id:s.nextId++, scope});
  }
  const groups = Object.keys(s.groups);
  if (s.owner && groups.length === 1) s.selections[s.owner] = {scope:groups[0], token:selectionToken()};
  // Old drafts and callbacks did not carry a group. Never infer their target.
  s.sessions = {};
  s.pages = {};
  s.schemaVersion = 2;
  return upgradeHelperScopes(s);
}

// No implicit access for helpers who previously had global permissions.
// The owner explicitly chooses their collections after this migration.
function upgradeHelperScopes(s) {
  s.adminScopes = {};
  s.adminVersions = {};
  s.nextAdminVersion = 1;
  for (const uid of Object.keys(s.admins)) {
    s.adminScopes[uid] = [];
    s.adminVersions[uid] = s.nextAdminVersion++;
    delete s.selections[uid];
    delete s.sessions[uid];
    delete s.pages[`${uid}:${uid}`];
  }
  s.schemaVersion = 3;
  return {state:s, migrated:true};
}

// force-deploy-1793395923072
