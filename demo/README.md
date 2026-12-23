# Road trip

Follow a camper across sandstone mesas, past an alpine lake and onto a coastal bridge at moonrise. All three scenes are drawn in code. They use no external images, fonts or audio.

The three silent source clips each run for 7 seconds (168 frames). [reference.mp4](reference.mp4) is a 10-second edit with five shots and four hard cuts. It revisits two sources and uses the later part of the lake shot first. All four videos use 640 × 360 H.264 at 24 fps in 4:2:0 color.

Only the finished video has music. [Last Light](score.py) is a short original stereo score synthesized at 48 kHz. The keys, strings and bass land on the final chord at frame 184 as the lighthouse appears. Try changing a source in point in the recovered MLT project with A1 enabled. The score continues because that audio clip links to the finished video.

The [silent reference](legacy/reference.mp4) is retained for reviews saved in 0.2.0. Its video packets are identical to those of the new version. The browser build uses the same picture data for both files.

[manifest.json](manifest.json) records the expected edit. Frame numbers start at zero. Each shot includes `start` and excludes `end`. For example, frame 42 of the edit is frame 82 of `alpine.mp4`. Frame 94 switches to frame 97 of `mesa.mp4`.

## Render again

The MP4s are ready to use. To replace them with a fresh render, run these commands from the repository root in a Python virtual environment.

```sh
python -m pip install Pillow imageio-ffmpeg numpy
python demo/render.py
```

[scenery.py](scenery.py) draws the landscapes. [tour.py](tour.py) moves each layer at a different speed and rotates the wheels according to distance traveled. [render.py](render.py) encodes the three takes, then decodes, trims and re-encodes the selected frames using FFmpeg. Rendering uses fixed seeds. Different Pillow and FFmpeg builds can produce slightly different pixels or compressed files.

The included clips were rendered with Python 3.14, Pillow 13.0.0, NumPy 2.5.5 and imageio-ffmpeg 0.8.2 (FFmpeg 9.0.2). To hear the score alone, run `python demo/score.py`. It writes `demo/score.wav`.
