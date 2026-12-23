"""Build the SpliceBack road trip in this directory. See README.md."""

import json
from pathlib import Path
import subprocess
import tempfile

from imageio_ffmpeg import get_ffmpeg_exe

from score import RATE, score
from tour import HEIGHT, WIDTH, frame

HERE = Path(__file__).resolve().parent
FFMPEG = [get_ffmpeg_exe(), "-loglevel", "error", "-y"]
PLAN = json.loads((HERE / "manifest.json").read_text(encoding="utf-8"))
FPS = PLAN["fps"]


def encode(name, crf):
    return ["-an", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", str(crf),
            "-preset", "slow", "-g", str(FPS), "-movflags", "+faststart", str(HERE / name)]


def source(name):
    cmd = FFMPEG + ["-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{WIDTH}x{HEIGHT}",
                    "-framerate", str(FPS), "-i", "-"] + encode(name, 18)
    with subprocess.Popen(cmd, stdin=subprocess.PIPE) as process:
        for i in range(7 * FPS):
            process.stdin.write(frame(Path(name).stem, i / FPS).tobytes())
    if process.returncode:
        raise subprocess.CalledProcessError(process.returncode, cmd)


def soundtrack(source, target):
    # One uninterrupted stereo mix. Keep the original video packets intact.
    audio = score()
    assert audio.shape == (10 * RATE, 2)
    cmd = FFMPEG + [
        "-i", str(source), "-f", "f32le", "-ar", str(RATE), "-ac", "2", "-i", "-",
        "-map", "0:v:0", "-map", "1:a:0", "-c:v", "copy", "-c:a", "aac", "-b:a", "160k",
        "-chunk_duration", "11000000", "-movflags", "+faststart", str(target)
    ]
    subprocess.run(cmd, input=audio.astype("<f4").tobytes(), check=True)


def reference():
    # Trim decoded video by frame number to keep cuts exact even between keyframes.
    cmd = FFMPEG.copy()
    graph = []
    clips = []
    for i, cut in enumerate(PLAN["cuts"]):
        cmd += ["-i", str(HERE / cut["source"])]
        a = cut["sourceStart"]
        b = a + cut["end"] - cut["start"]
        label = f"[part{i}]"
        graph.append(f"[{i}:v]trim=start_frame={a}:end_frame={b},setpts=PTS-STARTPTS{label}")
        clips.append(label)
    graph.append("".join(clips) + f"concat=n={len(clips)}:v=1:a=0[out]")
    cmd += ["-filter_complex", ";".join(graph), "-map", "[out]"]
    with tempfile.TemporaryDirectory() as directory:
        silent = Path(directory) / "picture.mp4"
        subprocess.run(cmd + encode(silent, 23), check=True)
        soundtrack(silent, HERE / PLAN["reference"])


if __name__ == "__main__":
    for filename in PLAN["sources"]:
        print("Rendering", filename, flush=True)
        source(filename)
    print("Cutting", PLAN["reference"], flush=True)
    reference()
