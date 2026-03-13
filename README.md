# Resource Bar Tiles

A [Foundry VTT](https://foundryvtt.com/) module for **v13** that lets you link any canvas Tile to an actor resource and have it visually deplete like an RPG health bar — in real time.

---

## Features

- **Tile-native** — works with tiles you already draw on the canvas. No custom tool or layer needed.
- **Any resource** — HP, MP, spell slots, sanity, stamina — anything numeric on any actor.
- **Auto-discovery** — the config tab lists all numeric attributes found on the actor automatically.
- **Custom colors** — choose fill color, empty color, and text color independently.
- **Fill direction** — left-to-right, right-to-left, bottom-to-top, or top-to-bottom.
- **Value text** — optionally display current / max directly on the tile.
- **Crisis pulse** — when a resource drops below a configurable threshold (default 50%), the bar slowly pulses between the fill color and a second "crisis" color. Pulse speed is capped at a minimum of 1 second for accessibility.
- **Live updates** — bars redraw instantly whenever the linked actor's resource changes, from any source (combat tracker, token HUD, macros, active effects).
- **Per-scene** — each scene has its own independent set of configured bars stored as tile flags.

---

## Installation

### From Foundry (recommended)

Paste this manifest URL into **Add-on Modules → Install Module**:

```
https://github.com/direbun/Resource-Tiles/releases/latest/download/module.json
```

### Manual

1. Download `resource-bar-tiles.zip` from the [latest release](https://github.com/direbun/Resource-Tiles/releases/latest).
2. Unzip into your Foundry `Data/modules/` directory so the path is `Data/modules/resource-bar-tiles/module.json`.
3. Restart Foundry, enable the module, and activate it in your world.

---

## How to Use

### 1. Draw a tile

Switch to the **Tiles** layer and draw a rectangle anywhere on the scene — this will become your bar.

### 2. Open the tile config

Double-click the tile to open its configuration sheet.

### 3. Go to the Resource Bar tab

Click the **Resource Bar** tab (added by this module, next to Position / Appearance / Overhead / Triggers).

### 4. Configure

| Setting | Description |
|---|---|
| Enable Bar | Activates the bar overlay on this tile |
| Actor | The actor whose resource this bar tracks |
| Resource | Dropdown of all detected numeric attributes |
| Custom path | Override — type a dot-path manually, e.g. `system.attributes.hp.value` |
| Max path | Optional — auto-detected if path ends in `.value` |
| Label | Optional prefix shown in the text overlay |
| Fill / Empty color | Colors for the filled and depleted portions |
| Direction | Which edge fills from |
| Show value | Render current/max numbers on the tile |
| Crisis pulse | Blink between fill color and a crisis color below a threshold % |

### 5. Save

Click **Save Resource Bar** (the blue button inside the tab). The bar appears on the tile immediately.

---

## System Compatibility

Works with any Foundry game system. Common HP paths:

| System | Path |
|---|---|
| D&D 5e | `system.attributes.hp.value` |
| Pathfinder 2e | `system.attributes.hp.value` |
| Call of Cthulhu 7e | `system.characteristics.hp.value` |
| SWADE | `system.wounds.value` |
| Most others | Use the dropdown — it auto-detects numeric attributes |

---

## For Future Releases

When bumping the version:
1. Update `"version"` and `"download"` URL in `module.json`
2. Add an entry to `CHANGELOG.md`
3. Create a GitHub release tagged `vX.Y.Z`
4. Attach `resource-bar-tiles.zip` to the release

The `manifest` URL in `module.json` always points to `releases/latest/download/module.json`, so Foundry's built-in updater will pick up new versions automatically.

---

## License

MIT — see [LICENSE](LICENSE) for details.
