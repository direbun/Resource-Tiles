/**
 * Resource Bar Tiles  —  main.mjs  (v2 — Tile-native approach)
 * Foundry VTT v13
 *
 * Instead of drawing its own graphics layer, this module:
 *  1. Injects a "Resource Bar" tab into the existing TileConfig sheet.
 *  2. Stores all bar config in the tile's own flags.
 *  3. On every actor update, finds tiles linked to that actor and
 *     redraws them using PIXI directly on the tile's display object —
 *     simulating a depleting bar via a colored rectangle mask/overlay.
 */

const MODULE_ID  = "resource-bar-tiles";
const FLAG_SCOPE = MODULE_ID;
const FLAG_KEY   = "barConfig";

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────

function getPath(obj, path) {
  if (!path || !obj) return undefined;
  return path.split(".").reduce((o, k) => (o != null ? o[k] : undefined), obj);
}

function clamp01(v) { return Math.min(1, Math.max(0, v ?? 0)); }

function hexToInt(hex = "#000000") {
  return parseInt((hex).replace("#", ""), 16);
}

/** Collect all numeric leaf paths from actor.system */
function getNumericPaths(actor) {
  const results = [];
  function walk(obj, prefix) {
    if (!obj || typeof obj !== "object") return;
    for (const [k, v] of Object.entries(obj)) {
      const path = prefix ? `${prefix}.${k}` : k;
      if (v !== null && typeof v === "object" && !Array.isArray(v)) {
        // Check for value/max subobject pattern
        if (typeof v.value === "number") {
          results.push({
            path:  `system.${path}.value`,
            label: path,
            value: v.value,
            max:   typeof v.max === "number" ? v.max : null,
          });
        } else {
          walk(v, path);
        }
      } else if (typeof v === "number") {
        results.push({ path: `system.${path}`, label: path, value: v, max: null });
      }
    }
  }
  walk(actor.system, "");
  return results;
}

/** Compute fill percentage for a given tile's bar config */
function computePct(cfg, tile) {
  if (!cfg?.enabled || !cfg.actorId || !cfg.resourcePath) return 1;
  const actor = game.actors.get(cfg.actorId);
  if (!actor) return 0;
  const val = getPath(actor, cfg.resourcePath);
  const maxPath = cfg.maxPath || cfg.resourcePath.replace(/\.value$/, ".max");
  const max = getPath(actor, maxPath);
  if (typeof val !== "number") return 0;
  if (!max || max === 0) return 1;
  return clamp01(val / max);
}

function getBarConfig(tile) {
  return tile.document?.getFlag(FLAG_SCOPE, FLAG_KEY) ?? null;
}

// ─────────────────────────────────────────────────────────────────────────────
// TileBarRenderer  —  draws the bar overlay on a single Tile's PIXI object
// ─────────────────────────────────────────────────────────────────────────────

const OVERLAY_NAME = "rbt-overlay";

// Tracks active crisis pulse intervals keyed by tile document id
const _crisisIntervals = new Map();

