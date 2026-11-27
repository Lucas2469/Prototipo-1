#!/usr/bin/env python3
"""
Arma el paquete descargable del asistente de cámaras para la web publicada:
    public/descargas/asistente-camaras.zip

Contiene el asistente (agent.py + secret_store.py), la cámara simulada, el instalador para Windows
(vision/paquete_asistente/) y, si existe, el video de prueba parking_test.mp4.

Hay que volver a correrlo cada vez que cambie alguno de esos archivos (la prueba
test_paquete_asistente.py avisa si el .zip quedó desactualizado):
    .\\venv\\Scripts\\python.exe empaquetar_asistente.py
"""
from __future__ import annotations

import argparse
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
OUT = HERE.parent / "public" / "descargas" / "asistente-camaras.zip"
CODE = ["agent.py", "secret_store.py", "camara_simulada.py"]
EXTRAS = ["instalar.bat", "desinstalar.bat", "iniciar-camara-simulada.bat", "LEEME.txt"]
VIDEO = "parking_test.mp4"
FIXED_TIME = (2026, 1, 1, 0, 0, 0)  # fecha fija: el .zip no cambia si no cambian los archivos


def members(include_video: bool = True) -> dict[str, Path]:
    files = {name: HERE / name for name in CODE}
    files.update({name: HERE / "paquete_asistente" / name for name in EXTRAS})
    if include_video and (HERE / VIDEO).is_file():
        files[VIDEO] = HERE / VIDEO
    return files


def build(out: Path = OUT, include_video: bool = True) -> Path:
    out.parent.mkdir(parents=True, exist_ok=True)
    tmp = out.with_suffix(".tmp")
    with zipfile.ZipFile(tmp, "w") as zf:
        for name, path in sorted(members(include_video).items()):
            info = zipfile.ZipInfo(f"asistente-camaras/{name}", FIXED_TIME)
            info.compress_type = zipfile.ZIP_STORED if name.endswith(".mp4") else zipfile.ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            zf.writestr(info, path.read_bytes())
    tmp.replace(out)
    return out


def main() -> None:
    parser = argparse.ArgumentParser(description="Arma public/descargas/asistente-camaras.zip")
    parser.add_argument("--sin-video", action="store_true", help="No incluir parking_test.mp4")
    args = parser.parse_args()
    out = build(include_video=not args.sin_video)
    with zipfile.ZipFile(out) as zf:
        names = zf.namelist()
    print(f"Paquete listo: {out} ({out.stat().st_size / 1e6:.1f} MB, {len(names)} archivos)")
    for name in names:
        print("  ", name)


if __name__ == "__main__":
    main()
