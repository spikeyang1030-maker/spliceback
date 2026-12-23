# Add two seconds to a shot after losing the project

[Try the illustrated road trip](https://spikeyang1030-maker.github.io/spliceback/cut/) · [Try real footage](https://spikeyang1030-maker.github.io/spliceback/cut/camera/) · [Download the road trip for offline use](https://spikeyang1030-maker.github.io/spliceback/cut/SpliceBack-Cut.zip)

A finished movie tells you when a shot ended. The source recording can show you what happened next. SpliceBack looks for the frames shared by the two, then lets you change where each shot starts and ends. You need the original takes.

## Try a change

1. Open either exercise in desktop Chrome or Edge. The browser matches a ten-second movie against three video files. Each exercise starts on a shot with extra footage available.
2. Click **Bring back 2 seconds**. Watch the van cross the bridge or the geese cross the road. The green highlight marks footage outside the original cut.
3. Drag **Start** or **End**, or press a plus or minus button for a single frame. Change other shots too. Later shots move to accommodate each change. The small player previews one shot.
4. Choose **Make silent MP4** to see the entire new edit. **Download MP4** saves it. To keep editing, choose **Get project** and unzip the archive. Open `recut.mlt` in Shotcut. The CSV lists the cut points.

[![The third shot starts at frame 44 after a two-second extension. The movie now runs for twelve seconds.](camera-cut.png)](https://spikeyang1030-maker.github.io/spliceback/cut/camera/)

The camera example uses a 360p edit and silent 720p source videos. The browser decodes the selected source ranges and encodes a new 720p movie. The finished edit supplies the timing. All the output pixels come from the source videos.

## Use your own footage

Choose **Use my footage**, select one finished movie and all the takes, then **Find the cuts**. The browser processes the media locally. The example archives include their takes. With your files the ZIP contains only project data. Unzip beside the source videos and keep their filenames unchanged.

Choose **Review now** when a shot needs a source, or **Review timeline** to double-check the matches. Review uses the files already open in this tab. Assign a take to every shot, including any previously kept from the finished export. Choose **Trim shots** to come back. If you change a shot’s boundaries, source or in point, the editor warns you before discarding that shot’s trims. Other shots keep theirs.

Before reloading, choose **Save project → Download project**. To [resume](session.md), open **Use my footage** and select the JSON with the same media. For an embedded example, open that example and select only its JSON. **Get project** exports the new durations for Shotcut. **Export timeline** in review keeps the original timing.

- Use straight cuts at normal speed, one constant frame rate and starting timestamps of zero. Start with H.264 MP4. File support depends on your browser. Allow up to 128 takes and 120,000 frames total including the movie.
- The MP4 encoder needs WebCodecs H.264 support. All used takes must share even dimensions with at most 1920 × 1080 pixels in area. Stay within 60 fps, 120 seconds and 7,200 frames. Output is assembled in memory. Use the project download for longer edits or if encoding is unavailable.
- The recut exports picture only. Extending a shot changes the timing of everything after it. To [keep an existing mix](export.md#keep-the-finished-mix) at its original timing, choose **Review timeline → Export timeline**.
- Similar frames can produce a wrong match. In a separate test with a slowly changing clock face, the correct start was missing from the first four candidates. Inspect repeated motions and static shots manually. In a [longer test](long-edit.md), 42 of 72 shots matched exactly at 360p and 63 at 720p.

## What we checked

Each exercise embeds the four videos. The matching worker receives no answer key. The default selection uses a source filename so you can start on the relevant shot. The checks below use known cuts outside the app. Frame numbers start at zero, with the end excluded.

| Exercise | Shot | Original frames | After one click | Output |
| --- | --- | --- | --- | --- |
| Road trip | 05, moonrise.mp4 | [62, 118) | [14, 118) | 640 × 360 |
| Street crossing | 03, geese.mp4 | [92, 159) | [44, 159) | 1280 × 720 |

In both runs the movie went from 240 to 288 frames at 24 fps. In the street crossing, output frames 107 through 154 came from source frames 44 through 91. The final skyline shot moved later by exactly 48 frames.

- **Browser export.** We checked every presentation timestamp. In the road trip, all 288 frames had the expected closest match by full-resolution luma among 504 source frames. A separate one-frame extension passed the same check for all 241 frames. In the street crossing, all 288 grayscale thumbnails at 160 × 90 had the expected unique nearest match among 852 source thumbnails.
- **Shotcut project.** We extracted each browser ZIP into an empty directory and rendered the unchanged MLT project with Shotcut's command-line renderer on Windows. Both 12-second movies passed the respective frame checks. This exercise tests the renderer. It does not test interactive editing in Shotcut.

These are small, reproducible examples built from known takes. See the [larger evaluation](long-edit.md) for the limits of automatic recovery.

## Reproduce

From the repository root, use Node.js 24, desktop Chrome and Python with the packages below. The first exercise runs offline after installation.

```sh
npm ci --ignore-scripts
npm run check
npm test
npm run build
python -m pip install av==19.1.0 Pillow==13.0.0 numpy==2.5.5
node scripts/verify_cut.mjs
python scripts/verify_movie.py .cache/movie/demo.mp4 --extra 48
python scripts/verify_movie.py .cache/movie/one-frame.mp4 --extra 1
```

The [optional field build](../scripts/field/recut.py) uses three normalized takes from the nine-recording test. The first command downloads about 68 MB. Add `--offline` if the originals are cached. It also generates the rest of that test, which can take a few minutes.

```sh
python scripts/field/long_edit.py --seed 703619 --output .cache/long-confirm
python scripts/field/recut.py
npm run build -- --field
node scripts/verify_camera.mjs
python scripts/field/recut.py --check .cache/movie/camera.mp4
```

To test the project exports, extract `.cache/movie/demo.zip` and `.cache/movie/camera.zip` separately. Run this command inside each extracted folder with Shotcut's `melt` on your path. Repeat the matching Python check above with the corresponding path to `render.mp4` from the repository root.

```sh
melt -silent recut.mlt -consumer avformat:render.mp4 vcodec=libx264 crf=0 preset=ultrafast pix_fmt=yuv420p an=1 real_time=-1
```

### Camera footage

The silent 24 fps takes and edit are derived from [Shanghai at night by Tomtoom03](https://commons.wikimedia.org/wiki/File:Timelapse_de_nuit_de_la_vue_du_quartier_de_Lujiazui.webm), [Takeoff from Kolkata by Shyamal](https://commons.wikimedia.org/wiki/File:Takeoff_Kolkata.webm) and [Canada goose family by Packer1028](https://commons.wikimedia.org/wiki/File:Canada_goose_family.webm). All three are marked [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). [Plain text credits](camera-credits.txt)
