#!/usr/bin/env python3
import os
import subprocess
from PIL import Image, ImageDraw, ImageFilter
import numpy as np

PROJECT_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
SOURCE_PATH = os.path.join(PROJECT_ROOT, "design", "logo-source.png")
MASTER_PATH = os.path.join(PROJECT_ROOT, "design", "logo-master.png")
FULL_PATH = os.path.join(PROJECT_ROOT, "design", "logo-full.png")
SOCIAL_PATH = os.path.join(PROJECT_ROOT, "design", "github-social-preview.png")

FRONTEND_PUBLIC = os.path.join(PROJECT_ROOT, "frontend", "public")
TAURI_ICONS = os.path.join(PROJECT_ROOT, "frontend", "src-tauri", "icons")
WEB_PUBLIC = os.path.join(PROJECT_ROOT, "Minomeet-prototype", "client", "public")

print(f"Loading source from: {SOURCE_PATH}")
source_img = Image.open(SOURCE_PATH).convert("RGBA")
arr = np.array(source_img)

# 1. Tightly crop the blue rounded-square icon at alpha > 20
alpha = arr[:, :, 3]
y_indices, x_indices = np.where(alpha > 20)
min_x, max_x = int(x_indices.min()), int(x_indices.max())
min_y, max_y = int(y_indices.min()), int(y_indices.max())
print(f"Detected icon bounds: x=[{min_x}, {max_x}] ({max_x - min_x + 1}px), y=[{min_y}, {max_y}] ({max_y - min_y + 1}px)")

# Crop the squircle
cropped_icon = source_img.crop((min_x, min_y, max_x + 1, max_y + 1))

# 2. Generate logo-full.png (1024x1024, icon filling canvas edge-to-edge with transparent corners)
logo_full = cropped_icon.resize((1024, 1024), Image.Resampling.LANCZOS)
logo_full.save(FULL_PATH, "PNG")
print(f"Generated logo-full.png: {FULL_PATH}")

