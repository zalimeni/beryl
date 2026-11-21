"""Makes the six cook pose pictures from the owner's sheet.

Input:  cook-poses-source.jpg (this folder): six drawings, 3 columns x 2 rows, on white.
Ref:    ../../apps/web/public/logo-bust.png (the recoloured bust; the colour reference).
Output: ../../apps/web/public/cook-<pose>.png, 512px square, transparent.

The art is only cropped, scaled, and recoloured. Nothing is redrawn.

For each pose the script:
  1. finds the figure (with her counter line) by flood fill from the sheet's edge,
  2. crops a square around it, at one scale for all six, so her head is the same size,
  3. makes everything outside the outline transparent, with anti-aliased edges,
  4. recolours it region by region to match the bust (see REGIONS), by a smooth shift
     in CIE Lab. A shift keeps the shading. It is not a flat fill,
  5. scales to 512px.
It prints the mean colour of each region before and after, next to the bust's, and the
colour distance (delta E, CIE76) from the bust.

Run it from anywhere:  python3 docs/design-assets/poses.py
Add `--preview /tmp/cook-poses-preview.png` to also write a contact sheet on light and
dark grounds. Needs Pillow, NumPy, and SciPy. Writes no working files.
"""

import os
import sys

import numpy as np
from PIL import Image
from scipy import ndimage as ndi

HERE = os.path.dirname(os.path.abspath(__file__)) + '/'  # this folder
PUBLIC = HERE + '../../apps/web/public/'
SRC = HERE + 'cook-poses-source.jpg'
REF = PUBLIC + 'logo-bust.png'
SIZE = 512
MARGIN = 0.04  # the free space round the art, as a share of the square

# (row, column) of each pose on the sheet.
POSES = {
    'notepad': (0, 0),
    'worried': (0, 1),
    'thumbs-up': (0, 2),
    'book': (1, 0),
    'sheet': (1, 1),
    'welcome': (1, 2),
}

# Green pieces whose centre is above this share of the figure's height are hair. The rest are the dress. The bust has its own value.
HAIR_ABOVE = 0.5
HAIR_ABOVE_REF = 0.58

# White gaps that are closed by the outline but are background, not cap or apron
# (the flood fill cannot reach them). One seed point (x, y) on the sheet for each.
BACKGROUND_GAPS = [(1153, 430)]  # worried: between the raised arm and her head

REGIONS = ['outline', 'hair', 'dress', 'skin', 'pencil', 'white', 'shade']


# ---------------------------------------------------------------- colour helpers
def rgb2hsv(a):
    mx = a.max(-1)
    mn = a.min(-1)
    d = mx - mn
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    m = d > 1e-6
    dd = np.where(m, d, 1)
    hr = ((g - b) / dd) % 6
    hg = (b - r) / dd + 2
    hb = (r - g) / dd + 4
    h = np.where(mx == r, hr, np.where(mx == g, hg, hb))
    h = np.where(m, h, 0) * 60
    s = np.where(mx > 0, d / np.where(mx > 0, mx, 1), 0)
    return h, s, mx


def ss(x, a, b):
    """Smooth step from 0 at a to 1 at b. Works with a > b."""
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


_M = np.array([[0.4124564, 0.3575761, 0.1804375],
               [0.2126729, 0.7151522, 0.0721750],
               [0.0193339, 0.1191920, 0.9503041]])
_WHITE = np.array([0.95047, 1.0, 1.08883])


def rgb2lab(a):
    lin = np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)
    xyz = lin @ _M.T / _WHITE
    f = np.where(xyz > 216 / 24389, np.cbrt(xyz), (24389 / 27 * xyz + 16) / 116)
    return np.stack([116 * f[..., 1] - 16, 500 * (f[..., 0] - f[..., 1]),
                     200 * (f[..., 1] - f[..., 2])], -1)


def lab2rgb(lab):
    fy = (lab[..., 0] + 16) / 116
    fx = fy + lab[..., 1] / 500
    fz = fy - lab[..., 2] / 200
    f = np.stack([fx, fy, fz], -1)
    xyz = np.where(f ** 3 > 216 / 24389, f ** 3, (116 * f - 16) * 27 / 24389) * _WHITE
    lin = xyz @ np.linalg.inv(_M).T
    lin = np.clip(lin, 0, 1)
    return np.where(lin <= 0.0031308, lin * 12.92, 1.055 * lin ** (1 / 2.4) - 0.055)


def hexof(rgb):
    return '#%02x%02x%02x' % tuple(int(round(float(c) * 255)) for c in rgb)


