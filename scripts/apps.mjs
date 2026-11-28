import {
  MODULE_ID,
  THEMES,
  getTheme,
  getConfig,
  saveConfig,
  getSession,
  startSession,
  concludeSession,
  cancelSession,
  requestSelection
} from "./state.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
const TEMPLATE = (name) => `modules/${MODULE_ID}/templates/${name}.hbs`;

/* -------------------------------------------- */
/*  Singleton helpers                            */
/* -------------------------------------------- */

const instances = new Map();

export function openApp(cls) {
  let app = instances.get(cls);
  if (!app) {
    app = new cls();
    instances.set(cls, app);
  }
  app.render({ force: true });
  return app;
}

export function closeApp(cls) {
  const app = instances.get(cls);
  if (app?.rendered) app.close();
}

export function refreshApps() {
  for (const app of instances.values()) {
    if (!app.rendered) continue;
    app.syncFromDom?.();
    app.render();
  }
}

function viewSheet(actorId) {
  game.actors.get(actorId)?.sheet?.render(true);
}

/** Put the current theme's classes on a window's root element. */
function applyTheme(app) {
  const el = app.element;
  if (!el) return;
  for (const cls of [...el.classList]) {
    if (cls.startsWith("cs-theme-")) el.classList.remove(cls);
  }
  const theme = getTheme();
  el.classList.toggle("cs-themed", theme !== "default");
  if (theme !== "default") el.classList.add(`cs-theme-${theme}`);
}

/** Options for the theme dropdown shown in GM windows. */
function themeContext() {
  const current = getTheme();
  return THEMES.map((id) => ({
    id,
    label: game.i18n.localize(`CHARSEL.Theme.${id}`),
    selected: id === current
  }));
}

function bindThemeSelect(app) {
  const select = app.element?.querySelector(".cs-theme-select");
  if (!select || select.dataset.bound) return;
  select.dataset.bound = "1";
  select.addEventListener("change", () => game.settings.set(MODULE_ID, "theme", select.value));
}

/** Card data shared by the player and GM windows. */
function buildCards() {
  const { characters } = getConfig();
  const { selections } = getSession();
  const cards = [];
  for (const c of characters) {
    const actor = game.actors.get(c.actorId);
    if (!actor) continue;
    const holderId = Object.keys(selections).find((uid) => selections[uid] === c.actorId);
    const holder = holderId ? game.users.get(holderId) : null;
    cards.push({
      actorId: actor.id,
      name: actor.name,
      img: actor.img,
      description: c.description ?? "",
      mine: holderId === game.user.id,
      taken: !!holderId && holderId !== game.user.id,
      holderName: holder?.name ?? null
    });
  }
  return cards;
}

/* -------------------------------------------- */
/*  GM: configuration                            */
/* -------------------------------------------- */

export class ConfigApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "character-selection-config",
    classes: ["character-selection"],
    position: { width: 560, height: "auto" },
    window: { title: "CHARSEL.Config.Title", icon: "fa-solid fa-users", resizable: true },
    actions: {
      add: ConfigApp.#onAdd,
      remove: ConfigApp.#onRemove,
      save: ConfigApp.#onSave,
      start: ConfigApp.#onStart,
      openControl: ConfigApp.#onOpenControl
    }
  };

  static PARTS = { main: { template: TEMPLATE("config") } };

  /** In-memory working copy of the character list. */
  #entries = null;

  async _prepareContext() {
    this.#entries ??= getConfig().characters;
    const used = new Set(this.#entries.map((e) => e.actorId));

    const entries = this.#entries.map((e) => {
      const actor = game.actors.get(e.actorId);
      return {
        actorId: e.actorId,
        name: actor?.name ?? game.i18n.localize("CHARSEL.Config.Missing"),
        img: actor?.img ?? "icons/svg/mystery-man.svg",
        description: e.description ?? ""
      };
    });

    const available = game.actors.contents
      .filter((a) => !used.has(a.id))
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((a) => ({ id: a.id, label: `${a.name} (${a.type})` }));

    return { active: getSession().active, entries, available, themes: themeContext() };
  }

  _onRender() {
    applyTheme(this);
    bindThemeSelect(this);
    const zone = this.element.querySelector(".cs-config");
    if (!zone || zone.dataset.bound) return;
    zone.dataset.bound = "1";
    zone.addEventListener("dragover", (ev) => ev.preventDefault());
    zone.addEventListener("drop", (ev) => this.#onDrop(ev));
  }

  _onClose() {
    this.#entries = null;
  }

  /** Copy textarea values into the working copy (called before any re-render). */
  syncFromDom() {
    if (!this.#entries || !this.element) return;
    for (const li of this.element.querySelectorAll(".cs-entry")) {
      const entry = this.#entries.find((e) => e.actorId === li.dataset.actorId);
      const field = li.querySelector("textarea");
      if (entry && field) entry.description = field.value;
    }
  }

  #addActor(actor) {
    if (!actor || this.#entries.some((e) => e.actorId === actor.id)) return;
    this.#entries.push({ actorId: actor.id, description: "" });
  }

  async #onDrop(event) {
    event.preventDefault();
    let data;
    try {
      data = JSON.parse(event.dataTransfer.getData("text/plain"));
    } catch {
      return;
    }
    if (data?.type !== "Actor" || !data.uuid) return;
    const actor = await fromUuid(data.uuid);
    if (!actor) return;
    if (actor.pack || !game.actors.has(actor.id)) {
      ui.notifications.warn(game.i18n.localize("CHARSEL.Notify.ImportFirst"));
      return;
    }
    this.syncFromDom();
    this.#addActor(actor);
    this.render();
  }

  static #onAdd() {
    this.syncFromDom();
    const select = this.element.querySelector(".cs-add-select");
    this.#addActor(game.actors.get(select?.value));
    this.render();
  }

  static #onRemove(event, target) {
    this.syncFromDom();
    const id = target.dataset.actorId;
    this.#entries = this.#entries.filter((e) => e.actorId !== id);
    this.render();
  }

  async #save() {
    this.syncFromDom();
    const characters = this.#entries.map((e) => ({
      actorId: e.actorId,
      description: (e.description ?? "").trim()
    }));
    await saveConfig({ characters });
  }

  static async #onSave() {
    await this.#save();
    ui.notifications.info(game.i18n.localize("CHARSEL.Notify.Saved"));
  }

  static async #onStart() {
    await this.#save();
    await startSession();
  }

  static #onOpenControl() {
    openApp(GMApp);
  }
}