class TileBarRenderer {
  /**
   * Update (or create) the bar overlay on the given Foundry Tile placeable.
   * @param {Tile} tile  The canvas tile placeable
   */
  static update(tile) {
    const cfg = getBarConfig(tile);
    const tileId = tile.document?.id;

    // Clear any existing crisis interval for this tile
    TileBarRenderer._clearCrisis(tileId);

    // Remove overlay if bar is disabled or missing
    if (!cfg?.enabled) {
      TileBarRenderer.remove(tile);
      return;
    }

    const mesh = tile.mesh ?? tile.tile ?? tile;
    if (!mesh) return;

    const w = tile.document.width  ?? tile.w ?? 100;
    const h = tile.document.height ?? tile.h ?? 40;

    // Find or create our overlay container
    let overlay = mesh.getChildByName?.(OVERLAY_NAME);
    if (!overlay) {
      overlay = new PIXI.Container();
      overlay.name = OVERLAY_NAME;
      mesh.addChild(overlay);
    }
    overlay.removeChildren().forEach(c => c.destroy());

    const pct        = computePct(cfg, tile);
    const fillColor  = hexToInt(cfg.colorFill  ?? "#e74c3c");
    const emptyColor = hexToInt(cfg.colorEmpty ?? "#1a1a1a");
    const dir        = cfg.direction ?? "ltr";

    // ── Check crisis state ──────────────────────────────────────
    const crisisEnabled   = cfg.crisisEnabled ?? false;
    const crisisThreshold = (cfg.crisisThreshold ?? 50) / 100;   // stored as 0–100
    const crisisColor     = hexToInt(cfg.crisisColor ?? "#ff8c00");
    const inCrisis        = crisisEnabled && pct <= crisisThreshold && pct > 0;

    // ── Draw helper — renders one frame of the bar ──────────────
    function drawFrame(useAltColor) {
      overlay.removeChildren().forEach(c => c.destroy());

      const g = new PIXI.Graphics();
      overlay.addChild(g);

      // Background
      g.beginFill(emptyColor, 0.82);
      g.drawRect(0, 0, w, h);
      g.endFill();

      // Fill
      const activeFill = inCrisis && useAltColor ? crisisColor : fillColor;
      let fx = 0, fy = 0, fw = w, fh = h;
      switch (dir) {
        case "ltr": fw = w * pct; break;
        case "rtl": fx = w * (1 - pct); fw = w * pct; break;
        case "btt": fy = h * (1 - pct); fh = h * pct; break;
        case "ttb": fh = h * pct; break;
      }
      g.beginFill(activeFill, 1);
      g.drawRect(fx, fy, fw, fh);
      g.endFill();

      // Text
      if (cfg.showText !== false) {
        const actor = game.actors.get(cfg.actorId);
        let label = "";
        if (actor) {
          const val     = getPath(actor, cfg.resourcePath);
          const maxPath = cfg.maxPath || cfg.resourcePath.replace(/\.value$/, ".max");
          const max     = getPath(actor, maxPath);
          const vStr    = typeof val === "number" ? val : "?";
          const mStr    = typeof max === "number" ? `/${max}` : "";
          label = cfg.labelText ? `${cfg.labelText}: ${vStr}${mStr}` : `${vStr}${mStr}`;
        }
        const autoSize = Math.max(10, Math.min(h * 0.58, 28));
        const fs = cfg.fontSize > 0 ? cfg.fontSize : autoSize;
        const textStyle = new PIXI.TextStyle({
          fontFamily:      "Arial Black, Arial, sans-serif",
          fontSize:        fs,
          fontWeight:      "bold",
          fill:            cfg.colorText ?? "#ffffff",
          stroke:          "#000000",
          strokeThickness: Math.max(2, fs / 8),
          align:           "center",
          dropShadow:      true,
          dropShadowBlur:  3,
          dropShadowDistance: 1,
          dropShadowAlpha: 0.6,
        });
        const t = new PIXI.Text(label, textStyle);
        t.anchor.set(0.5, 0.5);
        t.x = w / 2;
        t.y = h / 2;
        overlay.addChild(t);
      }
    }

    // Initial draw
    drawFrame(false);

    // ── Start crisis pulse if needed ────────────────────────────
    // Pulse speed: 1200ms — slow enough to be readable and accessible,
    // fast enough to feel urgent. Never faster than 1 Hz.
    if (inCrisis) {
      const pulseMs = Math.max(1000, (cfg.crisisSpeed ?? 1200));
      let altFrame = false;
      const id = setInterval(() => {
        // Bail if tile or overlay was destroyed
        if (!mesh._destroyed && overlay && !overlay._destroyed) {
          altFrame = !altFrame;
          drawFrame(altFrame);
        } else {
          TileBarRenderer._clearCrisis(tileId);
        }
      }, pulseMs);
      _crisisIntervals.set(tileId, id);
    }
  }

  static _clearCrisis(tileId) {
    if (_crisisIntervals.has(tileId)) {
      clearInterval(_crisisIntervals.get(tileId));
      _crisisIntervals.delete(tileId);
    }
  }

  static remove(tile) {
    TileBarRenderer._clearCrisis(tile.document?.id);
    const mesh = tile.mesh ?? tile.tile ?? tile;
    if (!mesh) return;
    const overlay = mesh.getChildByName?.(OVERLAY_NAME);
    if (overlay) overlay.destroy({ children: true });
  }

  /** Refresh every tile in the current scene linked to actorId. */
  static refreshByActor(actorId) {
    if (!canvas?.scene) return;
    for (const tile of canvas.tiles?.placeables ?? []) {
      const cfg = getBarConfig(tile);
      if (cfg?.actorId === actorId) TileBarRenderer.update(tile);
    }
  }

