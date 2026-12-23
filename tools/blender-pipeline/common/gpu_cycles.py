"""Shared Blender 4.2 Cycles OptiX GPU & VP9 WebM encoder utilities (`gpu_cycles.py`).

Uses the verified local NVIDIA GeForce RTX 4050 Laptop GPU (`OPTIX`, falling back to
`CUDA`, never silently dropping to CPU without printing an explicit warning).
"""

from __future__ import annotations

import bpy


def configure_cycles_gpu(
    samples: int = 48,
    width: int = 1920,
    height: int = 1080,
    use_denoiser: bool = True,
    motion_blur: bool = False,
    view_look: str = "AgX - Medium High Contrast",
) -> str:
    """Configure Cycles on RTX 4050 OptiX GPU (explicitly reports active device)."""
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.render.resolution_x = width
    scene.render.resolution_y = height
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.image_settings.color_depth = "8"

    scene.cycles.samples = samples
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.025
    scene.cycles.sample_clamp_direct = 10.0
    scene.cycles.sample_clamp_indirect = 4.0
    scene.cycles.max_bounces = 8
    scene.cycles.diffuse_bounces = 4
    scene.cycles.glossy_bounces = 4
    scene.cycles.transmission_bounces = 8
    scene.cycles.transparent_max_bounces = 8
    scene.cycles.volume_bounces = 1

    scene.render.use_motion_blur = motion_blur
    if motion_blur:
        scene.render.motion_blur_shutter = 0.35

    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.refresh_devices()
    chosen_backend = "CPU"

    for backend in ("OPTIX", "CUDA"):
        try:
            prefs.compute_device_type = backend
            prefs.get_devices()
            matches = [d for d in prefs.devices if d.type == backend]
            if matches:
                for d in prefs.devices:
                    d.use = d.type == backend
                chosen_backend = backend
                break
        except Exception as exc:
            print(f"[GPU_CYCLES] Backend {backend} probe failed: {exc}")

    if chosen_backend != "CPU":
        scene.cycles.device = "GPU"
        scene.cycles.use_denoising = use_denoiser
        if use_denoiser:
            scene.cycles.denoiser = "OPTIX" if chosen_backend == "OPTIX" else "OPENIMAGEDENOISE"
            scene.cycles.denoising_input_passes = "RGB_ALBEDO_NORMAL"
    else:
        print("[GPU_CYCLES][WARN] No NVIDIA GPU backend found — falling back to CPU explicitly!")
        scene.cycles.device = "CPU"
        scene.cycles.use_denoising = False

    # Modern AgX cinematic color management
    scene.display_settings.display_device = "sRGB"
    scene.view_settings.view_transform = "AgX"
    try:
        scene.view_settings.look = view_look
    except TypeError:
        scene.view_settings.look = "None"
    scene.view_settings.exposure = 0.0
    scene.view_settings.gamma = 1.0

    print(
        f"[GPU_CYCLES] Active backend={chosen_backend} res={width}x{height} "
        f"samples={samples} denoiser={scene.cycles.denoiser if scene.cycles.use_denoising else 'OFF'}"
    )
    return chosen_backend


def configure_webm_vp9(output_path: str, fps: int = 24, width: int = 1920, height: int = 1080) -> None:
    """Configure Blender 4.2 built-in libavcodec VP9 WebM encoding (no external ffmpeg required)."""
    scene = bpy.context.scene
    scene.render.resolution_x = width
    scene.render.resolution_y = height
    scene.render.resolution_percentage = 100
    scene.render.fps = fps
    scene.render.image_settings.file_format = "FFMPEG"
    scene.render.ffmpeg.format = "WEBM"
    scene.render.ffmpeg.codec = "WEBM"  # VP9 inside Blender 4.2
    scene.render.ffmpeg.constant_rate_factor = "MEDIUM"
    scene.render.ffmpeg.ffmpeg_preset = "GOOD"
    scene.render.ffmpeg.audio_codec = "NONE"
    scene.render.filepath = output_path