# 3. Generate logo-master.png (1024x1024 canvas with standard Apple HIG 824x824 squircle centered)
icon_824 = cropped_icon.resize((824, 824), Image.Resampling.LANCZOS)
logo_master = Image.new("RGBA", (1024, 1024), (0, 0, 0, 0))
offset_824 = ((1024 - 824) // 2, (1024 - 824) // 2)
logo_master.paste(icon_824, offset_824, icon_824)
logo_master.save(MASTER_PATH, "PNG")
print(f"Generated logo-master.png: {MASTER_PATH}")

# 4. Generate macOS Monochrome Template Tray Icon (white bars on transparent background)
# Extract the white sound-wave bars
arr_master = np.array(logo_master)
r, g, b, a = arr_master[:, :, 0], arr_master[:, :, 1], arr_master[:, :, 2], arr_master[:, :, 3]
brightness = (r.astype(float) + g.astype(float) + b.astype(float)) / 3.0

# White bars have high brightness and low color saturation
is_bar = (brightness > 210) & (r > 190) & (g > 190)
bar_alpha = np.clip((brightness - 150) / (255 - 150) * 255, 0, 255).astype(np.uint8)
bar_alpha[brightness < 180] = 0

# Crop bars bounding box
by_indices, bx_indices = np.where(bar_alpha > 50)
b_min_x, b_max_x = int(bx_indices.min()), int(bx_indices.max())
b_min_y, b_max_y = int(by_indices.min()), int(by_indices.max())

bars_rgba = np.zeros_like(arr_master)
# Template image: white (255, 255, 255) with alpha mask for template rendering
bars_rgba[:, :, 0] = 255
bars_rgba[:, :, 1] = 255
bars_rgba[:, :, 2] = 255
bars_rgba[:, :, 3] = bar_alpha

bars_cropped = Image.fromarray(bars_rgba).crop((b_min_x, b_min_y, b_max_x + 1, b_max_y + 1))
bar_w, bar_h = bars_cropped.size
print(f"Cropped sound-wave bars size: {bar_w}x{bar_h}")

# Generate 44x44 (@2x) and 22x22 (@1x) template tray icons
def make_tray_icon(size, target_w, target_h):
    tray_canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    scaled_bars = bars_cropped.resize((target_w, target_h), Image.Resampling.LANCZOS)
    pos = ((size - target_w) // 2, (size - target_h) // 2)
    tray_canvas.paste(scaled_bars, pos, scaled_bars)
    return tray_canvas

tray_44 = make_tray_icon(44, 36, 18)
tray_22 = make_tray_icon(22, 18, 9)

tray_44.save(os.path.join(TAURI_ICONS, "tray-iconTemplate@2x.png"), "PNG")
tray_22.save(os.path.join(TAURI_ICONS, "tray-iconTemplate.png"), "PNG")
# Also save as iconTemplate for standard naming
tray_44.save(os.path.join(TAURI_ICONS, "iconTemplate@2x.png"), "PNG")
tray_22.save(os.path.join(TAURI_ICONS, "iconTemplate.png"), "PNG")
print("Generated macOS template tray icons.")

# Generate all prefixed icon_WxH.png and icon_WxH@2x.png in src-tauri/icons
tauri_png_sizes = {
    "icon_16x16.png": 16,
    "icon_16x16@2x.png": 32,
    "icon_32x32.png": 32,
    "icon_32x32@2x.png": 64,
    "icon_128x128.png": 128,
    "icon_128x128@2x.png": 256,
    "icon_256x256.png": 256,
    "icon_256x256@2x.png": 512,
    "icon_512x512.png": 512,
    "icon_512x512@2x.png": 1024,
}
for filename, sz in tauri_png_sizes.items():
    icon_resized = logo_master.resize((sz, sz), Image.Resampling.LANCZOS)
    icon_resized.save(os.path.join(TAURI_ICONS, filename), "PNG")
print("Generated all prefixed tauri icon files.")

# 5. Generate Web & App Assets
target_dirs = [FRONTEND_PUBLIC]
if os.path.exists(WEB_PUBLIC):
    target_dirs.append(WEB_PUBLIC)

for pub_dir in target_dirs:
    os.makedirs(pub_dir, exist_ok=True)
    
    # 512x512 logo.png
    logo_512 = logo_full.resize((512, 512), Image.Resampling.LANCZOS)
    logo_512.save(os.path.join(pub_dir, "logo.png"), "PNG")
    logo_512.save(os.path.join(pub_dir, "icon-512.png"), "PNG")

    # 256x256 logo-collapsed.png
    logo_256 = logo_full.resize((256, 256), Image.Resampling.LANCZOS)
    logo_256.save(os.path.join(pub_dir, "logo-collapsed.png"), "PNG")

    # 192x192 icon-192.png
    logo_192 = logo_full.resize((192, 192), Image.Resampling.LANCZOS)
    logo_192.save(os.path.join(pub_dir, "icon-192.png"), "PNG")

    # 180x180 apple-touch-icon.png
    logo_180 = logo_full.resize((180, 180), Image.Resampling.LANCZOS)
    logo_180.save(os.path.join(pub_dir, "apple-touch-icon.png"), "PNG")

    # 128x128 icon_128x128.png
    logo_128 = logo_full.resize((128, 128), Image.Resampling.LANCZOS)
    logo_128.save(os.path.join(pub_dir, "icon_128x128.png"), "PNG")

    # 64x64 icon_32x32@2x.png
    logo_64 = logo_full.resize((64, 64), Image.Resampling.LANCZOS)
    logo_64.save(os.path.join(pub_dir, "icon_32x32@2x.png"), "PNG")

    # 32x32 favicon-32.png
    logo_32 = logo_full.resize((32, 32), Image.Resampling.LANCZOS)
    logo_32.save(os.path.join(pub_dir, "favicon-32.png"), "PNG")

    # 16x16 favicon-16.png
    logo_16 = logo_full.resize((16, 16), Image.Resampling.LANCZOS)
    logo_16.save(os.path.join(pub_dir, "favicon-16.png"), "PNG")

    # favicon.ico (multi-resolution ICO)
    ico_sizes = [(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)]
    ico_imgs = [logo_full.resize(s, Image.Resampling.LANCZOS) for s in ico_sizes]
    ico_imgs[0].save(
        os.path.join(pub_dir, "favicon.ico"),
        format="ICO",
        sizes=ico_sizes,
        append_images=ico_imgs[1:]
    )
    print(f"Generated web assets in {pub_dir}")

# 6. Generate GitHub Social Preview (1280x640)
preview = Image.new("RGBA", (1280, 640), (248, 250, 252, 255)) # light slate background #f8fafc
# Add subtle gradient or accent
p_arr = np.array(preview)
for y in range(640):
    t = y / 640.0
    # Subtle gradient from #f8fafd to #eef2ff
    p_arr[y, :, 0] = int(248 * (1 - t) + 238 * t)
    p_arr[y, :, 1] = int(250 * (1 - t) + 242 * t)
    p_arr[y, :, 2] = int(253 * (1 - t) + 255 * t)
preview = Image.fromarray(p_arr)

# Place 280x280 logo in center-left or center
center_logo = logo_full.resize((260, 260), Image.Resampling.LANCZOS)
preview.paste(center_logo, (510, 150), center_logo)
preview.save(SOCIAL_PATH, "PNG")
print(f"Generated GitHub social preview: {SOCIAL_PATH}")

print("Master image processing complete!")