  /** Refresh all bar tiles in the scene (e.g. on scene load). */
  static refreshAll() {
    if (!canvas?.tiles) return;
    for (const tile of canvas.tiles.placeables) {
      const cfg = getBarConfig(tile);
      if (cfg?.enabled) TileBarRenderer.update(tile);
    }
  }

  /** Stop all intervals (called on canvas teardown). */
  static clearAll() {
    for (const id of _crisisIntervals.values()) clearInterval(id);
    _crisisIntervals.clear();
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// TileConfig sheet injection
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Build the HTML for our tab body.
 * @param {TileDocument} tileDoc
 * @returns {string}
 */
function buildTabHTML(tileDoc) {
  const cfg = tileDoc.getFlag(FLAG_SCOPE, FLAG_KEY) ?? {};

  const actorOpts = game.actors.map(a =>
    `<option value="${a.id}" ${cfg.actorId === a.id ? "selected" : ""}>${a.name}</option>`
  ).join("");

  let pathOpts = "";
  if (cfg.actorId) {
    const actor = game.actors.get(cfg.actorId);
    if (actor) {
      pathOpts = getNumericPaths(actor).map(p => {
        const selected = cfg.resourcePath === p.path ? "selected" : "";
        const valStr   = p.max != null ? `${p.value}/${p.max}` : `${p.value}`;
        return `<option value="${p.path}" ${selected}>${p.label}  (${valStr})</option>`;
      }).join("");
    }
  }

  const pct       = computePct(cfg, { document: tileDoc });
  const fillColor  = cfg.colorFill  ?? "#e74c3c";
  const emptyColor = cfg.colorEmpty ?? "#1a1a1a";
  const textColor  = cfg.colorText  ?? "#ffffff";

  const actor   = cfg.actorId ? game.actors.get(cfg.actorId) : null;
  const val     = actor && cfg.resourcePath ? getPath(actor, cfg.resourcePath) : null;
  const maxPath = cfg.maxPath || (cfg.resourcePath || "").replace(/\.value$/, ".max");
  const max     = actor && maxPath ? getPath(actor, maxPath) : null;
  const previewLabel = val != null ? (max != null ? `${val} / ${max}` : `${val}`) : "—";
  const previewWidth = (pct * 100).toFixed(1) + "%";

  return `<div class="rbt-tab-body">

  <!-- Enable -->
  <div class="rbt-row">
    <label>Enable Bar</label>
    <div class="rbt-check-row">
      <input type="checkbox" name="rbt-enabled" ${cfg.enabled ? "checked" : ""}>
      <span class="${cfg.enabled ? "rbt-enabled-badge" : "rbt-disabled-badge"}">
        <i class="fas fa-${cfg.enabled ? "check" : "times"}"></i>
        ${cfg.enabled ? "Active" : "Disabled"}
      </span>
    </div>
  </div>

  <hr class="rbt-section-rule">

  <!-- Actor -->
  <div class="rbt-row">
    <label>Actor</label>
    <select name="rbt-actorId">
      <option value="">— None —</option>
      ${actorOpts}
    </select>
  </div>

  <!-- Resource dropdown -->
  <div class="rbt-row full">
    <label>Resource</label>
    <select name="rbt-resourcePath" id="rbt-resourcePath-select" size="1">
      <option value="">— Select actor first —</option>
      ${pathOpts}
    </select>
  </div>

  <!-- Custom path -->
  <div class="rbt-row full">
    <label>Custom path <span style="font-weight:400;font-size:10px">(overrides above)</span></label>
    <input type="text" name="rbt-resourcePath-custom"
           placeholder="e.g. system.attributes.hp.value"
           value="${pathOpts && cfg.resourcePath ? "" : (cfg.resourcePath ?? "")}">
  </div>

  <!-- Max path -->
  <div class="rbt-row full">
    <label>Max path <span style="font-weight:400;font-size:10px">(blank = auto)</span></label>
    <input type="text" name="rbt-maxPath"
           placeholder="e.g. system.attributes.hp.max"
           value="${cfg.maxPath ?? ""}">
  </div>

  <!-- Label -->
  <div class="rbt-row">
    <label>Label</label>
    <input type="text" name="rbt-labelText" placeholder="Optional" value="${cfg.labelText ?? ""}">
  </div>

  <hr class="rbt-section-rule">

  <!-- Colors side by side -->
  <div class="rbt-color-pair-row">
    <div class="rbt-color-group">
      <label>Fill color</label>
      <div class="rbt-color-row">
        <input type="color" name="rbt-colorFill-picker" value="${fillColor}">
        <input type="text"  name="rbt-colorFill" value="${fillColor}" maxlength="7">
      </div>
    </div>
    <div class="rbt-color-group">
      <label>Empty color</label>
      <div class="rbt-color-row">
        <input type="color" name="rbt-colorEmpty-picker" value="${emptyColor}">
        <input type="text"  name="rbt-colorEmpty" value="${emptyColor}" maxlength="7">
      </div>
    </div>
  </div>

  <!-- Direction -->
  <div class="rbt-row">
    <label>Direction</label>
    <select name="rbt-direction">
      <option value="ltr" ${(cfg.direction ?? "ltr") === "ltr" ? "selected" : ""}>Fill left → depletes right</option>
      <option value="rtl" ${cfg.direction === "rtl" ? "selected" : ""}>Fill right → depletes left</option>
      <option value="btt" ${cfg.direction === "btt" ? "selected" : ""}>Fill bottom → depletes up</option>
      <option value="ttb" ${cfg.direction === "ttb" ? "selected" : ""}>Fill top → depletes down</option>
    </select>
  </div>

  <hr class="rbt-section-rule">

  <!-- Show text + colors inline -->
  <div class="rbt-row">
    <label>Show value</label>
    <div class="rbt-check-row">
      <input type="checkbox" name="rbt-showText" ${cfg.showText !== false ? "checked" : ""}>
      <span style="font-size:11px">Display current/max on tile</span>
    </div>
  </div>

  <div id="rbt-text-opts" style="${cfg.showText !== false ? "" : "display:none"}">
    <div class="rbt-color-pair-row">
      <div class="rbt-color-group">
        <label>Text color</label>
        <div class="rbt-color-row">
          <input type="color" name="rbt-colorText-picker" value="${textColor}">
          <input type="text"  name="rbt-colorText" value="${textColor}" maxlength="7">
        </div>
      </div>
      <div class="rbt-color-group">
        <label>Font size (0=auto)</label>
        <input type="number" name="rbt-fontSize" min="0" max="200" value="${cfg.fontSize ?? 0}">
      </div>
    </div>
  </div>

  <hr class="rbt-section-rule">

  <!-- Crisis pulse -->
  <div class="rbt-row">
    <label>Crisis pulse</label>
    <div class="rbt-check-row">
      <input type="checkbox" name="rbt-crisisEnabled" ${cfg.crisisEnabled ? "checked" : ""}>
      <span style="font-size:11px">Blink when resource is low</span>
    </div>
  </div>

  <div id="rbt-crisis-opts" style="${cfg.crisisEnabled ? "" : "display:none"}">
    <div class="rbt-row">
      <label>Threshold %</label>
      <div class="rbt-check-row">
        <input type="number" name="rbt-crisisThreshold" min="1" max="99"
               value="${cfg.crisisThreshold ?? 50}" style="width:60px">
        <span style="font-size:11px;color:#888">% or below triggers pulse</span>
      </div>
    </div>
    <div class="rbt-row">
      <label>Pulse color</label>
      <div class="rbt-color-row">
        <input type="color" name="rbt-crisisColor-picker" value="${cfg.crisisColor ?? "#ff8c00"}">
        <input type="text"  name="rbt-crisisColor" value="${cfg.crisisColor ?? "#ff8c00"}" maxlength="7">
      </div>
    </div>
    <div class="rbt-row">
      <label>Pulse speed</label>
      <select name="rbt-crisisSpeed">
        <option value="2000" ${(cfg.crisisSpeed ?? 1200) >= 2000 ? "selected" : ""}>Slow (2 s)</option>
        <option value="1200" ${(cfg.crisisSpeed ?? 1200) === 1200 ? "selected" : ""}>Normal (1.2 s)</option>
        <option value="1000" ${(cfg.crisisSpeed ?? 1200) === 1000 ? "selected" : ""}>Fast (1 s)</option>
      </select>
    </div>
  </div>

  <hr class="rbt-section-rule">
  <div class="rbt-preview-wrap">
    <div style="position:absolute;inset:0;background:${emptyColor}"></div>
    <div class="rbt-preview-fill" id="rbt-preview-fill"
         style="width:${previewWidth};background:${fillColor}"></div>
    <div class="rbt-preview-label" id="rbt-preview-label">${previewLabel}</div>
  </div>

  <!-- Save button lives INSIDE our scrollable panel — always reachable -->
  <button type="button" class="rbt-save-btn" id="rbt-save-btn">
    <i class="fas fa-save"></i> Save Resource Bar
  </button>

</div>`;
}

/**
 * Wire up all interactive listeners inside the injected tab.
 */
function attachTabListeners(panel, tileDoc) {
  // panel is the #rbt-panel div; tab body is inside it
  const tab = panel.querySelector(".rbt-tab-body") ?? panel;

  // Enable badge refresh
  tab.querySelector("[name='rbt-enabled']")?.addEventListener("change", e => {
    const badge = tab.querySelector(".rbt-enabled-badge, .rbt-disabled-badge");
    if (badge) {
      badge.className = e.target.checked ? "rbt-enabled-badge" : "rbt-disabled-badge";
      badge.innerHTML = `<i class="fas fa-${e.target.checked ? "check" : "times"}"></i> ${e.target.checked ? "Active" : "Disabled"}`;
    }
  });

  // Actor change → rebuild path dropdown
  tab.querySelector("[name='rbt-actorId']")?.addEventListener("change", e => {
    const actor = game.actors.get(e.target.value);
    const sel   = tab.querySelector("[name='rbt-resourcePath']");
    if (!sel) return;
    if (!actor) { sel.innerHTML = `<option value="">— Select an actor first —</option>`; return; }
    sel.innerHTML = `<option value="">— Select a resource —</option>` +
      getNumericPaths(actor).map(p => {
        const valStr = p.max != null ? `${p.value}/${p.max}` : `${p.value}`;
        return `<option value="${p.path}">${p.label}  (${valStr})</option>`;
      }).join("");
    _updatePreview(tab, tileDoc);
  });

  // Any field change → refresh preview
  tab.addEventListener("change", () => _updatePreview(tab, tileDoc));
  tab.addEventListener("input",  () => _updatePreview(tab, tileDoc));

  // Color picker ↔ hex text sync
  for (const [pickerName, textName] of [
    ["rbt-colorFill-picker",   "rbt-colorFill"],
    ["rbt-colorEmpty-picker",  "rbt-colorEmpty"],
    ["rbt-colorText-picker",   "rbt-colorText"],
    ["rbt-crisisColor-picker", "rbt-crisisColor"],
  ]) {
    const picker = tab.querySelector(`[name='${pickerName}']`);
    const text   = tab.querySelector(`[name='${textName}']`);
    if (!picker || !text) continue;
    picker.addEventListener("input",  () => { text.value = picker.value; _updatePreview(tab, tileDoc); });
    text.addEventListener("change",   () => { if (/^#[0-9a-f]{6}$/i.test(text.value)) picker.value = text.value; _updatePreview(tab, tileDoc); });
  }

  // Show text toggle
  tab.querySelector("[name='rbt-showText']")?.addEventListener("change", e => {
    const opts = tab.querySelector("#rbt-text-opts");
    if (opts) opts.style.display = e.target.checked ? "" : "none";
  });

  // Crisis toggle
  tab.querySelector("[name='rbt-crisisEnabled']")?.addEventListener("change", e => {
    const opts = tab.querySelector("#rbt-crisis-opts");
    if (opts) opts.style.display = e.target.checked ? "" : "none";
  });

  // ── Inline Save button — always visible inside the scrollable panel ───────
  tab.querySelector("#rbt-save-btn")?.addEventListener("click", async () => {
    const cfg = _readTabValues(tab);
    await tileDoc.setFlag(FLAG_SCOPE, FLAG_KEY, cfg);
    const tile = canvas.tiles?.placeables?.find(t => t.document.id === tileDoc.id);
    if (tile) TileBarRenderer.update(tile);
    ui.notifications.info("Resource Bar saved!", { console: false });
  });
}

function _updatePreview(tab, tileDoc) {
  const cfg = _readTabValues(tab);
  const pct = computePct(cfg, { document: tileDoc });
  const pctPct = (pct * 100).toFixed(1) + "%";
  const fill = tab.querySelector("#rbt-preview-fill");
  const label = tab.querySelector("#rbt-preview-label");

  if (fill) {
    fill.style.background = cfg.colorFill ?? "#e74c3c";
    const dir = cfg.direction ?? "ltr";
    fill.style.cssText = `position:absolute;background:${cfg.colorFill ?? "#e74c3c"};`;
    switch (dir) {
      case "ltr": fill.style.cssText += `left:0;top:0;bottom:0;width:${pctPct};`; break;
      case "rtl": fill.style.cssText += `right:0;top:0;bottom:0;width:${pctPct};`; break;
      case "btt": fill.style.cssText += `bottom:0;left:0;right:0;height:${pctPct};`; break;
      case "ttb": fill.style.cssText += `top:0;left:0;right:0;height:${pctPct};`; break;
    }
  }

  if (label) {
    const actor = cfg.actorId ? game.actors.get(cfg.actorId) : null;
    const val   = actor && cfg.resourcePath ? getPath(actor, cfg.resourcePath) : null;
    const maxPath = cfg.maxPath || (cfg.resourcePath || "").replace(/\.value$/, ".max");
    const max   = actor && maxPath ? getPath(actor, maxPath) : null;
    label.textContent = val != null
      ? (max != null ? `${val} / ${max}` : `${val}`)
      : "—";
  }
}

/** Read all rbt-* fields from the tab and return a config object. */
function _readTabValues(tab) {
  const get  = name => tab.querySelector(`[name='${name}']`);
  const val  = name => get(name)?.value ?? "";
  const chk  = name => get(name)?.checked ?? false;

  const customPath = val("rbt-resourcePath-custom").trim();
  const selectPath = val("rbt-resourcePath");
  const resourcePath = customPath || selectPath;

  return {
    enabled:        chk("rbt-enabled"),
    actorId:        val("rbt-actorId"),
    resourcePath,
    maxPath:        val("rbt-maxPath").trim(),
    labelText:      val("rbt-labelText").trim(),
    colorFill:      val("rbt-colorFill")  || "#e74c3c",
    colorEmpty:     val("rbt-colorEmpty") || "#1a1a1a",
    colorText:      val("rbt-colorText")  || "#ffffff",
    direction:      val("rbt-direction")  || "ltr",
    showText:       chk("rbt-showText"),
    fontSize:       parseInt(val("rbt-fontSize")) || 0,
    crisisEnabled:  chk("rbt-crisisEnabled"),
    crisisThreshold: parseInt(val("rbt-crisisThreshold")) || 50,
    crisisColor:    val("rbt-crisisColor") || "#ff8c00",
    crisisSpeed:    parseInt(val("rbt-crisisSpeed")) || 1200,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Hook: renderTileConfig  —  inject our tab
// ─────────────────────────────────────────────────────────────────────────────

Hooks.on("renderTileConfig", (app, html, _data) => {
  const tileDoc = app.document ?? app.object?.document;
  if (!tileDoc) return;

  // Normalise html to a plain HTMLElement
  const root = html instanceof HTMLElement ? html : html[0];

  // Avoid double-injection on re-renders
  if (root.querySelector("#rbt-nav-btn")) return;

  // ── Find the existing tab nav ─────────────────────────────────────────────
  const nav = root.querySelector("nav.tabs, nav.sheet-tabs, .tabs");
  if (!nav) {
    console.warn("[RBT] Could not find tab nav in TileConfig — dumping root:", root.innerHTML.slice(0, 400));
    return;
  }

  // ── Find where existing tab panels live ──────────────────────────────────
  const existingPanel = root.querySelector(".tab[data-tab]");
  const tabContainer  = existingPanel?.parentElement
    ?? root.querySelector("section.sheet-body, .sheet-body")
    ?? root.querySelector("form")
    ?? root;

  // ── Build our nav button ──────────────────────────────────────────────────
  const tabBtn = document.createElement("a");
  tabBtn.id          = "rbt-nav-btn";
  tabBtn.className   = "item";                 // matches Foundry's own nav items
  tabBtn.style.cursor = "pointer";
  tabBtn.innerHTML   = `<i class="fas fa-bars-progress"></i> Resource Bar`;
  nav.appendChild(tabBtn);

  // ── Build our panel ───────────────────────────────────────────────────────
  const panel = document.createElement("div");
  panel.id        = "rbt-panel";
  panel.className = "tab rbt-panel-hidden";    // hidden by default
  panel.style.cssText = "display:none;";
  panel.innerHTML = buildTabHTML(tileDoc);
  tabContainer.appendChild(panel);

  // ── Manual tab switching ──────────────────────────────────────────────────
  // When our button is clicked:
  //   • hide all Foundry-managed panels + deactivate their nav items
  //   • show our panel + mark our button active
  // When any OTHER nav item is clicked:
  //   • hide our panel + deactivate our button
  tabBtn.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();

    // Deactivate all other nav items
    nav.querySelectorAll(".item.active, .item[data-tab]").forEach(el => el.classList.remove("active"));
    // Hide all other panels
    tabContainer.querySelectorAll(".tab[data-tab], section[data-tab]").forEach(el => {
      el.style.display = "none";
      el.classList.remove("active");
    });

    // Activate ours
    tabBtn.classList.add("active");
    panel.style.display = "";
  });

  // Clicking any OTHER nav item should hide our panel
  nav.querySelectorAll(".item[data-tab], a[data-tab]").forEach(el => {
    el.addEventListener("click", () => {
      tabBtn.classList.remove("active");
      panel.style.display = "none";
    });
  });

  // ── Wire form listeners ───────────────────────────────────────────────────
  attachTabListeners(panel, tileDoc);

  // ── Intercept "Update Tile" / form submit to save our flags ──────────────
  // We capture on the form submit so it fires regardless of which button triggers it
  const form = root.querySelector("form");
  if (form) {
    form.addEventListener("submit", async () => {
      const cfg = _readTabValues(panel);
      // Use a tiny delay so Foundry's own update finishes first
      setTimeout(async () => {
        await tileDoc.setFlag(FLAG_SCOPE, FLAG_KEY, cfg);
        const tile = canvas.tiles?.placeables?.find(t => t.document.id === tileDoc.id);
        if (tile) TileBarRenderer.update(tile);
      }, 150);
    });
  }

  // Also wire the explicit Update Tile button if it's outside the form
  const updateBtn = root.querySelector(".update-tile, [data-action='update']");
  if (updateBtn && !form?.contains(updateBtn)) {
    updateBtn.addEventListener("click", async () => {
      const cfg = _readTabValues(panel);
      await tileDoc.setFlag(FLAG_SCOPE, FLAG_KEY, cfg);
      const tile = canvas.tiles?.placeables?.find(t => t.document.id === tileDoc.id);
      if (tile) TileBarRenderer.update(tile);
    });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// Hooks: canvas / actor update
// ─────────────────────────────────────────────────────────────────────────────

Hooks.on("canvasReady", () => {
  TileBarRenderer.refreshAll();
});

Hooks.on("canvasTearDown", () => {
  TileBarRenderer.clearAll();
});

// After a tile is drawn/placed, check if it needs a bar overlay
Hooks.on("createTile", (tileDoc) => {
  // Slight delay so the placeable exists on canvas
  setTimeout(() => {
    const tile = canvas.tiles?.placeables?.find(t => t.document.id === tileDoc.id);
    if (tile) TileBarRenderer.update(tile);
  }, 100);
});

// After tile flags change (our save), refresh
Hooks.on("updateTile", (tileDoc) => {
  const tile = canvas.tiles?.placeables?.find(t => t.document.id === tileDoc.id);
  if (tile) TileBarRenderer.update(tile);
});

// Tile drawn fresh on canvas (v13 draws tiles via refreshed placeable)
Hooks.on("refreshTile", (tile) => {
  const cfg = getBarConfig(tile);
  if (cfg?.enabled) TileBarRenderer.update(tile);
});

// Actor HP / resource changed
Hooks.on("updateActor", (actor) => {
  TileBarRenderer.refreshByActor(actor.id);
});

// Active effects can change derived stats
for (const hook of ["createActiveEffect", "deleteActiveEffect", "updateActiveEffect"]) {
  Hooks.on(hook, (effect) => {
    if (effect.parent instanceof Actor) TileBarRenderer.refreshByActor(effect.parent.id);
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Init
// ─────────────────────────────────────────────────────────────────────────────

Hooks.on("init", () => {
  console.log("%c[Resource Bar Tiles v2] Ready — open any Tile to configure.", "color:#2ecc71;font-weight:bold");
});

// Global access for macros
window.ResourceBarTiles = { renderer: TileBarRenderer };
