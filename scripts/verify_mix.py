"""Check the browser's audio.mlt against known pictures and decoded AAC samples.

Run make DIR, export audio.mlt in each fixture directory, then check DIR [melt].
Only render projects made by this checkout.
"""
import argparse
from fractions import Fraction
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import xml.etree.ElementTree as ET
from zipfile import ZipFile

import av
import numpy as np
from PIL import Image

DEMO = Path(__file__).resolve().parents[1] / "demo"
PLAN = json.loads((DEMO / "manifest.json").read_text("utf-8"))
MIX = "成片 & mix.mp4"
RATE = 48000
CASES = [("stereo24", Fraction(24), 2), ("mono2997", Fraction(30000, 1001), 1)]


def signal(samples, channels, seed):
    # Independent noise in each channel makes even a one-sample slip measurable.
    # Band-limit before AAC encoding to keep the signal well below full scale.
    rng = np.random.default_rng(seed)
    noise = rng.uniform(-0.5, 0.5, (samples + 7, channels))
    return np.stack([np.convolve(row, np.hanning(8) / 3.5, "valid")
                     for row in noise.T], axis=1).astype("<f4").tobytes()


def trim_mix(source, target):
    # Shorten only the presentation in the known stereo24 fixture. Keep
    # all ten seconds of encoded AAC, but let an editor play only five.
    data = bytearray(source.read_bytes())
    limit = data.index(b"mdat")
    track = data.rindex(b"tkhd", 0, limit)
    edits = data.index(b"elst", track, limit)
    assert data[track + 4] == data[edits + 4] == 0
    assert data[edits + 8:edits + 12] == (1).to_bytes(4, "big")
    assert b"soun" in data[edits:limit]
    for pos in (track + 24, edits + 12):
        assert data[pos:pos + 4] == (10 * 240000).to_bytes(4, "big")
        data[pos:pos + 4] = (5 * 240000).to_bytes(4, "big")
    target.write_bytes(data)
    with av.open(str(target)) as media:
        assert media.streams.video[0].frames == 240
        audio = media.streams.audio[0]
        assert audio.duration * audio.time_base == 5
        assert sum(frame.samples for frame in media.decode(audio=0)) == 5 * 48000


def make(base, fps, channels):
    from imageio_ffmpeg import get_ffmpeg_exe

    base.mkdir(parents=True, exist_ok=True)
    for seed, name in enumerate([PLAN["reference"], *PLAN["sources"]]):
        source = DEMO / name
        with av.open(str(source)) as media:
            count = media.streams.video[0].frames
        # Keep every frame of the demo, playing the same cuts faster at 29.97.
        video = ["-c:v", "copy"] if fps == PLAN["fps"] else [
            "-c:v", "libx264", "-preset", "fast", "-crf", "17", "-g", "30", "-threads:v", "2"
        ]
        target = MIX if seed == 0 else name
        audio_channels = channels if seed == 0 else 2
        subprocess.run([
            get_ffmpeg_exe(), "-loglevel", "error", "-y",
            *(["-r", str(fps)] if fps != PLAN["fps"] else []), "-i", str(source),
            "-f", "f32le", "-ar", str(RATE), "-ac", str(audio_channels), "-i", "-",
            "-map", "0:v:0", "-map", "1:a:0", *video,
            "-c:a", "aac", "-b:a", "192k", "-movie_timescale", "240000",
            "-movflags", "+faststart", str(base / target)
        ], input=signal(int(count * RATE / fps), audio_channels, seed), check=True, timeout=90)
    print(f"Created {base.name} at {fps} fps with {channels}-channel AAC.")
    if base.name == "stereo24":
        trim_mix(base / MIX, base / "trimmed.mp4")
        # An audio issue may rule out A1. It must never prevent the video
        # track from being recovered from otherwise valid footage.
        for name, maps, changes in [
            ("short", ["0:v", "0:a"], ["-af", "atrim=end=5"]),
            ("dual", ["0:v", "0:a", "0:a"], []),
            ("surround", ["0:v", "0:a"], ["-ac", "6"]),
            ("reversed", ["0:a", "0:v"], ["-ar", "44100"]),
        ]:
            flags = [arg for stream in maps for arg in ("-map", stream)]
            subprocess.run([
                get_ffmpeg_exe(), "-loglevel", "error", "-y", "-i", str(base / MIX),
                *flags, "-c:v", "copy", "-c:a", "aac", *changes,
                str(base / (name + ".mp4"))
            ], check=True, timeout=60)


