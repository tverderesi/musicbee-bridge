#!/usr/bin/env python3
"""Export launcher assets from design/app-icon.svg (Python, Pillow, and Inkscape)."""
import json
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
import xml.etree.ElementTree as ET

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "design/app-icon.svg"
ANDROID = ROOT / "android/app/src/main/res"
IOS = ROOT / "ios/MusicBeePlayer/Images.xcassets/AppIcon.appiconset"
MAC = ROOT / "macos/MusicBeePlayer-macOS/Assets.xcassets/AppIcon.appiconset"
XML_NS = 'xmlns:android="http://schemas.android.com/apk/res/android"'
SIZE = 2048


def export(image, path, pixels):
    path.parent.mkdir(exist_ok=True, parents=True)
    image.resize((pixels, pixels), Image.Resampling.LANCZOS).save(path, optimize=True)


def clip(image, inset, radius):
    mask = Image.new("L", image.size)
    ImageDraw.Draw(mask).rounded_rectangle(
        (inset, inset, image.width - inset - 1, image.height - inset - 1),
        radius=radius,
        fill=255,
    )
    result = image.convert("RGBA")
    result.putalpha(mask)
    return result


def catalog(directory, image, slots):
    images = []
    for idiom, size, scale in slots:
        pixels = int(size * scale)
        filename = f"Icon-{idiom}-{size:g}@{scale}x.png"
        export(image, directory / filename, pixels)
        images.append({"filename": filename, "idiom": idiom, "scale": f"{scale}x", "size": f"{size}x{size}"})
    (directory / "Contents.json").write_text(
        json.dumps({"images": images, "info": {"author": "xcode", "version": 1}}, indent=2) + "\n",
        encoding="utf-8",
    )


def android_drawables():
    svg = ET.parse(SOURCE).getroot()
    surface = svg.find(".//*[@id='surface']")
    grooves = svg.find(".//*[@id='grooves']")
    note = svg.find(".//*[@id='note']")
    assert surface is not None and grooves is not None and note is not None
    circle_paths = "\n".join(
        f'    <path android:fillColor="#00000000" android:strokeColor="{grooves.attrib["stroke"]}" '
        f'android:strokeWidth="{circle.attrib["stroke-width"]}" '
        f'android:pathData="M{54-int(circle.attrib["r"])},54 '
        f'a{circle.attrib["r"]},{circle.attrib["r"]} 0,1 0 {2*int(circle.attrib["r"])},0 '
        f'a{circle.attrib["r"]},{circle.attrib["r"]} 0,1 0 {-2*int(circle.attrib["r"])},0"/>'
        for circle in grooves
    )
    vector = f'<vector {XML_NS} android:width="108dp" android:height="108dp" android:viewportWidth="108" android:viewportHeight="108">\n'
    # 71 artwork units × .84 is under 60 dp, inside the adaptive icon safe circle.
    group = '  <group android:pivotX="54" android:pivotY="54" android:scaleX="0.84" android:scaleY="0.84">\n'
    for name, paths, color in (
        ("launcher_foreground", circle_paths + "\n", note.attrib["fill"]),
        ("launcher_monochrome", "", "#ffffff"),
    ):
        path = f'    <path android:fillColor="{color}" android:pathData="{note.attrib["d"]}"/>\n'
        (ANDROID / "drawable" / f"{name}.xml").write_text(vector + group + paths + path + "  </group>\n</vector>\n")
    (ANDROID / "values" / "launcher_colors.xml").write_text(
        f'<resources>\n  <color name="launcher_surface">{surface.attrib["fill"]}</color>\n</resources>\n'
    )
    for api in (26, 33):
        resource_dir = ANDROID / f"mipmap-anydpi-v{api}"
        resource_dir.mkdir(exist_ok=True)
        xml = (
            f"<adaptive-icon {XML_NS}>\n"
            '  <background android:drawable="@color/launcher_surface"/>\n'
            '  <foreground android:drawable="@drawable/launcher_foreground"/>\n'
        )
        if api == 33:
            xml += '  <monochrome android:drawable="@drawable/launcher_monochrome"/>\n'
        for name in ("ic_launcher", "ic_launcher_round"):
            (resource_dir / f"{name}.xml").write_text(xml + "</adaptive-icon>\n")


def main():
    with TemporaryDirectory() as temp:
        rendered = Path(temp) / "icon.png"
        subprocess.run(["inkscape", str(SOURCE), f"--export-filename={rendered}", f"--export-width={SIZE}"], check=True)
        with Image.open(rendered) as decoded:
            image = decoded.convert("RGB")
    default = clip(image, 0, 380)
    circle = clip(image, 0, SIZE // 2)
    for density, px in (("mdpi", 48), ("hdpi", 72), ("xhdpi", 96), ("xxhdpi", 144), ("xxxhdpi", 192)):
        export(default, ANDROID / f"mipmap-{density}/ic_launcher.png", px)
        export(circle, ANDROID / f"mipmap-{density}/ic_launcher_round.png", px)
    android_drawables()

    mac = Image.new("RGBA", image.size)
    inset = 180
    mac.alpha_composite(clip(image.resize((SIZE - 2 * inset,) * 2, Image.Resampling.LANCZOS), 0, 370), (inset, inset))
    catalog(MAC, mac, [("mac", size, scale) for size in (16, 32, 128, 256, 512) for scale in (1, 2)])
    ios = [("iphone", size, scale) for size in (20, 29, 40, 60) for scale in (2, 3)]
    ios += [("ipad", size, scale) for size in (20, 29, 40, 76) for scale in (1, 2)]
    # The iPad Pro home icon is 83.5pt at 2x (167px).
    ios += [("ipad", 83.5, 2), ("ios-marketing", 1024, 1)]
    catalog(IOS, image, ios)


if __name__ == "__main__":
    main()
