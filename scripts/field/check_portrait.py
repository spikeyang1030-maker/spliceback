"""Exercise the opt-in landscape search in offline Chrome using only repository media."""

import json
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory

import long_edit
from portrait import ROOT, render
from validation import write_json


def main():
    assets = ROOT / "demo"
    plan = json.loads((assets / "manifest.json").read_text(encoding="utf-8"))
    positions = [7, 193, 377, 252, 115]
    count = plan["cuts"][-1]["end"]
    plan.update(sourceDir="demo", frames=count,
                profiles={"offset": {"reference": "offset.mp4", "xByCut": positions}})
    with TemporaryDirectory() as temp:
        output = Path(temp)
        sequence = render(assets, plan["cuts"], positions, width=202, height=360)
        long_edit.encode(output / "offset.mp4", sequence, (180, 320, 24), count)
        write_json(output / "manifest.json", plan)
        subprocess.run(["node", "scripts/measure_portrait.mjs", str(output)], cwd=ROOT, check=True, timeout=120)
        report = json.loads((output / "portrait.json").read_text(encoding="utf-8"))
        if (report["frames"]["correct"] != count or report["shots"]["exact"] != len(positions)
                or report["crop"]["maxAbsDx"] > 2):
            raise SystemExit("Landscape recovery changed on the five-shot road trip")


if __name__ == "__main__":
    main()