# ---------------------------------------------------------------- region weights
def region_weights(rgb, fg, hair_above):
    """Soft weight (0 to 1) of each region for every pixel. `rgb` is 0..1, HxWx3."""
    h, s, v = rgb2hsv(rgb)
    H, W = v.shape
    w = {}
    # navy outline: very dark, blue
    w['outline'] = ss(v, 0.31, 0.27) * ss(h, 189, 197) * ss(s, 0.3, 0.4)
    # white of the cap, apron, and cuffs; its blue-grey shadows
    w['white'] = ss(s, 0.09, 0.05) * ss(v, 0.88, 0.93)
    w['shade'] = (ss(h, 180, 195) * ss(h, 255, 240) * ss(s, 0.06, 0.1) * ss(s, 0.45, 0.3)
                  * ss(v, 0.5, 0.6) * ss(v, 0.97, 0.9) * (1 - w['white']))
    # skin: warm, light, not saturated like the pencil
    w['skin'] = (ss(h, 5, 12) * ss(h, 40, 33) * ss(s, 0.15, 0.22) * ss(s, 0.62, 0.52)
                 * ss(v, 0.6, 0.7))
    # pencil: orange to yellow, saturated
    w['pencil'] = ss(h, 22, 28) * ss(h, 62, 55) * ss(s, 0.5, 0.6) * ss(v, 0.5, 0.58)
    # the greens, split into hair and dress by the piece they are part of
    green = (ss(h, 148, 158) * ss(h, 205, 196) * ss(s, 0.15, 0.25) * ss(v, 0.17, 0.24)
             * (1 - w['outline']) * (1 - w['white']))
    core = ndi.binary_opening((green > 0.9) & fg, iterations=2)
    lab, n = ndi.label(core)
    cls = np.zeros((H, W), np.int8)  # 1 hair, 2 dress
    if n:
        ys = ndi.center_of_mass(core, lab, range(1, n + 1))
        sizes = ndi.sum(core, lab, range(1, n + 1))
        for i, (cy, _), sz in zip(range(1, n + 1), ys, sizes):
            if sz >= 60:
                cls[lab == i] = 1 if cy < hair_above * H else 2
    _, idx = ndi.distance_transform_edt(cls == 0, return_indices=True)
    near = cls[idx[0], idx[1]]
    dist = ndi.distance_transform_edt(cls == 0)
    near = np.where(dist < 8, near, 0)
    for name, k in (('hair', 1), ('dress', 2)):
        w[name] = ndi.gaussian_filter((near == k).astype(np.float32), 1.0) * green
    for k in w:
        w[k] = (w[k] * fg).astype(np.float32)
    return w


def region_means(lab, w, valid):
    out = {}
    for k in REGIONS:
        m = (w[k] > 0.5) & valid
        out[k] = (lab[m].mean(0), int(m.sum())) if m.sum() > 20 else (None, 0)
    return out


