import {
  MODULE_ID,
  CHANNEL,
  THEMES,
  getConfig,
  getSession,
  startSession,
  concludeSession,
  cancelSession,
  onSocket
} from "./state.mjs";
import { ConfigApp, GMApp, PlayerApp, openApp, closeApp, refreshApps } from "./apps.mjs";

let wasActive = false;

Hooks.once("init", () => {
  game.settings.register(MODULE_ID, "theme", {
    name: "CHARSEL.Settings.ThemeName",
    hint: "CHARSEL.Settings.ThemeHint",
    scope: "world",
    config: true,
    type: String,
    default: "default",
    choices: Object.fromEntries(THEMES.map((id) => [id, `CHARSEL.Theme.${id}`])),
    onChange: () => refreshApps()
  });

  game.settings.register(MODULE_ID, "config", {
    scope: "world",
    config: false,
    type: Object,
    default: { characters: [] },
    onChange: () => refreshApps()
  });

  game.settings.register(MODULE_ID, "session", {
    scope: "world",
    config: false,
    type: Object,
    default: { active: false, selections: {}, originals: {} },
    onChange: onSessionChange
  });
});

Hooks.once("ready", () => {
  game.socket.on(CHANNEL, onSocket);

  wasActive = getSession().active;
  if (wasActive) openApp(game.user.isGM ? GMApp : PlayerApp);

  // Small API for macros.
  game.modules.get(MODULE_ID).api = {
    openConfig: () => openApp(ConfigApp),
    openSelection: () => openApp(game.user.isGM ? GMApp : PlayerApp),
    startSession,
    concludeSession,
    cancelSession
  };
});

/** Runs on every client whenever the session setting changes. */
function onSessionChange() {
  const active = getSession().active;

  if (active && !wasActive) {
    if (game.user.isGM) {
      closeApp(ConfigApp);
      openApp(GMApp);
    } else {
      openApp(PlayerApp);
    }
  } else if (!active && wasActive) {
    if (game.user.isGM) {
      closeApp(GMApp);
    } else {
      closeApp(PlayerApp);
      // Close sheets of candidates the player no longer has access to.
      for (const { actorId } of getConfig().characters) {
        const actor = game.actors.get(actorId);
        if (actor?.sheet?.rendered && !actor.testUserPermission(game.user, "OBSERVER")) {
          actor.sheet.close();
        }
      }
      ui.notifications.info(game.i18n.localize("CHARSEL.Notify.Ended"));
    }
  }

  wasActive = active;
  refreshApps();
}

/** Add an entry point to the Actors sidebar tab. */
Hooks.on("renderActorDirectory", (app, html) => {
  const root = html instanceof HTMLElement ? html : html?.[0];
  if (!root || root.querySelector(".cs-open-button")) return;

  const button = document.createElement("button");
  button.type = "button";
  button.classList.add("cs-open-button");
  button.innerHTML = `<i class="fa-solid fa-users"></i> ${game.i18n.localize("CHARSEL.Button")}`;
  button.addEventListener("click", () => {
    const active = getSession().active;
    if (game.user.isGM) {
      openApp(active ? GMApp : ConfigApp);
    } else if (active) {
      openApp(PlayerApp);
    } else {
      ui.notifications.info(game.i18n.localize("CHARSEL.Notify.NotActive"));
    }
  });

  const target = root.querySelector(".header-actions") ?? root.querySelector(".directory-header");
  target?.append(button);
});
