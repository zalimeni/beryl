# Design assets

Source artwork and spares. These files are inputs, not files the app serves. The owner drew the art; the files here are crops, scales, and recolours of it.

| File                    | What it is                                                                                                                                                                                                                                                       |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `logo-bust-source.jpg`  | The cook, head and shoulders, on white. The original source for the bust.                                                                                                                                                                                        |
| `bust-final.png`        | The "empty counter" bust at 1024px, recoloured to the palette with skin matched to the badge. Source of `logo-bust.png`.                                                                                                                                         |
| `bust-shifted-a.png`    | Spare: an earlier recolour of the bust, with the colours shifted.                                                                                                                                                                                                |
| `bust-shifted-b.png`    | Spare: a second shifted recolour.                                                                                                                                                                                                                                |
| `mark-wide-a.png`       | The wide circle mark, 1024px. Source of `logo-mark.png`. (Not copied here: it is the file the app serves, scaled.)                                                                                                                                               |
| `mark-wide-b.png`       | Spare: the bust in a cream circle with the badge's ring weight, as an alternative app bar mark.                                                                                                                                                                  |
| `icon-pin-1024.png`     | The rolling-pin badge on cream, 1024px, zoomed so the art spans about 84 percent of the width. Made by `icon.py`. Source of `logo-icon.png`.                                                                                                                     |
| `icon-mark-1024.png`    | Spare: the circle mark on cream, as an alternative install icon.                                                                                                                                                                                                 |
| `bust.py`               | Makes the bust variants from `logo-bust-source.jpg`.                                                                                                                                                                                                             |
| `marks.py`              | Makes the wide marks and the circle-mark icon source from the badge and the bust.                                                                                                                                                                                |
| `cook-poses-source.jpg` | The owner's sheet of six poses of the cook, on white, 3 columns by 2 rows: notepad, worried, thumbs-up (row 1); book, sheet, welcome (row 2). The source for the `cook-<pose>.png` files.                                                                        |
| `poses.py`              | Makes the six `cook-<pose>.png` files in `apps/web/public/` from the sheet. Crops, makes transparent, and recolours to the bust. Prints the colour match.                                                                                                        |
| `icon.py`               | Crops the badge (`logo.png`) to its outline, scales it to about 84 percent of the width on cream, and writes `icon-pin-1024.png` and `logo-icon.png`. With `--compare` it also writes `icon-zoom-compare.png` from an `icon-before-1024.png` you keep beside it. |
| `icon-zoom-compare.png` | Before and after of the Home Screen icon zoom (issue 327), in a rounded square.                                                                                                                                                                                  |
| `sheet.py`              | Makes a contact sheet to compare the variants.                                                                                                                                                                                                                   |

The scripts find their files relative to their own folder, so run them from anywhere: `python3 docs/design-assets/bust.py`. They read the source and the app's `public/` folder and write their results into this folder. `poses.py` writes the six pictures straight into `apps/web/public/` and writes no working files. Run `python3 docs/design-assets/poses.py --preview /tmp/cook-poses-preview.png` for a contact sheet on light and dark grounds. `bust.py` also leaves `.npy` working files here; do not commit those. They need Pillow, NumPy, and SciPy, which are not repository dependencies.

## What the app serves

All in `apps/web/public/`:

| Served file       | Size  | Made from               | Used for                                                     |
| ----------------- | ----- | ----------------------- | ------------------------------------------------------------ |
| `logo.png`        | 512px | The owner's badge       | Sign-in, confirm, and About                                  |
| `logo-mark.png`   | 256px | `mark-wide-a.png`       | The app bar and the tab icons                                |
| `logo-bust.png`   | 512px | `bust-final.png`        | Not found, no access, empty states, and invitations          |
| `logo-icon.png`   | 512px | `icon-pin-1024.png`     | The Home Screen, install, and maskable icons                 |
| `cook-<pose>.png` | 512px | `cook-poses-source.jpg` | The six poses: error, not found, empty states, Import, About |

See "Logo and the cook" in [design.md](../design.md) for the rules.
