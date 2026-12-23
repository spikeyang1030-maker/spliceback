"""Download the optional CC0 clips and build test media under .cache/field."""

import argparse
from fractions import Fraction
import hashlib
import json
from pathlib import Path
from urllib.request import Request, urlopen

import av
from PIL import ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
CACHE = HERE.parents[1] / ".cache" / "field"
PLAN = json.loads((HERE / "manifest.json").read_text(encoding="utf-8"))
FPS = PLAN["fps"]
SIZE = (640, 360)
SECONDS = 6
MEDIA = {
    "geese": (
        "7/79/Canada_goose_family.webm", 2_896_005,
        "fe72caf7e6c230fbdc14b621b25a90ebc33f24e13c9aa72259e1491b67e8884e",
    ),
    "ocean": (
        "5/5d/Ocean_in_Sommaroy.webm", 2_928_602,
        "76ce45cfcb54b120f41b7d0c16ff5dde770af34dc2aa40bc961ea4ee5b4847f5",
    ),
    "forest": (
        "4/45/Pileated_Woodpecker.webm", 8_052_751,
        "a964ed834ca8fe3f401f537ead4792a08340fbbdf0c930c18078d93c77fb5ac7",
    ),
}
CAPTIONS = (
    (25, 71, "On the move"),
    (97, 135, "A quiet shoreline"),
    (171, 218, "Back among the trees"),
)


def fetch(name, offline):
    path, length, digest = MEDIA[name]
    target = CACHE / (name + ".webm")
    if target.exists():
        data = target.read_bytes()
    elif offline:
        raise FileNotFoundError(f"Offline mode requires {target}")
    else:
        url = "https://upload.wikimedia.org/wikipedia/commons/" + path
        print(f"Downloading {url} ({length:,} bytes)", flush=True)
        req = Request(url, headers={"User-Agent": "SpliceBack/0.1 (optional field test)"})
        with urlopen(req, timeout=45) as response:
            data = response.read(length + 1)
    if len(data) != length or hashlib.sha256(data).hexdigest() != digest:
        raise ValueError(f"Unexpected size or SHA-256 digest for {target.name}")
    if not target.exists():
        target.write_bytes(data)
    return target


def sample(path):
    # Pick the first frame at or after each sample time, starting one second in.
    with av.open(str(path)) as src:
        n = 0
        for frame in src.decode(video=0):
            if frame.pts * frame.time_base >= 1 + Fraction(n, FPS):
                yield frame
                n += 1
                if n == SECONDS * FPS:
                    return
    raise ValueError(f"Short recording in {path.name}")


def encode(name, frames, count, crf, size=SIZE):
    path = CACHE / name
    with av.open(str(path), "w", options={"movflags": "+faststart"}) as dst:
        stream = dst.add_stream("libx264", rate=FPS)
        stream.cctx.width, stream.cctx.height = size
        stream.cctx.pix_fmt = "yuv420p"
        stream.cctx.options = {
            "crf": str(crf), "preset": "medium", "g": str(FPS), "threads": "2"
        }
        for i, frame in enumerate(frames):
            frame = frame.reformat(width=size[0], height=size[1], format="yuv420p")
            frame.pts = i
            frame.time_base = Fraction(1, FPS)
            frame.pict_type = av.video.frame.PictureType.NONE
            dst.mux(stream.encode(frame))
        dst.mux(stream.encode())

    with av.open(str(path)) as src:
        stream = src.streams.video[0]
        codec = stream.cctx
        timestamps = [f.pts * f.time_base for f in src.decode(video=0)]
        if (len(src.streams) != 1 or stream.average_rate != FPS
                or (codec.width, codec.height) != size
                or codec.name != "h264" or codec.pix_fmt != "yuv420p"
                or timestamps != [Fraction(i, FPS) for i in range(count)]):
            raise ValueError(f"Unexpected stream format or timing in {path.name}")
    print(name, count, "frames", path.stat().st_size, "bytes")


def caption(frame, index, font):
    for start, end, text in CAPTIONS:
        if start <= index < end:
            image = frame.to_image()
            draw = ImageDraw.Draw(image, "RGBA")
            draw.rounded_rectangle((180, 293, 460, 331), radius=5, fill=(13, 19, 24, 195))
            draw.text((320, 311), text, font=font, fill="white", anchor="mm")
            return av.VideoFrame.from_image(image)
    return frame


def assemble(captions=False):
    font = ImageFont.load_default(size=20) if captions else None
    for cut in PLAN["cuts"]:
        with av.open(str(CACHE / cut["source"])) as src:
            for n, frame in enumerate(src.decode(video=0)):
                index = n - cut["sourceStart"] + cut["start"]
                if index < cut["start"]:
                    continue
                if index >= cut["end"]:
                    break
                yield caption(frame, index, font) if captions else frame


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--offline", action="store_true", help="Require all three cached WebMs")
    args = parser.parse_args()
    CACHE.mkdir(parents=True, exist_ok=True)

    for name in MEDIA:
        original = fetch(name, args.offline)
        encode(name + ".mp4", sample(original), SECONDS * FPS, crf=19)

    count = PLAN["cuts"][-1]["end"]
    encode("reference.mp4", assemble(), count, crf=24)
    encode("captioned.mp4", assemble(captions=True), count, crf=24)
    encode("proxy.mp4", assemble(), count, crf=32, size=(426, 240))

    # Keep the unavailable shot in the truth table so the verifier can score it.
    variants = {
        "manifest": PLAN,
        "captioned": {**PLAN, "reference": "captioned.mp4"},
        "proxy": {**PLAN, "reference": "proxy.mp4"},
        "missing": {**PLAN, "sources": ["forest.mp4", "geese.mp4"]},
    }
    for name, plan in variants.items():
        path = CACHE / (name + ".json")
        path.write_text(json.dumps(plan, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
