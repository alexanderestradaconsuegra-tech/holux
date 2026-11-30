import numpy as np, os, sys, json
from PIL import Image, ImageDraw, ImageFilter

S = sys.argv[1]
BASE = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'hero', 'hero-carta-qr.webp')
OUT = sys.argv[2] if len(sys.argv) > 2 else S + '/out'
os.makedirs(OUT, exist_ok=True)

# esquinas de la pantalla en la foto (TL, TR, BR, BL), en px de 1536x1024
DST = [(756, 96), (1071.5, 81), (1096, 727.5), (781.5, 746)]
SC = 2  # supermuestreo

base = Image.open(BASE).convert('RGB')
BW, BH = base.size


def coeffs(dst, src):
    # mapea puntos de salida (dst) -> entrada (src) para Image.transform PERSPECTIVE
    A, B = [], []
    for (x, y), (X, Y) in zip(dst, src):
        A.append([x, y, 1, 0, 0, 0, -X * x, -X * y]); B.append(X)
        A.append([0, 0, 0, x, y, 1, -Y * x, -Y * y]); B.append(Y)
    return np.linalg.solve(np.array(A, float), np.array(B, float)).tolist()


def warp(img, mode):
    W, H = img.size
    src = [(0, 0), (W, 0), (W, H), (0, H)]
    dst = [(x * SC, y * SC) for x, y in DST]
    return img.transform((BW * SC, BH * SC), Image.PERSPECTIVE, coeffs(dst, src), Image.BICUBIC)


# brillo del vidrio: luminancia de la propia pantalla apagada
lum = np.asarray(base.convert('L')).astype(float)
glow = np.clip((lum - 24) * 1.1, 0, 70)
glow = np.asarray(Image.fromarray(glow.astype('uint8')).filter(ImageFilter.GaussianBlur(3))).astype(float)

bbox = None
for name in ['a', 'b']:
    shot = Image.open(f'{S}/screen_{name}.png').convert('RGB')
    W, H = shot.size
    # máscara redondeada en espacio de la captura
    m = Image.new('L', (W, H), 0)
    ImageDraw.Draw(m).rounded_rectangle([0, 0, W - 1, H - 1], radius=int(W * 0.075), fill=255)
    wr = warp(shot, 'RGB').resize((BW, BH), Image.LANCZOS)
    wm = warp(m, 'L').resize((BW, BH), Image.LANCZOS)
    arr = np.asarray(wr).astype(float)
    arr = np.clip(arr * 0.97 + glow[..., None] * 0.55, 0, 255)
    alpha = np.asarray(wm)
    rgba = np.dstack([arr.astype('uint8'), alpha])
    layer = Image.fromarray(rgba, 'RGBA')
    bb = layer.getchannel('A').point(lambda v: 255 if v > 8 else 0).getbbox()
    bbox = bb if bbox is None else bbox
    layer.crop(bbox).save(f'{OUT}/hero-pantalla-{name}.webp', 'WEBP', quality=86, method=6)
    if name == 'a':
        prev = base.convert('RGBA'); prev.alpha_composite(layer); prev.convert('RGB').save(f'{S}/preview_a.jpg', quality=90)
    if name == 'b':
        prev = base.convert('RGBA'); prev.alpha_composite(layer); prev.convert('RGB').save(f'{S}/preview_b.jpg', quality=90)

base.save(f'{OUT}/hero-carta-qr.webp', 'WEBP', quality=82, method=6)
info = {'bbox': bbox, 'w': BW, 'h': BH}
print(json.dumps(info))
for f in sorted(os.listdir(OUT)):
    print(f, os.path.getsize(f'{OUT}/{f}') // 1024, 'KB')
