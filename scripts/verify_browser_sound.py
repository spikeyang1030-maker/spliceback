"""Verify browser MP4 downloads independently with FFmpeg and PyAV.

Run after verify_mix.py make .cache/mix, demo/location_sound.py and
npm run build -- --sound. Pass --require-aac to disallow a codec skip.
"""
import argparse
from fractions import Fraction
import json
from pathlib import Path
import shutil
import subprocess

import av
from imageio_ffmpeg import get_ffmpeg_exe
import numpy as np

from verify_mix import MIX, PLAN, RATE, pictures
from verify_movie import timeline

OUT = Path(".cache/direct-oracle")


def inspect(name, fps, frames, sound):
    path = OUT / (name + ".mp4")
    duration = frames / fps
    with av.open(str(path)) as movie:
        assert "mp4" in movie.format.name and len(movie.streams) == 1 + sound
        video, = movie.streams.video
        assert video.codec_context.name == "h264" and video.frames == frames
        assert video.start_time == 0 and video.duration * video.time_base == duration
        assert abs(movie.duration / av.time_base - duration) <= .001
        if sound:
            audio, = movie.streams.audio
            assert audio.codec_context.name == "aac" and audio.start_time == 0
            assert audio.codec_context.rate == RATE and audio.codec_context.channels == 2
            assert abs(audio.duration * audio.time_base * RATE - duration * RATE) <= 1, (
                name, audio.duration, audio.time_base, duration)
    if shutil.which("ffprobe"):
        info = subprocess.check_output([
            "ffprobe", "-v", "error", "-of", "json", "-show_streams", str(path)
        ], timeout=30)
        tracks = json.loads(info)["streams"]
        assert sorted(t["codec_name"] for t in tracks) == (["aac", "h264"] if sound else ["h264"])
        for track in tracks:
            assert float(track["start_time"]) == 0 and abs(float(track["duration"]) - duration) < .001
    return path


def mixed_takes():
    folder = OUT / "mixed"
    folder.mkdir(parents=True, exist_ok=True)
    base = Path(".cache/mix/stereo24")
    for name in [MIX, *PLAN["sources"]]:
        if name != "mesa.mp4":
            shutil.copyfile(base / name, folder / name)
            continue
        subprocess.run([
            get_ffmpeg_exe(), "-v", "error", "-y", "-i", str(base / name),
            "-c:v", "copy", "-c:a", "aac", "-ar", "44100", "-ac", "1",
            "-movie_timescale", "240000", str(folder / name)
        ], timeout=30, check=True)


def pcm(path):
    data = subprocess.check_output([
        get_ffmpeg_exe(), "-v", "error", "-xerror", "-i", str(path),
        "-map", "0:a:0", "-ar", str(RATE), "-f", "f32le", "-"
    ], timeout=30)
    with av.open(str(path)) as movie:
        channels = movie.streams.audio[0].codec_context.channels
    rows = np.frombuffer(data, dtype="<f4").reshape(-1, channels).T.astype(np.float64)
    return np.broadcast_to(rows, (2, rows.shape[1]))


def horns(signal, restored):
    # The two dual-tone taps at take frames 25 and 36 move to timeline
    # frames 195 and 206 when the last shot starts at frame 14 instead of 62.
    tones = np.exp(2j * np.pi / RATE * np.outer(np.arange(4800), [398, 501]))
    for frame in [192, 195, 203, 206, 217]:
        start = frame * 2000 + 1440  # 100 ms after a 30 ms attack
        levels = abs(signal[:, start:start + 4800] @ tones) / 2400
        if restored and frame in (195, 206):
            assert levels.min() > .045, (frame, levels)
        else:
            assert levels.max() < .025, (frame, levels)


def check(name, folder, fps, extra):
    truth = timeline(5, extra)
    path = inspect(name, fps, len(truth), True)
    images = {n: pictures(folder / n, fps) for n in PLAN["sources"]}
    keys = [(n, i) for n, rows in images.items() for i in range(len(rows))]
    vectors = np.concatenate(list(images.values()))
    for i, (row, target) in enumerate(zip(pictures(path, fps), truth, strict=True)):
        best = keys[np.argmin(((vectors - row) ** 2).mean(axis=1))]
        assert best == target, (name, i, best, target)

    sources = {n: pcm(folder / n) for n in PLAN["sources"]}
    output = pcm(path)
    count = round(len(truth) * RATE / fps)
    # Older decoders may return padding from the last AAC packet. Check
    # the presentation duration above and require all audible samples here.
    assert count <= output.shape[1] < count + 1024, (name, count, output.shape)
    if name in ("bridge", "horn"):
        horns(output, bool(extra))
    stats = []
    for i, (source, pos) in enumerate(truth):
        start, end = (round(j * RATE / fps) for j in (i, i + 1))
        # Round once per edit. At 30000/1001 fps a frame lasts 1601.6
        # samples. Rounding each frame independently can hide a slip.
        if i == 0 or truth[i - 1] != (source, pos - 1):
            shift = round(pos * RATE / fps) - start
        offset = start + shift
        for label, original, rendered in zip("LR", sources[source], output):
            y = rendered[start:end]
            x = original[offset:offset + len(y)]
            # Independent band-limited noise resolves single samples.
            if name in ("calibration", "mixed"):
                window = original[offset - 3:offset + len(y) + 3]
                lag = np.argmax(np.correlate(window, y)) - 3
                assert lag == 0, (name, label, i, lag)
            # Catch incomplete preroll or truncation that could hide in
            # the average for the first or last picture.
            windows = [(x, y)]
            if start == 0:
                windows.append((x[:256], y[:256]))
            if end == count:
                windows.append((x[-256:], y[-256:]))
            for a, b in windows:
                gain = np.linalg.norm(b) / np.linalg.norm(a)
                corr = (a @ b) / np.sqrt((a @ a) * (b @ b)) if gain else 0
                assert corr > .93 and abs(gain - 1) < .1, (name, label, i, source, pos, len(a), gain, corr)
                stats.append((gain, corr))
    gains, correlations = np.transpose(stats)
    print(f"{name}: {len(truth)} frames at {fps} fps, {count} samples per channel, "
          f"L/R gain {min(gains):.3f}..{max(gains):.3f}, min correlation {min(correlations):.4f}")


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Run without -O to enable verification.")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--require-aac", action="store_true")
    args = parser.parse_args()
    mixed_takes()
    browser = subprocess.run(["node", "scripts/verify_browser_sound.mjs"], timeout=180)
    if browser.returncode != 77:
        browser.check_returncode()
    inspect("silent", Fraction(24), 240, False)
    print("Missing AudioEncoder: explicit error and a usable silent MP4.")
    if browser.returncode == 77:
        if args.require_aac:
            raise SystemExit("Chrome reports no WebCodecs AAC encoder.")
        print("SKIP sound downloads: Chrome reports no WebCodecs AAC encoder.")
    else:
        inspect("silent-after-sound", Fraction(24), 288, False)
        check("bridge", Path(".cache/road-sound"), Fraction(24), 0)
        check("horn", Path(".cache/road-sound"), Fraction(24), 48)
        check("calibration", Path(".cache/mix/mono2997"), Fraction(30000, 1001), 60)
        check("mixed", OUT / "mixed", Fraction(24), 48)
