"""Build local speech fixtures. Only --download allows network access."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import time
from urllib.error import HTTPError
from urllib.parse import quote
from urllib.request import Request, urlopen

from imageio_ffmpeg import get_ffmpeg_exe
import numpy as np


ROOT = Path(__file__).resolve().parents[2] / ".cache" / "voice-repeat"
RATE = 48000
FF = [get_ffmpeg_exe(), "-v", "error", "-y"]
BASE = "https://upload.wikimedia.org/wikipedia/commons/"
FILES = (
    ("zh-analects.ogg", "b/b0/論語-學而第一.ogg", 2335251,
     "8d2e7838089795267ec91c7b00f27ea7f2a16f15c60e9d83a652b5fa5c78d693"),
    ("en-oz.ogg", "c/c5/LibriVox_-_The_Wonderful_Wizard_of_Oz_01.ogg", 4225244,
     "d8cc2290da05192de7a1d4401fac4224caaadfde326027e14affac655724218f"),
    ("en-raven.ogg", "b/b5/LibriVox_-_The_Raven_-_Chris_Goringe.ogg", 9126407,
     "9d8bc88e382c47b9493e3e881931692be893e69c602761072f9f80ae41ae7db0"),
)


def originals(download):
    fetched = False
    for name, remote, size, expected in FILES:
        path = ROOT / name
        new = not path.exists()
        if new:
            if not download:
                raise SystemExit(f"Missing {path}. Supply the original or opt in with --download.")
            if fetched:
                time.sleep(5)
            req = Request(BASE + quote(remote), headers={
                "User-Agent": "SpliceBackLocalResearch/1.0 (Wikimedia Commons speech fixture verification)"
            })
            try:
                with urlopen(req, timeout=45) as response:
                    data = response.read(size + 1)
            except HTTPError as err:
                if err.code != 429:
                    raise
                delay = err.headers.get("Retry-After", "60")
                raise SystemExit(f"Commons rate limit. Retry-After {delay}. Rerun to resume.")
            fetched = True
        else:
            data = path.read_bytes()
        if len(data) != size or sha256(data).hexdigest() != expected:
            raise SystemExit(f"{name} failed verification. No file written.")
        if new:
            with path.open("xb") as out:
                out.write(data)


def encode(samples, *options):
    subprocess.run([*FF, "-f", "f32le", "-ar", str(RATE), "-ac", "1", "-i", "pipe:0", *options],
                   input=samples.astype("<f4").tobytes(), check=True, timeout=120)


def random_cuts(seed):
    rng = np.random.default_rng(seed)
    start = 3.043
    while start < 179:
        end = start + rng.uniform(.62, 5.35)
        yield start, end
        start = end + rng.uniform(.075, 1.55)


def shorten_pauses(wave):
    level = np.sqrt(np.mean(wave.reshape(-1, 480)**2, axis=1))
    quiet = level < .04 * np.sqrt(np.mean(wave**2))
    edges = np.flatnonzero(np.diff(np.r_[False, quiet, False]))
    start = 0.
    for lo, hi in edges.reshape(-1, 2):
        if lo/100 - start > .40 and hi - lo > 28:
            yield start, lo/100 + .04
            start = hi/100 - .04
    if 185 - start > .3:
        yield start, 185.


def edit(wave, spans, gain):
    rng = np.random.default_rng(51)
    parts, truth = [], []
    pos = 0
    for start, end in spans:
        a, b = round(start * RATE), round(end * RATE)
        parts.append(wave[a:b] * (rng.uniform(.35, 1.32) if gain else 1))
        # Half-open ranges in mix samples, with source minus mix offset.
        truth.append([pos, pos + b - a, a - pos])
        pos += b - a
    return np.concatenate(parts), truth


def insert_tones(mix, truth):
    tone = .12 * np.sin(np.arange(3 * RATE) * 333 * 2 * np.pi / RATE)
    parts, spans = [tone], [[0, len(tone), None]]
    for lo, hi, shift in [(0, 20, 3), (20, 42, 6)]:
        left, right, delay = lo * RATE, hi * RATE, shift * RATE
        parts.extend([mix[left:right], tone])
        for a, b, offset in truth:
            if a < right and b > left:
                spans.append([max(a, left) + delay, min(b, right) + delay, offset - delay])
        spans.append([right + delay, right + delay + len(tone), None])
    return np.concatenate(parts), spans


def build(path):
    folder = ROOT / path.stem
    folder.mkdir(exist_ok=True)
    raw = subprocess.check_output([*FF, "-i", path, "-ac", "1", "-ar", str(RATE),
                                   "-f", "f32le", "-"], timeout=120)
    wave = np.frombuffer(raw, dtype="<f4")[:185 * RATE]
    encode(wave, "-f", "lavfi", "-i", "testsrc2=duration=185:size=192x108:rate=25",
           "-map", "1:v:0", "-map", "0:a:0", "-c:v", "libx264", "-preset", "veryfast",
           "-g", "25", "-crf", "28", "-c:a", "aac", "-b:a", "96k", folder / "camera.mp4")
    seed = 359590 if path.stem == "en-raven" else 402115
    random = edit(wave, random_cuts(seed), True)
    pause = edit(wave, shorten_pauses(wave), False)
    encode(random[0], "-c:a", "pcm_s16le", folder / "random.wav")
    for label, (mix, truth) in [("random", random), ("pause", pause), ("ad", insert_tones(*random))]:
        encode(mix, "-c:a", "libmp3lame", "-b:a", "80k", folder / f"{label}.mp3")
        (folder / f"{label}.json").write_text(json.dumps(truth), encoding="utf8")
        print(path.stem, label, len(mix), "samples")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("--download", action="store_true", help="Fetch missing originals from Commons")
    ROOT.mkdir(parents=True, exist_ok=True)
    originals(parser.parse_args().download)
    for name, *_ in FILES:
        build(ROOT / name)
