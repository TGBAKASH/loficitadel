"""
Multi-threaded WebP converter for GLACIER scroll frames & @lofitheyeti run-cycle sprite.
Modeled directly on `c:\\Users\\tgbak\\slug\\frontend\\convert_frames.py`.
"""

from __future__ import annotations

import concurrent.futures
import os
import sys
from PIL import Image

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
SCROLL_SRC = os.path.join(SCRIPT_DIR, "renders", "igloo_scroll_240")
SCROLL_DST = os.path.join(REPO_ROOT, "apps", "web", "public", "arctic", "frames")
RUNNER_SRC = os.path.join(SCRIPT_DIR, "renders", "yeti_runner")
RUNNER_DST = os.path.join(REPO_ROOT, "apps", "web", "public", "arctic")


def convert_one_scroll_frame(name: str) -> int:
    src = os.path.join(SCROLL_SRC, name)
    dst = os.path.join(SCROLL_DST, name.replace(".png", ".webp"))
    with Image.open(src) as im:
        rgb = im.convert("RGB")
        rgb.save(dst, "WEBP", quality=80, method=4)
    return os.path.getsize(dst)


def convert_scroll_frames() -> None:
    os.makedirs(SCROLL_DST, exist_ok=True)
    files = sorted(f for f in os.listdir(SCROLL_SRC) if f.startswith("frame_") and f.endswith(".png"))
    if not files:
        print("[CONVERT] No frame_*.png files found yet.")
        return
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as ex:
        sizes = list(ex.map(convert_one_scroll_frame, files))
    total_mb = sum(sizes) / (1024 * 1024)
    print(f"[CONVERT] Scroll frames: {len(files)} WebPs, total {total_mb:.2f} MB (avg {sum(sizes)/len(sizes)/1024:.1f} KB/frame)")


def build_runner_sprite() -> None:
    os.makedirs(RUNNER_DST, exist_ok=True)
    files = sorted(f for f in os.listdir(RUNNER_SRC) if f.startswith("yeti_run_") and f.endswith(".png"))
    if not files:
        print("[CONVERT] No yeti_run_*.png files found yet.")
        return
    frame_size = 160
    sheet = Image.new("RGBA", (frame_size * len(files), frame_size), (0, 0, 0, 0))
    for i, name in enumerate(files):
        with Image.open(os.path.join(RUNNER_SRC, name)) as im:
            resized = im.convert("RGBA").resize((frame_size, frame_size), Image.Resampling.LANCZOS)
            sheet.paste(resized, (i * frame_size, 0))
            if i == 0:
                idle_path = os.path.join(RUNNER_DST, "yeti_runner_idle.webp")
                resized.save(idle_path, "WEBP", quality=88, method=6)
    sheet_path = os.path.join(RUNNER_DST, "yeti_runner_sheet.webp")
    sheet.save(sheet_path, "WEBP", quality=86, method=6)
    print(f"[CONVERT] Yeti runner sprite: {len(files)} frames ({sheet.width}x{sheet.height}) -> {os.path.getsize(sheet_path)/1024:.1f} KB")


if __name__ == "__main__":
    mode = sys.argv[1] if len(sys.argv) > 1 else "all"
    if mode in ("all", "scroll"):
        convert_scroll_frames()
    if mode in ("all", "runner"):
        build_runner_sprite()
