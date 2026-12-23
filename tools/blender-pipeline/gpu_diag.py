import bpy, os, sys
print("BLENDER:", bpy.app.version_string)
prefs = bpy.context.preferences.addons['cycles'].preferences
prefs.refresh_devices()
print("DEVICES:", [(d.name, d.type, d.use) for d in prefs.devices])
for backend in ('OPTIX', 'CUDA', 'HIP', 'ONEAPI', 'NONE'):
    try:
        prefs.compute_device_type = backend
        prefs.get_devices()
        print("BACKEND_OK:", backend, [(d.name, d.type) for d in prefs.devices if d.type == backend])
    except Exception as e:
        print("BACKEND_ERR:", backend, e)
print("FFMPEG_SUPPORTED:", 'FFMPEG' in [i.identifier for i in bpy.types.ImageFormatSettings.bl_rna.properties['file_format'].enum_items])
print("WEBM_SUPPORTED:", 'WEBM' in [i.identifier for i in bpy.types.FFmpegSettings.bl_rna.properties['format'].enum_items])
print("VP9_SUPPORTED:", 'WEBM' in [i.identifier for i in bpy.types.FFmpegSettings.bl_rna.properties['codec'].enum_items])
