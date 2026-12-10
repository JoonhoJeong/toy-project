# Design

Where design work starts. Decision contracts in `docs/decisions/` own every
rule; this file holds values and points at the contract that owns each element.

## Values

Source: `app/globals.css`. Update this section when that source changes. The app ships one dark theme (`:root` and `.dark` share the same values).

| Token | Value |
| --- | --- |
| `background` | `oklch(0.14 0.03 270)` |
| `foreground` | `oklch(0.97 0.012 200)` |
| `card` | `oklch(1 0 0 / 5%)` |
| `popover` | `oklch(0.2 0.04 275)` |
| `primary` | `oklch(0.86 0.12 180)` |
| `primary-foreground` | `oklch(0.16 0.04 220)` |
| `secondary` | `oklch(1 0 0 / 8%)` |
| `muted` | `oklch(1 0 0 / 7%)` |
| `muted-foreground` | `oklch(0.74 0.03 250)` |
| `accent` | `oklch(0.72 0.15 295 / 22%)` |
| `destructive` | `oklch(0.72 0.19 5)` |
| `border` | `oklch(1 0 0 / 10%)` |
| `input` | `oklch(1 0 0 / 14%)` |
| `ring` | `oklch(0.86 0.12 180)` |
| `aurora` | `linear-gradient(90deg, oklch(0.86 0.12 180), oklch(0.74 0.15 285), oklch(0.76 0.17 340))` |

Text roles: `font-sans` for body and headings, `font-mono` (Geist Mono) for numbers and labels.
Radius and spacing: `--radius` is `1rem`; `radius-sm` through `radius-4xl` scale from it (0.6× to 2.6×).

## Components

Source: `components/ui/`. Update this section when it changes.

- `Alert`
- `Badge`
- `Button`
- `Card`
- `Empty`
- `Skeleton`
- `Slider`

## Rejected patterns

- Custom markup for general UI that shadcn already provides → [ui-composition](docs/decisions/ui-composition.md)
- Per-screen arbitrary colors instead of semantic tokens → [ui-composition](docs/decisions/ui-composition.md)
- Hiding content or actions on narrow screens instead of stacking → [ui-composition](docs/decisions/ui-composition.md)
- Altitude on asteroids in the space or radar view → [radar-rendering](docs/decisions/radar-rendering.md)
- `@react-three/fiber` or `@react-three/drei` for the 3D view → [radar-rendering](docs/decisions/radar-rendering.md)
- Real-looking direction without a staged-direction notice → [radar-rendering](docs/decisions/radar-rendering.md)

## Map

- Panels, buttons, badges, list, playback controls, loading/empty/error states → [ui-composition](docs/decisions/ui-composition.md)
- Page shell, gutters, narrow-screen stacking → [ui-composition](docs/decisions/ui-composition.md)
- Radar display modes (space view, radar view, 3D view) → [radar-rendering](docs/decisions/radar-rendering.md)
- Distance rings and log distance scale → [radar-rendering](docs/decisions/radar-rendering.md)
- Asteroid direction, 3D-view altitude, and their staged-value notice → [radar-rendering](docs/decisions/radar-rendering.md)
- Asteroid size (enlarged display) → [radar-rendering](docs/decisions/radar-rendering.md)
- Sun, planets, and moon backdrop → [radar-rendering](docs/decisions/radar-rendering.md)
- Timelapse flyby path and its approximation notice → [radar-rendering](docs/decisions/radar-rendering.md)
