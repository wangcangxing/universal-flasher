#!/usr/bin/env python3
"""Generate tech-style MCU + glowing lightning application icon (PNG + multi-size ICO)."""

from __future__ import annotations

import argparse
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter


ICO_SIZES = [(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)]


def render_icon(size: int = 1024) -> Image.Image:
    s = size
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    # Outer rounded-square dark navy badge (#080c16)
    pad = int(s * 0.04)
    radius = int(s * 0.20)
    draw.rounded_rectangle(
        [pad, pad, s - pad, s - pad],
        radius=radius,
        fill=(8, 12, 22, 255),
        outline=(14, 165, 233, 220),
        width=max(4, int(s * 0.014)),
    )

    # Inner subtle panel bezel
    inner_pad = int(s * 0.075)
    draw.rounded_rectangle(
        [inner_pad, inner_pad, s - inner_pad, s - inner_pad],
        radius=int(s * 0.16),
        fill=(11, 18, 34, 255),
        outline=(56, 189, 248, 70),
        width=max(2, int(s * 0.005)),
    )

    # Subtle cyan corner grid/circuit traces
    trace_layer = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    td = ImageDraw.Draw(trace_layer)
    cx, cy = s // 2, s // 2

    trace_color = (14, 165, 233, 140)
    node_color = (56, 189, 248, 200)
    tw = max(3, int(s * 0.008))

    # Diagonal & orthogonal circuit traces radiating from chip corners
    traces = [
        [(cx - int(s * 0.22), cy - int(s * 0.22)), (cx - int(s * 0.30), cy - int(s * 0.30)), (cx - int(s * 0.36), cy - int(s * 0.30))],
        [(cx + int(s * 0.22), cy - int(s * 0.22)), (cx + int(s * 0.30), cy - int(s * 0.30)), (cx + int(s * 0.36), cy - int(s * 0.30))],
        [(cx - int(s * 0.22), cy + int(s * 0.22)), (cx - int(s * 0.30), cy + int(s * 0.30)), (cx - int(s * 0.36), cy + int(s * 0.30))],
        [(cx + int(s * 0.22), cy + int(s * 0.22)), (cx + int(s * 0.30), cy + int(s * 0.30)), (cx + int(s * 0.36), cy + int(s * 0.30))],
    ]
    node_r = max(4, int(s * 0.014))
    for pts in traces:
        td.line(pts, fill=trace_color, width=tw, joint="curve")
        ex, ey = pts[-1]
        td.ellipse([ex - node_r, ey - node_r, ex + node_r, ey + node_r], fill=node_color, outline=(224, 242, 254, 220), width=max(1, int(s * 0.003)))

    img = Image.alpha_composite(img, trace_layer)

    # Glow backdrop behind MCU & bolt
    glow = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    gr = int(s * 0.26)
    gd.ellipse([cx - gr, cy - gr, cx + gr, cy + gr], fill=(14, 165, 233, 95))
    glow = glow.filter(ImageFilter.GaussianBlur(radius=int(s * 0.055)))
    img = Image.alpha_composite(img, glow)

    draw = ImageDraw.Draw(img)

    # MCU QFP Pins (7 per side)
    chip_half = int(s * 0.215)
    chip_left = cx - chip_half
    chip_right = cx + chip_half
    chip_top = cy - chip_half
    chip_bottom = cy + chip_half

    pin_count = 7
    pin_len = int(s * 0.085)
    pin_thick = max(6, int(s * 0.024))
    span = int(chip_half * 1.48)
    start_offset = -span // 2
    step = span // (pin_count - 1)

    for i in range(pin_count):
        offset = start_offset + i * step
        # Top & Bottom pins
        px = cx + offset
        draw.rounded_rectangle(
            [px - pin_thick // 2, chip_top - pin_len, px + pin_thick // 2, chip_top + 4],
            radius=max(2, pin_thick // 4),
            fill=(56, 189, 248, 255),
        )
        draw.rounded_rectangle(
            [px - pin_thick // 2, chip_bottom - 4, px + pin_thick // 2, chip_bottom + pin_len],
            radius=max(2, pin_thick // 4),
            fill=(56, 189, 248, 255),
        )
        # Left & Right pins
        py = cy + offset
        draw.rounded_rectangle(
            [chip_left - pin_len, py - pin_thick // 2, chip_left + 4, py + pin_thick // 2],
            radius=max(2, pin_thick // 4),
            fill=(14, 165, 233, 255),
        )
        draw.rounded_rectangle(
            [chip_right - 4, py - pin_thick // 2, chip_right + pin_len, py + pin_thick // 2],
            radius=max(2, pin_thick // 4),
            fill=(14, 165, 233, 255),
        )

    # Central MCU QFP Body
    draw.rounded_rectangle(
        [chip_left, chip_top, chip_right, chip_bottom],
        radius=int(s * 0.045),
        fill=(15, 23, 42, 255),
        outline=(56, 189, 248, 255),
        width=max(4, int(s * 0.014)),
    )

    # Inner die outline
    die_inset = int(s * 0.032)
    draw.rounded_rectangle(
        [chip_left + die_inset, chip_top + die_inset, chip_right - die_inset, chip_bottom - die_inset],
        radius=int(s * 0.025),
        fill=(9, 14, 28, 255),
        outline=(14, 165, 233, 130),
        width=max(2, int(s * 0.005)),
    )

    # Pin-1 indicator dot (top-left of MCU package)
    dot_r = max(4, int(s * 0.016))
    dot_x = chip_left + int(s * 0.058)
    dot_y = chip_top + int(s * 0.058)
    draw.ellipse([dot_x - dot_r, dot_y - dot_r, dot_x + dot_r, dot_y + dot_r], fill=(56, 189, 248, 230))

    # Glowing central lightning bolt
    bolt_pts = [
        (cx + int(s * 0.030), cy - int(s * 0.145)),
        (cx - int(s * 0.095), cy + int(s * 0.012)),
        (cx - int(s * 0.008), cy + int(s * 0.012)),
        (cx - int(s * 0.042), cy + int(s * 0.150)),
        (cx + int(s * 0.100), cy - int(s * 0.015)),
        (cx + int(s * 0.012), cy - int(s * 0.015)),
    ]

    bolt_glow = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    bgd = ImageDraw.Draw(bolt_glow)
    bgd.polygon(bolt_pts, fill=(56, 189, 248, 220))
    bolt_glow = bolt_glow.filter(ImageFilter.GaussianBlur(radius=int(s * 0.022)))
    img = Image.alpha_composite(img, bolt_glow)

    draw = ImageDraw.Draw(img)
    draw.polygon(bolt_pts, fill=(56, 189, 248, 255), outline=(224, 242, 254, 255))

    # Crisp bright inner lightning core
    core_pts = [
        (cx + int(s * 0.022), cy - int(s * 0.112)),
        (cx - int(s * 0.068), cy + int(s * 0.003)),
        (cx + int(s * 0.002), cy + int(s * 0.003)),
        (cx - int(s * 0.026), cy + int(s * 0.115)),
        (cx + int(s * 0.072), cy - int(s * 0.006)),
        (cx + int(s * 0.002), cy - int(s * 0.006)),
    ]
    draw.polygon(core_pts, fill=(224, 247, 255, 255))

    return img


def generate_icons(out_dir: Path) -> tuple[Path, Path]:
    out_dir.mkdir(parents=True, exist_ok=True)
    master = render_icon(1024)

    png_path = out_dir / "icon.png"
    png_img = master.resize((512, 512), Image.Resampling.LANCZOS)
    png_img.save(png_path, format="PNG")

    ico_path = out_dir / "icon.ico"
    master.save(ico_path, format="ICO", sizes=ICO_SIZES)

    return png_path, ico_path


def main() -> int:
    default_out = Path(__file__).resolve().parent.parent / "assets"
    parser = argparse.ArgumentParser(
        description="Generate Universal MCU Flasher PNG and multi-size ICO application icons."
    )
    parser.add_argument(
        "--out-dir",
        type=Path,
        default=default_out,
        help=f"Output directory for icon.png and icon.ico (default: {default_out})",
    )
    args = parser.parse_args()
    png_path, ico_path = generate_icons(args.out_dir)
    print(f"Generated {png_path}")
    print(f"Generated {ico_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
