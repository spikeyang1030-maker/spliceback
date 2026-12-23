"""Make a shorter MP3 from the road trip, or render and check the recovered project."""
import argparse
from pathlib import Path
import shutil
import subprocess

import av
import numpy as np

from check_shotcut import SHORT_SPANS
from verify_mix import DEMO, RATE, samples

SAMPLES = RATE // 24
NAME = "last-light.mp3"


def make(base):
    from imageio_ffmpeg import get_ffmpeg_exe
    base.mkdir(exist_ok=True, parents=True)
    movie = base / "reference.mp4"
    shutil.copyfile(DEMO / movie.name, movie)
    original = samples(movie, 2)
    parts = []
    for start, stop in SHORT_SPANS:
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


def check(base, melt, *, editor=False):
    expected = [i for a,b in SHORT_SPANS for i in range(a,b)]
    binary = shutil.which(melt)
    if not binary:
        raise SystemExit("Set the path to melt with --melt.")
    frames = np.stack(list(pictures(base/"reference.mp4")))
    # Decode MP3 independently. MP3 timestamps can include encoder delay.
    with av.open(str(base/NAME)) as f:
        source = np.concatenate([block.to_ndarray() for block in f.decode(audio=0)], axis=1).astype(np.float64)
    first_save = None
    for name in (["before-1", "saved-1", "saved-2"] if editor else ["short"]):
        render = name + ".mkv"
        subprocess.run([str(Path(binary).resolve()), "-silent", name + ".mlt", "-consumer", "avformat:" + render,
                        "vcodec=ffv1", "pix_fmt=yuv420p", "acodec=pcm_f32le", "ar=48000", "channels=2",
                        "real_time=-1", "threads=2"], cwd=base, check=True, timeout=90)
        for i,(frame, target) in enumerate(zip(pictures(base/render),expected,strict=True)):
            nearest = np.argmin(((frames - frame)**2).sum(axis=1))
            assert nearest == target, (name,i,nearest,target)
        print(f"{name}: {len(expected)} frames, all at the expected source positions.")
        rendered = samples(base/render,2)
        assert source.shape == rendered.shape == (2,len(expected)*SAMPLES)
        for channel,x,y in zip("LR", source, rendered):
            peak = np.max(np.abs(x-y))
            assert peak < .0002, (name,channel,peak)
            for i,(a,b) in enumerate(zip(x.reshape(-1,SAMPLES), y.reshape(-1,SAMPLES))):
                lag = np.argmax(np.correlate(b,a,"full")) - (SAMPLES-1)
                assert lag == 0, (name,channel,i,lag)
            print(f"  {channel}: {len(x)} samples, zero lag across every frame, peak difference {peak:.8f}")
        if name == "saved-1":
            first_save = rendered
        if name == "saved-2":
            assert np.array_equal(first_save, rendered), "The second edit changed the sound"


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Run without -O to enable verification.")
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("action", choices=["make","check","editor"])
    p.add_argument("directory", type=Path)
    p.add_argument("--melt", default="melt")
    args = p.parse_args()
    if args.action == "make":
        make(args.directory)
    else:
        check(args.directory, args.melt, editor=args.action == "editor")