def pictures(path, fps):
    rows = []
    with av.open(str(path)) as media:
        video, = media.streams.video
        assert video.average_rate == fps
        for i, frame in enumerate(media.decode(video=0)):
            assert (frame.width, frame.height) == (640, 360)
            assert abs(frame.pts * frame.time_base - i / fps) <= Fraction(1, 1000)
            thumb = frame.to_image().resize((32, 18), Image.Resampling.BOX)
            rows.append(np.asarray(thumb).reshape(-1))
    return np.asarray(rows, dtype=np.float32)


def samples(path, channels):
    blocks = []
    count = 0
    with av.open(str(path)) as media:
        stream, = media.streams.audio
        assert stream.start_time == 0
        for frame in media.decode(audio=0):
            assert frame.sample_rate == RATE and len(frame.layout.channels) == channels
            # Matroska timestamps round to milliseconds. The PCM count is exact.
            assert abs(frame.pts * frame.time_base - Fraction(count, RATE)) <= Fraction(1, 2000)
            data = frame.to_ndarray()
            blocks.append(data if frame.format.is_planar else data.reshape(-1, channels).T)
            count += frame.samples
    return np.concatenate(blocks, axis=1).astype(np.float64)


def verify_audio(reference, output, frames):
    assert output.shape == (2, reference.shape[1]), output.shape
    # MLT pans mono to stereo at equal power. Stereo retains each channel as is.
    expected = 1 / np.sqrt(2) if len(reference) == 1 else 1
    bounds = np.rint(np.linspace(0, reference.shape[1], frames + 1)).astype(int)
    for label, original, channel in zip("LR", np.broadcast_to(reference, output.shape), output):
        stats = []
        rounded_windows = 0
        # Check a window per frame, so a bad join cannot hide in a file average.
        for i, (start, end) in enumerate(zip(bounds, bounds[1:])):
            x, y = original[start:end], channel[start:end]
            size = 1 << (2 * len(x) - 1).bit_length()
            cross = np.fft.irfft(np.fft.rfft(y, size) * np.fft.rfft(x, size).conj())
            peak = int(np.argmax(cross))
            lag = peak if peak < size // 2 else peak - size
            gain = (x @ y) / (x @ x)
            corr = (x @ y) / np.sqrt((x @ x) * (y @ y)) if y.any() else 0
            error = np.max(np.abs(y - x * expected))
            relative = corr > 0.99999 and abs(gain - expected) < 0.0001
            # A 16-bit intermediate changes relative metrics near silence.
            # When those metrics fail, require an exact sample-by-sample
            # match to the reference rounded to signed 16-bit PCM.
            if not relative:
                pcm16 = np.clip(np.rint(x * expected * 32768), -32768, 32767) / 32768
                relative = np.array_equal(y, pcm16)
                rounded_windows += int(relative)
            assert lag == 0 and relative and error < 0.0002, (
                f"{label} window {i}: lag={lag} samples, gain={gain}, correlation={corr}, peak error={error}"
            )
            stats.append((gain, corr, error))
        gains, corr, error = np.transpose(stats)
        print(f"  {label}: {len(channel)} samples, lag 0, gain {min(gains):.6f}..{max(gains):.6f}, "
              f"min correlation {min(corr):.9f}, peak error {max(error):.2g}, "
              f"exact PCM16 comparisons {rounded_windows}")


