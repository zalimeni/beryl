"""Make the Home Screen icon source from the owner's badge (apps/web/public/logo.png).

The art is only cropped and scaled, never redrawn. The badge is cropped to its
own outline and scaled so the cook and rolling pin span ART_WIDTH of the square,
centred on cream. Writes icon-pin-1024.png here and logo-icon.png (512px) in
apps/web/public/. With --compare it also writes icon-zoom-compare.png (before
and after in a rounded square, as the Home Screen shows it).

The maskable Android icon uses the same file, shrunk by 1 / ICON_ZOOM in
apps/web/lib/brand/icons.ts, so it stays in the safe zone. If you change
ART_WIDTH, change ICON_ZOOM there to ART_WIDTH / OLD_WIDTH (see below).

Run from anywhere: python3 docs/design-assets/icon.py [--compare]
Needs Pillow and NumPy, which are not repository dependencies.
"""
import os, sys
import numpy as np
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__)) + '/'
PUB = HERE + '../../apps/web/public/'
CREAM = (0xfb, 0xf6, 0xec)
OLD_WIDTH = 0.63  # art width before the zoom (the safe-zone fit): 644px of 1024
ICON_ZOOM = 4 / 3  # must match ICON_ZOOM in apps/web/lib/brand/icons.ts
ART_WIDTH = OLD_WIDTH * ICON_ZOOM  # about 0.84 of the square


def make_icon(logo, size=1024):
    a = logo.getchannel('A').point(lambda v: 255 if v > 8 else 0)
    art = logo.crop(a.getbbox())
    s = ART_WIDTH * size / art.width
    art = art.resize((round(art.width * s), round(art.height * s)), Image.LANCZOS)
    assert art.height <= 0.90 * size, 'art too tall for the square'
    c = Image.new('RGBA', (size, size), CREAM + (255,))
    c.alpha_composite(art, ((size - art.width) // 2, (size - art.height) // 2))
    return c.convert('RGB')


def rounded(im, size):
    im = im.convert('RGB').resize((size, size), Image.LANCZOS)
    m = Image.new('L', (size * 4, size * 4), 0)
    ImageDraw.Draw(m).rounded_rectangle((0, 0, size * 4 - 1, size * 4 - 1), size * 4 * 0.224, fill=255)
    out = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    out.paste(im, (0, 0), m.resize((size, size), Image.LANCZOS))
    return out


if __name__ == '__main__':
    logo = Image.open(PUB + 'logo.png').convert('RGBA')
    big = make_icon(logo)
    big.save(HERE + 'icon-pin-1024.png')
    big.resize((512, 512), Image.LANCZOS).save(PUB + 'logo-icon.png', optimize=True)
    print('icon-pin-1024.png, logo-icon.png: art width', ART_WIDTH)
    if '--compare' in sys.argv:
        before = HERE + 'icon-before-1024.png'
        if os.path.exists(before):
            b = Image.open(before)
            S, G = 240, 32
            sheet = Image.new('RGB', (S * 2 + G * 3, S + G * 2), (96, 96, 104))
            sheet.paste(rounded(b, S), (G, G), rounded(b, S))
            sheet.paste(rounded(big, S), (S + G * 2, G), rounded(big, S))
            sheet.save(HERE + 'icon-zoom-compare.png', optimize=True)
