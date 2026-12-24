"""Pack the silent wide-demo edits into compare.mp4 and extract poster.jpg and shots.jpg."""

import argparse
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory

import av
from imageio_ffmpeg import get_ffmpeg_exe
import numpy as np

FPS, COUNT = 24, 240
LEFT, RIGHT, HEIGHT = 640, 202, 360
SIZE = (LEFT + RIGHT, HEIGHT)
CUTS = (0, 55, 118, 185)  # Zero-based timeline frames.
POSTER = CUTS[1]
FILES = ("compare.mp4", "poster.jpg", "shots.jpg")


def read_luma(path, size, width):
    pictures = []
    with av.open(path) as media:
        if len(media.streams.video) != 1 or media.streams.audio:
            raise ValueError(f"{path}: expected one video track and no audio")
        stream = media.streams.video[0]
        if stream.average_rate != FPS:
            raise ValueError(f"{path}: expected {FPS} fps, got {stream.average_rate}")
        for n, frame in enumerate(media.decode(stream)):
            if n >= COUNT or frame.is_corrupt:
                raise ValueError(f"{path}: unexpected or corrupt frame {n}")
            if (frame.width, frame.height) != size:
                raise ValueError(f"{path}: expected {size}, got {frame.width}x{frame.height} at frame {n}")
            if frame.pts is None or frame.pts * frame.time_base * FPS != n:
                raise ValueError(f"{path}: expected timestamp {n}/{FPS} s at frame {n}, got {frame.time}")
            resized = frame.reformat(width=width, height=HEIGHT, format="yuv420p", interpolation="LANCZOS")
            pictures.append(resized.to_ndarray()[:HEIGHT].copy())
        if len(pictures) != COUNT:
            raise ValueError(f"{path}: expected {COUNT} frames, got {len(pictures)}")
        if stream.duration is None or stream.duration * stream.time_base * FPS != COUNT:
            raise ValueError(f"{path}: expected duration {COUNT / FPS} s")
    return pictures


def check_frame(label, actual, originals, n, limit):
    error = np.abs(actual - originals[n]).mean()
    if error > limit:
        raise ValueError(f"{label}: frame {n} luma MAE {error:.3f} exceeds {limit}")
    for k in (n - 1, n + 1):
        if 0 <= k < COUNT:
            other = np.abs(actual - originals[k]).mean()
            if other <= error:
                raise ValueError(f"{label}: frame {n} MAE {error:.3f} must beat neighbor {k} ({other:.3f})")
    return error


def check_panel(label, packed, originals, offset, width):
    errors = []
    for n, picture in enumerate(packed):
        panel = picture[:, offset:offset + width].astype(np.int16)
        errors.append(check_frame(label, panel, originals, n, limit=6))
    print(f"{label}: {COUNT} frames closer than neighbors, luma MAE {np.mean(errors):.3f}, max {max(errors):.3f}")


def extract(ffmpeg, movie, path, graph, size):
    subprocess.run([*ffmpeg, "-i", str(movie), "-vf", graph, "-frames:v", "1",
                    "-q:v", "2", "-update", "1", str(path)], check=True)
    with av.open(path) as media:
        frame = next(media.decode(video=0), None)
        if frame is None or frame.is_corrupt or (frame.width, frame.height) != size:
            raise ValueError(f"{path.name}: expected a complete {size} JPEG")
        # Map full-range JPEG luma back to the video's 16..235 range.
        return frame.to_ndarray()[:size[1]].astype(np.float32) * (219 / 255) + 16


def previews(ffmpeg, movie, poster, shots, packed):
    y = extract(ffmpeg, movie, poster, rf"select=eq(n\,{POSTER})", SIZE)
    error = check_frame(poster.name, y, packed, POSTER, limit=3)
    print(f"Poster frame {POSTER}: luma MAE {error:.3f}")

    select = "+".join(rf"eq(n\,{n})" for n in CUTS)
    graph = f"select={select},crop={LEFT}:{HEIGHT}:0:0,scale=160:90:flags=lanczos,tile=4x1"
    strip = extract(ffmpeg, movie, shots, graph, (640, 90))
    # Check the four tiles against independent 4x4 block averages of the left panel.
    small = [frame[:, :LEFT].reshape(90, 4, 160, 4).mean(axis=(1, 3)) for frame in packed]
    for n, tile in zip(CUTS, np.hsplit(strip, 4), strict=True):
        error = check_frame(shots.name, tile, small, n, limit=4)
        print(f"Thumbnail frame {n}: luma MAE {error:.3f}")


def generate(landscape, portrait, output):
    landscape, portrait = landscape.resolve(strict=True), portrait.resolve(strict=True)
    output = output.resolve()
    for name in FILES:
        target = output / name
        if target.exists() and not target.is_file():
            raise ValueError(f"Expected a file at {target}")
        if target.exists() and any(target.samefile(source) for source in (landscape, portrait)):
            raise ValueError(f"Output would overwrite an input: {target}")

    wide = read_luma(landscape, (1280, 720), LEFT)
    narrow = read_luma(portrait, (360, 640), RIGHT)
    ffmpeg = [get_ffmpeg_exe(), "-nostdin", "-loglevel", "error"]
    graph = (f"[0:v]scale={LEFT}:{HEIGHT}:flags=lanczos,setsar=1[a];"
             f"[1:v]scale={RIGHT}:{HEIGHT}:flags=lanczos,setsar=1[b];[a][b]hstack=inputs=2[v]")
    output.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=output) as temp:
        movie, poster, shots = [Path(temp) / name for name in FILES]
        subprocess.run([*ffmpeg, "-i", str(landscape), "-i", str(portrait), "-filter_complex", graph,
                        "-map", "[v]", "-an", "-c:v", "libx264", "-crf", "26", "-preset", "fast",
                        "-pix_fmt", "yuv420p", "-threads", "3", "-g", str(FPS),
                        "-movflags", "+faststart", str(movie)], check=True)
        packed = read_luma(movie, SIZE, SIZE[0])
        check_panel("landscape", packed, wide, 0, LEFT)
        check_panel("portrait", packed, narrow, LEFT, RIGHT)

        previews(ffmpeg, movie, poster, shots, packed)

        total = sum(path.stat().st_size for path in (movie, poster, shots))
        if total > 2 * 1024**2:
            raise ValueError(f"Movie and previews exceed 2 MiB: {total:,} bytes")
        for path in (movie, poster, shots):
            path.replace(output / path.name)
        print(f"Verified {SIZE[0]}x{HEIGHT} movie and previews: {total:,} bytes in {output}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("landscape", type=Path, help="Recovered 1280x720 MP4")
    parser.add_argument("portrait", type=Path, help="Finished 360x640 MP4")
    parser.add_argument("output", type=Path, help="Destination directory")
    args = parser.parse_args()
    try:
        generate(args.landscape, args.portrait, args.output)
    except (ValueError, OSError, av.FFmpegError, subprocess.CalledProcessError) as exc:
        parser.error(str(exc))