def slip_video(work, reference):
    # Move only V1. This distinguishes the actual source pictures from the
    # near-identical finished reference while A1 should play exactly as before.
    project = ET.parse(work / "audio.mlt")
    resources = project.findall("./chain/property[@name='resource']")
    assert {prop.text for prop in resources} == {*PLAN["sources"], reference}
    entries = project.findall("./playlist[@id='playlist0']/entry")
    assert len(entries) == len(PLAN["cuts"])
    for entry in entries:
        for key in ["in", "out"]:
            entry.set(key, str(int(entry.get(key)) + 1))
    project.write(work / "slipped.mlt", encoding="utf-8", xml_declaration=True)


def check(base, fps, channels, melt, filename=MIX):
    binary = shutil.which(melt)
    if not binary:
        raise SystemExit("Pass the path to an installed melt executable.")
    shots = [(name, pictures(base / name, fps)) for name in PLAN["sources"]]
    keys = [(name, i) for name, rows in shots for i in range(len(rows))]
    vectors = np.concatenate([rows for _, rows in shots])
    truth = [(cut["source"], cut["sourceStart"] + i)
             for cut in PLAN["cuts"] for i in range(cut["end"] - cut["start"])]
    reference = samples(base / filename, channels)
    # Some AAC decoders leave padding from the final 1024-sample block.
    count = int(len(truth) * RATE / fps)
    assert count <= reference.shape[1] < count + 1024
    with tempfile.TemporaryDirectory(dir=base) as folder:
        work = Path(folder)
        for name in [*PLAN["sources"], filename, "audio.mlt"]:
            shutil.copyfile(base / name, work / name)
        slip_video(work, filename)
        for slip, name in enumerate(["audio", "slipped"]):
            render = name + ".mkv"
            subprocess.run([
                str(Path(binary).resolve()), "-silent", name + ".mlt", "-consumer", "avformat:" + render,
                "vcodec=ffv1", "pix_fmt=yuv420p", "acodec=pcm_f32le", f"ar={RATE}", "channels=2",
                "real_time=-1", "threads=2",
            ], cwd=work, check=True, timeout=90)
            output = pictures(work / render, fps)
            assert len(output) == len(truth)
            for i, (row, (source, pos)) in enumerate(zip(output, truth)):
                errors = ((vectors - row) ** 2).mean(axis=1)
                first, second = np.argsort(errors)[:2]
                assert errors[first] < errors[second] and keys[first] == (source, pos + slip), (
                    base.name, name, i, keys[first], (source, pos + slip)
                )
            print(f"{base.name}/{name}: {len(output)} V1 frames verified at {fps} fps.")
            verify_audio(reference[:, :count], samples(work / render, 2), len(truth))


def main():
    if not __debug__:
        raise SystemExit("Run without -O to enable verification.")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["make", "check"])
    parser.add_argument("directory", type=Path)
    parser.add_argument("melt", nargs="?", default="melt")
    args = parser.parse_args()
    if args.action == "check":
        # The release archive must work with the actual music as well as
        # with the calibration signals. Only use a locally built archive.
        with tempfile.TemporaryDirectory(dir=args.directory) as temp:
            sample = Path(temp) / "demo"
            sample.mkdir()
            with ZipFile(DEMO.parent / "dist/SpliceBack-example.zip") as archive:
                for name in [*PLAN["sources"], PLAN["reference"]]:
                    (sample / name).write_bytes(archive.read(name))
                (sample / "audio.mlt").write_bytes(archive.read("road-trip-mix.mlt"))
            check(sample, Fraction(PLAN["fps"]), 2, args.melt, PLAN["reference"])
    for name, fps, channels in CASES:
        base = args.directory / name
        if args.action == "make":
            make(base, fps, channels)
        else:
            check(base, fps, channels, args.melt)


if __name__ == "__main__":
    main()
