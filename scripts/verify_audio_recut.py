"""Make a shorter MP3 from the road trip, or render and check the recovered project."""
import argparse
from pathlib import Path
import shutil
import subprocess

import av
import numpy as np

from verify_mix import DEMO, RATE, samples

# Half-open intervals in the 24 fps video. Only the verifier knows these positions.
SPANS = [(0,42), (56,92), (112,141), (184,239)]
SAMPLES = RATE // 24
NAME = "last-light.mp3"


def make(base):
    from imageio_ffmpeg import get_ffmpeg_exe
    base.mkdir(exist_ok=True, parents=True)
    movie = base / "reference.mp4"
    shutil.copyfile(DEMO / movie.name, movie)
    original = samples(movie, 2)
    parts = []
    for start, stop in SPANS:
        audio = original[:, start*SAMPLES:stop*SAMPLES].copy()
        # Short fades keep the music free of clicks at the three new joins.
        ramp = np.linspace(0, 1, RATE//200)
        audio[:, :len(ramp)] *= ramp
        audio[:, -len(ramp):] *= ramp[::-1]
        parts.append(audio)
    data = np.concatenate(parts, axis=1).T.astype("<f4")
    subprocess.run([get_ffmpeg_exe(), "-v", "error", "-y", "-f", "f32le", "-ar", str(RATE),
                    "-ac", "2", "-i", "-", "-c:a", "libmp3lame", "-b:a", "128k", str(base / NAME)],
                   input=data.tobytes(), check=True, timeout=60)


def pictures(path):
    with av.open(str(path)) as movie:
        for i, f in enumerate(movie.decode(video=0)):
            assert (f.width,f.height) == (640,360)
            assert abs(float(f.time) - i/24) < .001
            yield np.asarray(f.to_image().resize((32,18))).reshape(-1).astype(np.float32)


def check(base, melt):
    expected = [i for a,b in SPANS for i in range(a,b)]
    binary = shutil.which(melt)
    if not binary:
        raise SystemExit("Set the path to melt with --melt.")
    subprocess.run([str(Path(binary).resolve()), "-silent", "short.mlt", "-consumer", "avformat:short.mkv",
                    "vcodec=ffv1", "pix_fmt=yuv420p", "acodec=pcm_f32le", "ar=48000", "channels=2",
                    "real_time=-1", "threads=2"], cwd=base, check=True, timeout=90)
    frames = np.stack(list(pictures(base/"reference.mp4")))
    for i,(frame, target) in enumerate(zip(pictures(base/"short.mkv"),expected,strict=True)):
        nearest = np.argmin(((frames - frame)**2).sum(axis=1))
        assert nearest == target, (i,nearest,target)
    print(f"Picture: {len(expected)} frames, all at the expected source positions.")
    # Decode MP3 independently. MP3 timestamps can include encoder delay.
    with av.open(str(base/NAME)) as f:
        source = np.concatenate([block.to_ndarray() for block in f.decode(audio=0)], axis=1)
    rendered = samples(base/"short.mkv",2)
    assert source.shape == rendered.shape == (2,len(expected)*SAMPLES)
    for name,x,y in zip("LR", source.astype(np.float64), rendered):
        assert np.max(np.abs(x-y)) < .0002
        for a,b in zip(x.reshape(-1,SAMPLES), y.reshape(-1,SAMPLES)):
            assert np.argmax(np.correlate(b,a,"full")) == SAMPLES-1
        print(f"{name}: {len(x)} samples, zero lag across every frame.")


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Run without -O to enable verification.")
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("action", choices=["make","check"])
    p.add_argument("directory", type=Path)
    p.add_argument("--melt", default="melt")
    args = p.parse_args()
    if args.action == "make":
        make(args.directory)
    else:
        check(args.directory,args.melt)
