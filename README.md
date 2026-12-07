# Theme Contrast Diff

A dependency-free Node CLI that catches contrast regressions in design tokens across light and dark themes. It resolves token aliases and calculates the contrast of translucent text against the **rendered** surface, not against the raw background token. Use it on a design-system change before it reaches a real screen.

## Try it

Requires Node.js 20 or newer. Clone or download the repo, then run:

```sh
node --test
node contrast.mjs demo/before.json
node contrast.mjs demo/after.json --baseline demo/before.json
```

The demo simulates a design change that makes checkout help text translucent in dark mode. The light theme and the checkout amount still pass. The dark checkout help falls from **8.778:1** to **2.546:1** and the comparison exits 1.

## Describe your themes and checks

```json
{
  "themes": {
    "day": {"canvas":"#ffffff", "card":"#101c3812", "ink":"#182135", "label":"$ink"},
    "night": {"canvas":"#121622", "card":"#f1f5ff12", "ink":"#f0f3ff", "label":"$ink"}
  },
  "checks": [
    {"id":"checkout.label","foreground":"label","layers":["canvas","card"],"minimum":4.5}
  ]
}
```

- Use `#RRGGBB` or `#RRGGBBAA`. `$name` resolves a token within the same theme. Invalid colors, dangling aliases and cycles are input errors.
- A check runs against every theme. Its `layers` begin with an opaque canvas; subsequent tokens are solid-color overlays ordered bottom to top. Foreground opacity is composited last. RGB is composited in sRGB, then converted to relative luminance for the WCAG contrast ratio.
- `minimum` defaults to 4.5 for typical text. Set per-check minima for other contrast requirements. Thresholds use unrounded ratios.
- This evaluates the layers you declare. It does not measure screenshots or infer contrast over gradients, images, shadows, browser filters or color spaces beyond sRGB. It is not a complete accessibility audit.

## CI

Compare your candidate file against the spec from the target branch. Stable IDs are namespaced by theme. Use `--json` for machine-readable results with full-precision ratios, previous minima, and per-row gate states.

```sh
node contrast.mjs theme-contrast.json --baseline target-branch.json --json
```

Exit **0**: no blocking finding. Exit **1**: contrast or coverage gate failed. Exit **2**: invalid input or invocation.

Without a baseline, all failures block. With a baseline, new failures, passes that fall below the new minimum, and already-failing checks that worsen or face a stricter minimum block. Known failures remain visible but do not block by themselves. A removed theme or check blocks too, so dropping test coverage cannot silently turn a failed check into a pass. Intentional removals can be incorporated in an explicitly reviewed baseline change.