# ---------------------------------------------------------------- the sheet
def load_pose_masks():
    S = np.array(Image.open(SRC).convert('RGB')).astype(np.float32) / 255
    white = S.min(-1) > 0.90
    lab, _ = ndi.label(white)
    edge = np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]])
    seeds = [lab[y, x] for x, y in BACKGROUND_GAPS]
    bg = np.isin(lab, list(set(np.unique(edge)) | set(seeds) - {0}))
    comp, n = ndi.label(~bg, structure=np.ones((3, 3)))
    sizes = ndi.sum(~bg, comp, range(1, n + 1))
    H, W = bg.shape
    found = {}
    for i in np.argsort(sizes)[::-1][:6]:
        cy, cx = ndi.center_of_mass(comp == i + 1)
        found[(int(cy * 2 // H), int(cx * 3 // W))] = i + 1
    return S, bg, comp, found


def unmix_edges(S, bg, fg):
    """Alpha for the pixels along the outline, found by unmixing against white."""
    lum = S.mean(-1) * 255
    o = np.array([0x1f, 0x34, 0x43], np.float32) / 255
    near = ndi.binary_dilation(bg, iterations=4) & ~bg
    a_edge = np.clip((255 - lum) / (255 - o.mean() * 255), 0, 1)
    alpha = np.where(bg, 0.0, 1.0).astype(np.float32)
    alpha[near] = a_edge[near]
    return alpha, near & (a_edge < 1)


def stack_alpha(rgb, alpha, box, side):
    """Crop a side x side square, centred on box, and pad with transparent."""
    y0, y1, x0, x1 = box
    cy, cx = (y0 + y1) // 2, (x0 + x1) // 2
    top, left = cy - side // 2, cx - side // 2
    can = np.zeros((side, side, 4), np.float32)
    H, W = alpha.shape
    sy0, sx0 = max(top, 0), max(left, 0)
    sy1, sx1 = min(top + side, H), min(left + side, W)
    can[sy0 - top:sy1 - top, sx0 - left:sx1 - left, :3] = rgb[sy0:sy1, sx0:sx1]
    can[sy0 - top:sy1 - top, sx0 - left:sx1 - left, 3] = alpha[sy0:sy1, sx0:sx1]
    return can


def downscale(can):
    pm = can.copy()
    pm[..., :3] *= pm[..., 3:4]
    ims = [Image.fromarray(pm[..., i]).resize((SIZE, SIZE), Image.LANCZOS) for i in range(4)]
    p = np.stack([np.array(i) for i in ims], -1)
    al = p[..., 3].clip(0, 1)
    c = p[..., :3] / np.maximum(al[..., None], 1e-4)
    return np.dstack([c.clip(0, 1), al])


def save_png(arr, path):
    Image.fromarray((arr * 255 + 0.5).astype(np.uint8), 'RGBA').save(path)


# ---------------------------------------------------------------- main
def main():
    preview = None
    if '--preview' in sys.argv:
        preview = sys.argv[sys.argv.index('--preview') + 1]

    # reference: the bust
    ref = np.array(Image.open(REF).convert('RGBA')).astype(np.float32) / 255
    ref_fg = ref[..., 3] > 0.98
    ref_valid = ndi.binary_erosion(ref_fg, iterations=3)
    ref_lab = rgb2lab(ref[..., :3])
    ref_w = region_weights(ref[..., :3], ref_fg, HAIR_ABOVE_REF)
    ref_mean = region_means(ref_lab, ref_w, ref_valid)

    S, bg, comp, found = load_pose_masks()
    alpha_all, sel_all = unmix_edges(S, bg, ~bg)
    outline_ref = lab2rgb(ref_mean['outline'][0])

    # one scale for all six: the side of the square is set by the largest figure
    boxes = {}
    for name, key in POSES.items():
        sl = ndi.find_objects((comp == found[key]).astype(np.int8))[0]
        boxes[name] = (sl[0].start, sl[0].stop, sl[1].start, sl[1].stop)
    side = int(round(max(max(b[1] - b[0], b[3] - b[2]) for b in boxes.values()) / (1 - 2 * MARGIN)))

    results = {}
    rows = []
    for name, key in POSES.items():
        mine = comp == found[key]
        fg = mine
        alpha = np.where(mine, alpha_all, 0).astype(np.float32)
        sel = sel_all & mine
        valid = ndi.binary_erosion(fg, iterations=4)
        lab = rgb2lab(S)
        # Green pieces whose centre is in the top part of the figure are hair.
        y0, y1, x0, x1 = boxes[name]
        hair_above = (y0 + HAIR_ABOVE * (y1 - y0)) / S.shape[0]
        w = region_weights(S, fg, hair_above)
        src_mean = region_means(lab, w, valid)

        # smooth shift: add each region's Lab delta, weighted by the region's soft mask
        shifted = lab.copy()
        for k in REGIONS:
            if src_mean[k][0] is None or ref_mean[k][0] is None:
                continue
            shifted += w[k][..., None] * (ref_mean[k][0] - src_mean[k][0])
        out_rgb = lab2rgb(shifted).astype(np.float32)
        out_rgb[sel] = outline_ref  # edge pixels take the outline colour
        results[name] = (S, out_rgb, alpha, boxes[name], w, src_mean)

        # after: measure again on the result, from scratch
        w2 = region_weights(out_rgb, fg, hair_above)
        after = region_means(rgb2lab(out_rgb), w2, valid)
        rows.append((name, src_mean, after))

    # report
    print('region     pose        n   before   after  ref(bust)   dE before -> after')
    worst = 0.0
    for name, before, after in rows:
        for k in REGIONS:
            rm = ref_mean[k][0]
            if before[k][0] is None or after[k][0] is None:
                print('%-10s %-10s  (too few pixels)' % (k, name))
                continue
            d0 = float(np.linalg.norm(before[k][0] - rm))
            d1 = float(np.linalg.norm(after[k][0] - rm))
            worst = max(worst, d1)
            print('%-10s %-10s %6d  %s %s %s  %5.1f -> %4.1f' % (
                k, name, before[k][1], hexof(lab2rgb(before[k][0])), hexof(lab2rgb(after[k][0])),
                hexof(lab2rgb(rm)), d0, d1))
    print('worst delta E after: %.1f' % worst)

    # write
    outs = {}
    for name, (S_, rgb, alpha, box, w, _) in results.items():
        can = stack_alpha(rgb, alpha, box, side)
        img = downscale(can)
        save_png(img, PUBLIC + 'cook-%s.png' % name)
        outs[name] = img
    print('wrote', ', '.join('cook-%s.png' % n for n in outs))

    if preview:
        cell = 320
        grounds = [(255, 255, 255), (0x16, 0x1c, 0x22)]
        sheet = Image.new('RGB', (cell * 6, cell * 2), (255, 255, 255))
        for gi, g in enumerate(grounds):
            for i, (name, img) in enumerate(outs.items()):
                tile = Image.new('RGBA', (cell, cell), g + (255,))
                im = Image.fromarray((img * 255 + 0.5).astype(np.uint8), 'RGBA').resize((cell, cell), Image.LANCZOS)
                tile.alpha_composite(im)
                sheet.paste(tile.convert('RGB'), (i * cell, gi * cell))
        sheet.save(preview)


if __name__ == '__main__':
    main()
