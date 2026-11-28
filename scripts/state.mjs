export const MODULE_ID = "character-selection";
export const CHANNEL = `module.${MODULE_ID}`;

/** Available visual themes. "default" leaves Foundry's own styling untouched. */
export const THEMES = ["default", "fantasy", "scifi", "cyberpunk", "fighting", "jrpg", "retro"];

export function getTheme() {
  const theme = game.settings.get(MODULE_ID, "theme");
  return THEMES.includes(theme) ? theme : "default";
}

const defaultSession = () => ({ active: false, selections: {}, originals: {} });

/* -------------------------------------------- */
/*  Settings access                              */
/* -------------------------------------------- */

/** @returns {{characters: {actorId: string, description: string}[]}} */
export function getConfig() {
  const value = foundry.utils.deepClone(game.settings.get(MODULE_ID, "config") ?? {});
  value.characters ??= [];
  return value;
}

export function saveConfig(config) {
  return game.settings.set(MODULE_ID, "config", config);
}

/** @returns {{active: boolean, selections: Record<string,string>, originals: Record<string,number>}} */
export function getSession() {
  const value = foundry.utils.deepClone(game.settings.get(MODULE_ID, "session") ?? {});
  return { ...defaultSession(), ...value };
}

function saveSession(session) {
  return game.settings.set(MODULE_ID, "session", session);
}

/* -------------------------------------------- */
/*  GM actions                                   */
/* -------------------------------------------- */

/** Start a selection session: make candidates viewable by everyone, then open the screen for players. */
export async function startSession() {
  if (!game.user.isGM) return;
  const { characters } = getConfig();
  const actors = characters.map((c) => game.actors.get(c.actorId)).filter(Boolean);
  if (!actors.length) {
    ui.notifications.warn(game.i18n.localize("CHARSEL.Notify.NoCharacters"));
    return;
  }

  // Players need Observer access to open the sheets of candidates.
  // Remember the original default level so it can be restored afterwards.
  const { OBSERVER } = CONST.DOCUMENT_OWNERSHIP_LEVELS;
  const originals = {};
  for (const actor of actors) {
    const current = actor.ownership?.default ?? 0;
    if (current < OBSERVER) {
      originals[actor.id] = current;
      await actor.update({ ownership: { default: OBSERVER } });
    }
  }

  // The session setting is written only after actors are updated, so players
  // already have access to the actors when their window opens.
  await saveSession({ active: true, selections: {}, originals });
}

/** Conclude: restore permissions, give ownership to choosers, assign characters, end session. */
export async function concludeSession() {
  if (!game.user.isGM) return;
  const session = getSession();
  if (!session.active) return;

  const { OWNER } = CONST.DOCUMENT_OWNERSHIP_LEVELS;
  const updates = new Map();
  const entry = (id) => {
    if (!updates.has(id)) updates.set(id, { _id: id, ownership: {} });
    return updates.get(id);
  };

  for (const [actorId, level] of Object.entries(session.originals)) {
    if (game.actors.has(actorId)) entry(actorId).ownership.default = level;
  }

  const assigned = [];
  for (const [userId, actorId] of Object.entries(session.selections)) {
    if (!game.users.has(userId) || !game.actors.has(actorId)) continue;
    entry(actorId).ownership[userId] = OWNER;
    assigned.push([userId, actorId]);
  }

  if (updates.size) await CONFIG.Actor.documentClass.updateDocuments([...updates.values()]);
  for (const [userId, actorId] of assigned) {
    await game.users.get(userId).update({ character: actorId });
  }

  await saveSession(defaultSession());
  ui.notifications.info(game.i18n.localize("CHARSEL.Notify.Concluded"));
}

/** Cancel: restore permissions and end the session without assigning anything. */
export async function cancelSession() {
  if (!game.user.isGM) return;
  const session = getSession();
  if (!session.active) return;

  const updates = [];
  for (const [actorId, level] of Object.entries(session.originals)) {
    if (game.actors.has(actorId)) updates.push({ _id: actorId, ownership: { default: level } });
  }
  if (updates.length) await CONFIG.Actor.documentClass.updateDocuments(updates);
  await saveSession(defaultSession());
}

/* -------------------------------------------- */
/*  Player -> GM requests (via socket)           */
/* -------------------------------------------- */

/** Called by a player. `actorId = null` clears their selection. */
export function requestSelection(actorId) {
  if (!game.users.activeGM) {
    ui.notifications.error(game.i18n.localize("CHARSEL.Notify.NoGM"));
    return;
  }
  game.socket.emit(CHANNEL, { type: "select", userId: game.user.id, actorId: actorId ?? null });
}

let queue = Promise.resolve();

export function onSocket(data) {
  if (!data?.type) return;
  if (data.type === "rejected") {
    if (data.userId === game.user.id) {
      ui.notifications.warn(game.i18n.localize("CHARSEL.Notify.Taken"));
    }
    return;
  }
  if (data.type === "select" && game.user.isActiveGM) {
    // Serialize requests so two players can't grab the same character at once.
    queue = queue.then(() => processSelect(data)).catch((err) => console.error(MODULE_ID, err));
  }
}

async function processSelect({ userId, actorId }) {
  const session = getSession();
  const user = game.users.get(userId);
  if (!session.active || !user || user.isGM) return;

  if (actorId) {
    const allowed = getConfig().characters.some((c) => c.actorId === actorId);
    if (!allowed || !game.actors.has(actorId)) return;
    const takenByOther = Object.entries(session.selections).some(
      ([uid, aid]) => aid === actorId && uid !== userId
    );
    if (takenByOther) {
      game.socket.emit(CHANNEL, { type: "rejected", userId });
      return;
    }
    session.selections[userId] = actorId;
  } else {
    delete session.selections[userId];
  }
  await saveSession(session);
}
