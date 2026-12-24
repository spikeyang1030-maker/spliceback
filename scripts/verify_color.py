"""Run python -B scripts/verify_color.py to check SD H.264 exports in offline Chrome."""
import json
from pathlib import Path
import subprocess
import tempfile

import av
import imageio_ffmpeg
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
ORIGINAL = ROOT / "demo/alpine.mp4"
# Each row selects from untagged, SMPTE 170M and BT.709. Leave unused files
# in the bin to catch colour decisions based on the bin instead of the edit.
CASES = {"auto": [0], "601": [1], "709": [2],
         "auto-first": [0, 1, 2], "601-first": [1, 2, 0], "709-first": [2, 0, 1]}
STARTS = [108, 15, 154]
LENGTH = 8


def frames(path, count, tag):
    with av.open(path) as video:
        assert len(video.streams) == len(video.streams.video) == 1, path
        stream = video.streams.video[0]
        assert stream.average_rate == 24 and stream.frames == count, (path, stream.frames)
        for i, frame in zip(range(count), video.decode(video=0), strict=True):
            where = (path.name, i)
            assert frame.pts * frame.time_base * 24 == i, (where, "PTS", frame.time)
            assert (frame.width, frame.height) == (640, 360) and not frame.is_corrupt, where
            actual = (frame.color_primaries, frame.color_trc, frame.colorspace, frame.color_range)
            assert actual == tag, (where, actual, tag)
            yield frame.to_ndarray(format="yuv420p")


def fixtures(folder):
    source = list(frames(ORIGINAL, 168, (2, 2, 2, 0)))
    for label, code in [("smpte170m", 6), ("bt709", 1)]:
        target = folder / f"{label}.mp4"
        # Tag both the AVC bitstream and the MP4 without recompressing the pictures.
        metadata = (f"h264_metadata=colour_primaries={code}:transfer_characteristics={code}"
                    f":matrix_coefficients={code}:video_full_range_flag=0")
        subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(), "-nostdin", "-loglevel", "error",
                        "-i", ORIGINAL, "-an", "-c:v", "copy", "-bsf:v", metadata,
                        "-color_primaries", label, "-color_trc", label, "-colorspace", label,
                        "-color_range", "tv", "-movflags", "+write_colr", target], check=True)
        for i, picture in enumerate(frames(target, 168, (code, code, code, 1))):
            assert np.array_equal(picture, source[i]), (label, i)
    return [picture[:360] for picture in source]


def verify(folder, source, name, order):
    count = len(order) * LENGTH
    # All mixed timelines use BT.709 regardless of which take opens the edit.
    code = 1 if 2 in order else 6
    for i, picture in enumerate(frames(folder / f"{name}.mp4", count, (code, code, code, 1))):
        # PTS alone cannot detect a wrong picture presented on the right clock.
        target = STARTS[i // LENGTH] + i % LENGTH
        y = picture[:360].astype(np.int16)
        before, match, after = [np.abs(y - source[k]).mean() for k in range(target-1, target+2)]
        assert match < min(before, after), (name, i, target, before, match, after)

    errors = []
    for shot in range(len(order)):
        with Image.open(folder / f"{name}-{shot}.png") as image:
            assert image.size == (3*640, 360), image.size
            original, rendered, opposite = np.hsplit(np.array(image.convert("RGB"), np.int16), 3)
        # Calibrate against the same frame with the opposite matrix in this
        # browser. Leave room for encoder and display differences across machines.
        error = np.abs(rendered - original).mean()
        wrong = np.abs(rendered - opposite).mean()
        assert error < 0.7 * wrong, (name, shot, "RGB MAE", error, "opposite", wrong)
        errors.append(round(float(error), 2))
    print(name, count, "frames, RGB MAE per sampled shot", errors)


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Run without -O to enable verification.")
    with tempfile.TemporaryDirectory() as tmp:
        folder = Path(tmp)
        source = fixtures(folder)
        plan = dict(cases=CASES, starts=STARTS, length=LENGTH)
        subprocess.run(["node", "scripts/verify_color.mjs", folder, json.dumps(plan)],
                       cwd=ROOT, check=True, timeout=120)
        for name, order in CASES.items():
            verify(folder, source, name, order)
