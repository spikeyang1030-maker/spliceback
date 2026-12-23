# Road trip

Follow a camper across sandstone mesas, past an alpine lake and onto a coastal bridge at moonrise. All three scenes are drawn in code. They use no external images, fonts or audio.

The three source clips each run for 7 seconds (168 frames). [reference.mp4](reference.mp4) is a 10-second edit with five shots and four hard cuts. It revisits two sources and uses the later part of the lake shot first. All files are silent 640 × 360 H.264 video at 24 fps in 4:2:0 color.

[manifest.json](manifest.json) records the expected edit. Frame numbers start at zero. Each shot includes `start` and excludes `end`. For example, frame 42 of the edit is frame 82 of `alpine.mp4`. Frame 94 switches to frame 97 of `mesa.mp4`.

## Render again

The MP4s are ready to use. To replace them with a fresh render, run these commands from the repository root in a Python virtual environment.

```sh
python -m pip install Pillow imageio-ffmpeg
python demo/render.py
```

[scenery.py](scenery.py) draws the landscapes. [tour.py](tour.py) moves each layer at a different speed and rotates the wheels according to distance traveled. [render.py](render.py) encodes the three takes, then decodes, trims and re-encodes the selected frames using FFmpeg. Rendering uses fixed seeds. Different Pillow and FFmpeg builds can produce slightly different pixels or compressed files.

The included clips were rendered with Python 3.14, Pillow 13.0.0 and imageio-ffmpeg 0.8.2 (FFmpeg 9.0.2).
