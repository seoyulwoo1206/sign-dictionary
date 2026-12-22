# render.py 가 뽑은 PNG → 앱이 쓰는 WebP, 앱 아이콘
#
#   python tools/mascot/pack.py <PNG 폴더> [아이콘용 큰 PNG]
#
# assets/mascot/<기분>-<단계>.webp        움직이는 그림 (24장, 2초 반복)
# assets/mascot/<기분>-<단계>-still.webp  멈춘 그림 (동작 줄이기)
# assets/mascot/mini-<단계>.webp          여백 없이 자른 작은 그림 (단계 목록, 홈의 성장 막대)
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
SRC = Path(sys.argv[1])
OUT = ROOT / 'assets' / 'mascot'
OUT.mkdir(parents=True, exist_ok=True)
LOOP_MS = {'sleep': 3400, 'sad': 2800, 'think': 2600, 'happy': 2200, 'cheer': 1500}
STILL_AT = {'cheer': 6, 'sad': 5}


def clean(im):
    """적은 샘플로 뽑아 생긴 점 노이즈 지우기 (윤곽·눈·입의 선은 그대로 두는 양방향 필터)"""
    im = im.convert('RGBA'); px = np.asarray(im).astype(np.float32)
    a = px[..., 3:] / 255
    med = np.asarray(im.convert('RGB').filter(ImageFilter.MedianFilter(3))).astype(np.float32)
    rgb = px[..., :3]
    rgb = np.where((np.abs(rgb - med).max(-1, keepdims=True) < 38) & (a > .99), med, rgb)
    num = np.zeros_like(rgb); den = np.zeros_like(a); R = 2
    P = np.pad(rgb, ((R, R), (R, R), (0, 0)), mode='edge'); A = np.pad(a, ((R, R), (R, R), (0, 0)))
    h, w = a.shape[:2]
    for dy in range(-R, R + 1):
        for dx in range(-R, R + 1):
            q = P[R + dy:R + dy + h, R + dx:R + dx + w]
            k = np.exp(-(dx * dx + dy * dy) / 5 - ((q - rgb) ** 2).sum(-1, keepdims=True) / (2 * 15 ** 2)) * A[R + dy:R + dy + h, R + dx:R + dx + w]
            num += q * k; den += k
    out = np.where(den > 1e-3, num / np.maximum(den, 1e-3), rgb)
    return Image.fromarray(np.dstack([out, px[..., 3:]]).clip(0, 255).astype(np.uint8), 'RGBA')


def mini(im, stage):
    x0, y0, x1, y1 = im.getchannel('A').point(lambda v: 255 if v > 150 else 0).getbbox()
    n = max(x1 - x0, y1 - y0) + 8; cx, cy = (x0 + x1) // 2, (y0 + y1) // 2
    im.crop((cx - n // 2, cy - n // 2, cx - n // 2 + n, cy - n // 2 + n)).resize((144, 144), Image.LANCZOS).save(OUT / f'mini-{stage}.webp', quality=86, method=6)


def pack(d):
    frames = [clean(Image.open(p)) for p in sorted(d.glob('*.png'))]
    mood = d.name.split('-')[0]
    ms = round(LOOP_MS.get(mood, 2000) / len(frames))
    frames[0].save(OUT / f'{d.name}.webp', save_all=True, append_images=frames[1:], duration=ms, loop=0, quality=78, alpha_quality=80, method=5, minimize_size=True)
    frames[STILL_AT.get(mood, 2)].resize((240, 240), Image.LANCZOS).save(OUT / f'{d.name}-still.webp', quality=82, method=6)
    if mood == 'wave': mini(frames[8], d.name[-1])
    return f'{d.name} {len(frames)}장 {(OUT / (d.name + ".webp")).stat().st_size // 1024}KB'


def main():
    with ProcessPoolExecutor(8) as ex:
        for line in ex.map(pack, sorted(p for p in SRC.iterdir() if p.is_dir())): print(line)

    if len(sys.argv) > 2:
        big = Image.open(sys.argv[2]).convert('RGBA')
        box = big.getchannel('A').point(lambda v: 255 if v > 200 else 0).getbbox()
        TEAL, CREAM = (15, 118, 110, 255), (247, 245, 240, 255)

        def icon(size, maskable):
            n = 1024
            im = Image.new('RGBA', (n, n), TEAL if maskable else (0, 0, 0, 0)); d = ImageDraw.Draw(im)
            if not maskable: d.rounded_rectangle((0, 0, n - 1, n - 1), 222, fill=TEAL)
            r = int(n * (.36 if maskable else .42)); c = n // 2
            d.ellipse((c - r, c - r, c + r, c + r), fill=CREAM)
            # 얼굴이 크게 보이게: 몸 아래쪽은 동그라미에 맞춰 자른다
            w = int(r * 2 * .92); k = w / (box[2] - box[0])
            o = big.resize((int(big.width * k), int(big.height * k)), Image.LANCZOS)
            x, y = int(c - (box[0] + box[2]) / 2 * k), int(c - r * .93 - box[1] * k)
            layer = Image.new('RGBA', (n, n)); layer.paste(o, (x, y))
            mask = Image.new('L', (n, n)); m = ImageDraw.Draw(mask); m.ellipse((c - r, c - r, c + r, c + r), fill=255); m.rectangle((0, 0, n, c), fill=255)
            im.alpha_composite(Image.composite(layer, Image.new('RGBA', (n, n)), mask))
            return im.resize((size, size), Image.LANCZOS)

        for name, size, m in (('icon-192', 192, False), ('icon-512', 512, False), ('maskable-512', 512, True), ('apple-touch-icon', 180, True)):
            icon(size, m).save(ROOT / 'icons' / f'{name}.png', optimize=True)
        print('icons ok')


if __name__ == '__main__':
    main()
