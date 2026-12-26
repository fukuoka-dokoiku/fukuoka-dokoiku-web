#!/usr/bin/env python3
"""写真の小さい版（幅360px・720px）を .thumbs/ に作る。サイト公開の前に GitHub Actions で実行する。

Muse が置くのは元の写真（photos/<id>/01.jpg など）だけでよい。build.mjs は .thumbs/ に小さい版があれば
srcset で使い、無ければ元の写真だけを使う（手元でこのスクリプトを動かさなくてもサイトは作れる）。
必要なもの: Pillow（pip install pillow）
"""
import os, sys, glob
from PIL import Image, ImageOps

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, '.thumbs')
WIDTHS = (360, 720)
SOURCES = ['photos/*/*.jpg', 'assets/area/*.jpg', 'assets/genre/*.jpg', 'assets/hero-*.jpg']

import json
made = skipped = 0
widths = {}
for pattern in SOURCES:
    for src in sorted(glob.glob(os.path.join(ROOT, pattern))):
        rel = os.path.relpath(src, ROOT)[:-4]
        try:
            im = None
            with Image.open(src) as probe:
                o = ImageOps.exif_transpose(probe).width
            widths[rel] = o
            for w in WIDTHS:
                dst = os.path.join(OUT, f'{rel}-w{w}.jpg')
                if os.path.exists(dst) and os.path.getmtime(dst) >= os.path.getmtime(src):
                    skipped += 1
                    continue
                if im is None:
                    im = ImageOps.exif_transpose(Image.open(src)).convert('RGB')
                if im.width <= w:  # 元より大きくはしない
                    continue
                os.makedirs(os.path.dirname(dst), exist_ok=True)
                h = round(im.height * w / im.width)
                im.resize((w, h), Image.LANCZOS).save(dst, 'JPEG', quality=76, optimize=True, progressive=True)
                made += 1
        except Exception as e:  # 壊れた写真があっても公開は止めない（元の写真で表示される）
            print(f'⚠ {rel}: {e}', file=sys.stderr)
os.makedirs(OUT, exist_ok=True)
with open(os.path.join(OUT, 'widths.json'), 'w') as f:
    json.dump(widths, f)
print(f'✓ 写真の小さい版: {made}枚作成、{skipped}枚は作成済み')
