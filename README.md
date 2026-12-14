<div align="center">

<img src="src-tauri/icons/icon.png" width="76" alt="PrismEQ">

# PrismEQ

A parametric equalizer frontend for [Equalizer APO](https://sourceforge.net/projects/equalizerapo/) on Windows.

[Download (Windows x64)](https://github.com/Tawreos228/PrismEQ/releases/latest) &middot; [All releases](https://github.com/Tawreos228/PrismEQ/releases) &middot; [Читать по-русски](README.ru.md)

</div>

<br>

<div align="center">
  <img src="docs/screenshots/eq-dark.png" width="820" alt="PrismEQ — Dark theme parametric EQ">
</div>

<br>

Equalizer APO is still the best system-wide EQ engine on Windows, but Peace's AutoIt interface has aged and scatters sliders, graphs, and settings across separate windows. PrismEQ keeps Equalizer APO underneath and replaces the frontend with a compact interactive curve editor built on Tauri (Rust + TypeScript).

## What it does

- **Full Equalizer APO compatibility** — all 12 filter types (`PK`, `LSC`, `HSC`, `LS`, `HS`, `LPQ`, `HPQ`, `LP`, `HP`, `BP`, `NO`, `AP`), per-channel routing (`all`, `L`, `R`, `C`, `LFE`, `RL`, `RR`, `SL`, `SR`), Windows output device selection, and raw pre/post-EQ APO commands (`Crossfeed`, `Delay`, `Stage`, etc.).
- **Interactive parametric graph** — exact RBJ biquad math matched to the active device sample rate, live summed curve, preamp-shifted headroom line with red clipping highlight, and toggleable vertical stems connecting nodes to the summed curve.
- **Squiglink FR mode & target fitting** — switch between `EQ (±dB)` and `FR (30–85 dB, normalized to 60 dB @ 500 Hz)`. Includes IEC 711 target curves (`Harman IE 2019v2`, `Harman OE 2018`, `JM-1`, `IEF Neutral 2023`, `Diffuse Field`) and relative tilts. Load a headphone FR `.txt` measurement from Squiglink / AutoEQ / REW to drag filters directly onto the target or auto-fit 5/7/10 bands using shelves (`LSC`/`HSC`) and peaks (`PK`) within a custom frequency range.
- **Works with or without Peace** — detects existing `.peace` and `.txt` presets from `EqualizerAPO\config` without modifying originals, imports Squiglink/AutoEQ text, and switches `config.txt` between `Prism` and `Peace` in one click.
- **Low overhead** — closing the window unloads WebView2 and leaves only the Rust tray process running (~5–10 MB RAM). Audio processing stays in Equalizer APO even if PrismEQ is closed completely.
- **Daily essentials** — A/B comparison slots, 50-step Undo/Redo, Auto-Preamp anti-clipping, Light and Dark themes, RU/EN UI, single-instance focus, and signed in-app updates.

## Screenshots

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/screenshots/eq-light.png" alt="PrismEQ — Light theme">
      <sub><b>Light theme.</b> Monochrome UI matching the dark theme hierarchy, with automatic preamp anti-clipping and live APO preview.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/screenshots/fr-target.png" alt="PrismEQ — Squiglink FR mode and target fitting">
      <sub><b>FR & Target mode.</b> 30–85 dB Squiglink scale, loaded headphone FR (blue), target curve (dashed), and fitted EQ result (green).</sub>
    </td>
  </tr>
</table>

## Install

1. Install [Equalizer APO](https://sourceforge.net/projects/equalizerapo/) and enable it on your playback device (headphones, DAC, or speakers) in Equalizer APO Configurator.
2. Download and run `PrismEQ_<version>_x64-setup.exe` from [Releases](https://github.com/Tawreos228/PrismEQ/releases/latest) (installs per-user, no admin rights required).
3. Open PrismEQ and click **Connect Prism** in the top bar (or pick **Prism** in the APO switcher if Peace is installed).

> Note: Releases are not Windows Authenticode code-signed yet, so SmartScreen may show an "unrecognized app" prompt on first install (click *More info → Run anyway*). In-app updates are cryptographically verified with Tauri's updater signature.

## Controls

| Action | Shortcut |
| :--- | :--- |
| Add band (`< 90 Hz` → `LSC`, `> 8 kHz` → `HSC`, mid → `PK`) | Double-click on graph |
| Adjust frequency & gain | Drag node |
| Fine adjustment / lock frequency / lock gain | `Shift` / `Alt` / `Ctrl` + drag |
| Adjust Q factor | Mouse wheel |
| Band context menu (type, channel, reset, delete) | Right-click node |
| Toggle EQ bypass | `Space` |
| Undo / Redo | `Ctrl+Z` / `Ctrl+Y` |
| Delete selected band | `Delete` |
| Compare / copy A ↔ B | Left-click / Right-click `A/B` |

## Build from source

Requires Node.js 20+, Rust (MSVC toolchain `x86_64-pc-windows-msvc`), and WebView2 (preinstalled on Windows 10/11).

```powershell
git clone https://github.com/Tawreos228/PrismEQ.git
cd PrismEQ
npm ci

# Run frontend (Vitest) and backend (Cargo) tests
npm test
cargo test --manifest-path src-tauri/Cargo.toml

# Build Windows NSIS installer
npm run tauri -- build --bundles nsis
```

For signed updater releases and feed publishing, see [docs/releases.md](docs/releases.md).

## License

[MIT](LICENSE)
