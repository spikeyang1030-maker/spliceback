"""Render the browser-generated SpliceBack example and its two-second extension.

Run verify_browser.mjs --pack first. Use only the local example it generated.
Then run python scripts/render_proof.py path/to/melt --output DIR.
"""
import argparse
from pathlib import Path
import shutil
import subprocess
import tempfile
from zipfile import ZipFile

import av

from verify_mlt import FPS, PLAN, ROOT, extend_last, verify


GOP = 24
PROJECTS = [("road-trip.mlt", "cut.mp4", 0), ("longer.mlt", "extended.mp4", 2 * FPS)]


def check_web_video(path):
    data = path.read_bytes()
    if not 0 < data.find(b"moov") < data.find(b"mdat"):
        raise ValueError(f"{path.name} lacks a front-loaded MP4 index")
    with av.open(str(path)) as media:
        video = media.streams.video[0]
        if video.codec_context.name != "h264" or video.codec_context.pix_fmt != "yuv420p":
            raise ValueError(f"{path.name} must be H.264 yuv420p")
        key = -GOP
        for i, frame in enumerate(media.decode(video=0)):
            if frame.key_frame:
                key = i
            if i - key >= GOP:
                raise ValueError(f"{path.name} lacks a nearby keyframe at frame {i}")


def render(binary, base):
    with ZipFile(ROOT / "dist/SpliceBack-example.zip") as archive:
        for name in [*PLAN["sources"], "road-trip.mlt"]:
            (base / name).write_bytes(archive.read(name))
    extend_last(base, 2 * FPS)
    for project, filename, extra in PROJECTS:
        # Keep every MLT resource and consumer path relative to the project.
        subprocess.run([
            binary, "-silent", project, "-consumer", "avformat:" + filename,
            "vcodec=libx264", "preset=slow", "crf=21.5", f"g={GOP}",
            "pix_fmt=yuv420p", "movflags=+faststart", "an=1", "real_time=-1", "threads=2",
        ], cwd=base, check=True, timeout=90)
        path = base / filename
        check_web_video(path)
        verify(base, path, extra)
        if not extra:
            with av.open(str(path)) as media:
                start = PLAN["cuts"][-1]["start"]
                first = next(f for i, f in enumerate(media.decode(video=0)) if i == start)
                first.to_image().save(base / "lighthouse.jpg", quality=93)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("melt", help="Path to the melt executable")
    parser.add_argument("--output", required=True, type=Path, help="Directory for both MP4s and the poster")
    parser.add_argument("--overwrite", action="store_true", help="Replace existing regular output files")
    args = parser.parse_args()
    if not __debug__:
        parser.error("Run without -O so frame verification assertions are enabled.")
    binary = shutil.which(args.melt)
    if not binary:
        parser.error(f"Cannot find executable {args.melt}")
    binary = str(Path(binary).resolve())
    if args.output.is_symlink() or (args.output.exists() and not args.output.is_dir()):
        parser.error(f"Expected a directory at {args.output}")
    targets = [args.output / name for _, name, _ in PROJECTS]
    targets.append(args.output / "lighthouse.jpg")
    for target in targets:
        if target.is_symlink() or (target.exists() and not target.is_file()):
            parser.error(f"Refusing to replace {target}")
        if target.exists() and not args.overwrite:
            parser.error(f"{target} exists. Use --overwrite to replace it.")
    args.output.mkdir(parents=True, exist_ok=True)
    # Verify both encodes before publishing either one.
    with tempfile.TemporaryDirectory(dir=args.output) as folder:
        base = Path(folder)
        render(binary, base)
        for target in targets:
            source = base / target.name
            if args.overwrite:
                source.replace(target)
            else:
                with source.open("rb") as src, target.open("xb") as dst:
                    shutil.copyfileobj(src, dst)
            print(f"{target} ({target.stat().st_size:,} bytes)")


if __name__ == "__main__":
    main()
