"""Bundle a blind, local comparison of the two published matcher implementations."""
import argparse
from base64 import b64encode
import hashlib
import html
import json
from pathlib import Path

import long_edit

ROOT = Path(__file__).resolve().parents[2]
# Pin both matcher bundles so that a newer editor cannot accidentally
# change the comparison. Build the second HTML from commit c953559.
BEFORE = "59fd16f271636a186417034c26adae83e38b994be4a3d045ce89fb5dd1baa963"
AFTER = "d835fce5ad482a740509a01cf99a8f7d542422f710a37424afccbcf2964de0d2"


def worker(path, expected):
    source = path.read_text(encoding="utf-8")
    prefix = "const WORKER_SOURCE="
    if source.count(prefix) != 1:
        raise ValueError(f"Cannot locate the matcher in {path}")
    code, _ = json.JSONDecoder().raw_decode(source.partition(prefix)[2])
    if hashlib.sha256(code.encode()).hexdigest() != expected:
        raise ValueError(f"Unexpected matcher in {path}. See docs/jumps.md for the pinned builds.")
    return code


def build(args):
    output = ROOT / "dist" / "jumps"
    output.mkdir(parents=True, exist_ok=True)
    source = args.sources / "station.mp4"
    long_edit.verify(source, 300, long_edit.SOURCE)
    cuts = [
        {"start": start, "end": end, "sourceStart": at, "source": source.name}
        for start, end, at in [(0, 48, 128), (48, 103, 175), (103, 160, 231)]
    ]
    movie = output / "finished.mp4"
    long_edit.encode(movie, long_edit.assemble(args.sources, cuts), long_edit.PROFILES["normal"], 160)
    data = {
        "workers": [worker(args.before, BEFORE), worker(args.after, AFTER)],
        "media": [[f.name, b64encode(f.read_bytes()).decode()] for f in [movie, source]],
        "cuts": cuts,
    }
    license_text = "\n\n".join([
        "SpliceBack", (ROOT / "LICENSE").read_text(encoding="utf-8"),
        "Mediabunny 1.66.8 · Vanilagy\nUnmodified sources under MPL-2.0\n"
        "https://registry.npmjs.org/mediabunny/-/mediabunny-1.66.8.tgz",
        (ROOT / "node_modules/mediabunny/LICENSE").read_text(encoding="utf-8"),
    ])
    template = (ROOT / "demo/jumps.html").read_text(encoding="utf-8")
    text = template.replace("<!--NOTICES-->", html.escape(license_text))
    payload = json.dumps(data, separators=(",", ":")).replace("<", "\\u003c")
    result = text.replace("/*DATA*/", payload)
    (output / "index.html").write_text(result, encoding="utf-8", newline="\n")
    print(f"Built dist/jumps/index.html ({len(result.encode()):,} bytes)")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("sources", type=Path, help="Output folder from scripts/field/long_edit.py")
    parser.add_argument("before", type=Path, help="SpliceBack.html from the 0.5.0 release")
    parser.add_argument("after", type=Path, nargs="?", default=ROOT / "dist/SpliceBack.html")
    build(parser.parse_args())