/* -------------------------------------------- */
/*  GM: live control window                      */
/* -------------------------------------------- */

export class GMApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "character-selection-gm",
    classes: ["character-selection"],
    position: { width: 720, height: 640 },
    window: { title: "CHARSEL.GM.Title", icon: "fa-solid fa-users", resizable: true },
    actions: {
      viewSheet: GMApp.#onViewSheet,
      conclude: GMApp.#onConclude,
      cancel: GMApp.#onCancel
    }
  };

  static PARTS = { main: { template: TEMPLATE("gm") } };

  async _prepareContext() {
    const { selections } = getSession();
    const cards = buildCards();
    const players = game.users
      .filter((u) => !u.isGM)
      .map((u) => {
        const actor = game.actors.get(selections[u.id]);
        return { name: u.name, active: u.active, choice: actor?.name ?? null };
      });
    return { cards, players, themes: themeContext() };
  }

  _onRender() {
    applyTheme(this);
    bindThemeSelect(this);
  }

  static #onViewSheet(event, target) {
    viewSheet(target.dataset.actorId);
  }

  static async #onConclude() {
    const { selections } = getSession();
    const pending = game.users.filter((u) => !u.isGM && !selections[u.id]).map((u) => u.name);
    let content = `<p>${game.i18n.localize("CHARSEL.GM.ConcludeConfirm")}</p>`;
    if (pending.length) {
      content += `<p><strong>${game.i18n.format("CHARSEL.GM.ConcludePending", {
        names: foundry.utils.escapeHTML(pending.join(", "))
      })}</strong></p>`;
    }
    const ok = await foundry.applications.api.DialogV2.confirm({
      window: { title: game.i18n.localize("CHARSEL.GM.Conclude") },
      content,
      yes: { default: true },
      rejectClose: false
    });
    if (ok) await concludeSession();
  }

  static async #onCancel() {
    const ok = await foundry.applications.api.DialogV2.confirm({
      window: { title: game.i18n.localize("CHARSEL.GM.Cancel") },
      content: `<p>${game.i18n.localize("CHARSEL.GM.CancelConfirm")}</p>`,
      rejectClose: false
    });
    if (ok) await cancelSession();
  }
}

/* -------------------------------------------- */
/*  Player window                                */
/* -------------------------------------------- */

export class PlayerApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "character-selection-player",
    classes: ["character-selection"],
    position: { width: 720, height: 640 },
    window: { title: "CHARSEL.Player.Title", icon: "fa-solid fa-users", resizable: true },
    actions: {
      viewSheet: PlayerApp.#onViewSheet,
      select: PlayerApp.#onSelect,
      deselect: PlayerApp.#onDeselect
    }
  };

  static PARTS = { main: { template: TEMPLATE("player") } };

  async _prepareContext() {
    return { cards: buildCards() };
  }

  _onRender() {
    applyTheme(this);
  }

  static #onViewSheet(event, target) {
    viewSheet(target.dataset.actorId);
  }

  static #onSelect(event, target) {
    requestSelection(target.dataset.actorId);
  }

  static #onDeselect() {
    requestSelection(null);
  }
}
