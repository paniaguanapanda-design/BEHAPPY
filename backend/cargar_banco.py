"""Carga una carpeta de fotos en el banco de las guias Pro (ver behappy/guias.py).

Uso:
    ADMIN_TOKEN=... python cargar_banco.py carpeta_con_fotos [https://behappy-z7zn.onrender.com]

Cada foto se reduce a 1600 px y se sube; la IA del servidor mira la foto y escribe que muestra y de que oficio es.
Las que ya se subieron (mismo nombre de archivo) se apuntan en .subidas.txt dentro de la carpeta y no se repiten.
"""
import base64
import io
import os
import sys
from pathlib import Path

import httpx
from PIL import Image, ImageOps

EXT = {".jpg", ".jpeg", ".png", ".webp"}


def jpeg(path: Path) -> bytes:
    im = ImageOps.exif_transpose(Image.open(path)).convert("RGB")
    im.thumbnail((1600, 1600))
    out = io.BytesIO()
    im.save(out, "JPEG", quality=85)
    return out.getvalue()


def main() -> None:
    if len(sys.argv) < 2 or not os.environ.get("ADMIN_TOKEN"):
        sys.exit(__doc__)
    folder = Path(sys.argv[1])
    base = (sys.argv[2] if len(sys.argv) > 2 else "https://behappy-z7zn.onrender.com").rstrip("/")
    done_file = folder / ".subidas.txt"
    done = set(done_file.read_text().splitlines()) if done_file.exists() else set()
    files = sorted(p for p in folder.iterdir() if p.suffix.lower() in EXT and p.name not in done)
    print(f"{len(files)} fotos por subir")
    with httpx.Client(timeout=120) as hc:
        for p in files:
            r = hc.post(f"{base}/api/admin/bank", headers={"X-Admin-Token": os.environ["ADMIN_TOKEN"]},
                        json={"image_base64": base64.b64encode(jpeg(p)).decode()})
            if r.status_code != 200:
                print(f"ERROR {p.name}: {r.status_code} {r.text[:200]}")
                continue
            j = r.json()
            print(f"ok {p.name} -> {j['img_id']} [{j['category']}] {j['description']}")
            with done_file.open("a") as f:
                f.write(p.name + "\n")


if __name__ == "__main__":
    main()
