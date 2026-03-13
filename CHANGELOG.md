# Changelog

## [1.0.0] - 2026-03-13

### Initial Release

- Link any canvas Tile to any numeric actor resource (HP, MP, spell slots, etc.)
- Resource Bar tab injected directly into the existing Tile configuration sheet
- Auto-discovers all numeric attributes on the selected actor
- Custom dot-path input for systems with non-standard resource layouts
- Configurable fill color, empty color, and fill direction (left, right, up, down)
- Optional value/max text overlay with custom color and font size
- Crisis pulse mode: bar blinks between two colors when resource falls below a configurable threshold (slow, accessible pulse — minimum 1 second interval)
- Bars update in real-time on any actor resource change
- Per-scene storage via tile document flags
- Foundry VTT v13 compatible
