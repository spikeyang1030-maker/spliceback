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

## Hear the two missing seconds

[Compare both cuts](https://spikeyang1030-maker.github.io/spliceback/recut/) or [open the sound exercise](https://spikeyang1030-maker.github.io/spliceback/cut/sound/). The finished movie has music. The three original takes have their own [synthesized sounds](../demo/location_sound.py), including two horn taps as the van crosses the bridge. The taps start at source frames 25 and 36. A shot starting at frame 62 misses both.

1. In the sound exercise, click the speaker by **Play shot**. Play the lighthouse shot once. You can hear the van and the surf.
2. Choose **Bring back 2 seconds**. The new shot begins at frame 14. Listen for the horn taps in those extra frames. In the twelve-second movie they start at 8.125 s and about 8.583 s.
3. Choose **MP4 with take audio** to render the entire movie. Press play to listen, then choose **Download MP4**. The van, wind and surf come from the takes. Music from the old edit stays out.
4. To continue in Shotcut, choose **Get project → Use audio from the takes → Download ZIP**. Unzip everything into one directory, then open `recut.mlt` in Shotcut. Each clip on V1 uses one source range for both sound and picture. The finished movie and its music are absent. [Download this project with the three takes](https://spikeyang1030-maker.github.io/spliceback/cut/sound/SpliceBack-horn.zip).

The speaker controls preview only. **Make silent MP4** and the Shotcut checkbox are separate choices. To offer the option, SpliceBack checks each used take for a single AAC-LC mono or stereo track at 44.1 or 48 kHz with timing that covers the picture. If a track fails the checks, you can still export a picture-only project. Listen at each cut for abrupt changes in background sound. The checks cannot tell whether a recording was already out of sync.

[Download all four input files](https://spikeyang1030-maker.github.io/spliceback/cut/sound/SpliceBack-Sound.zip) to repeat the recovery with **Use my footage**. The files have the same names as the silent road trip takes. Keep the two sets separate. To resume a built-in sound exercise, select the saved JSON in the sound exercise itself.

## Export a movie with take audio

Direct export uses your browser’s H.264 and AAC-LC encoders. We tested both in Chrome and Edge on Windows. Availability depends on the browser and operating system. If the browser cannot encode AAC or verify the timing, it offers the silent export and the Shotcut workflow. It never substitutes a silent download for the audio you requested.

The renderer decodes the selected parts of each take, converts 44.1 kHz to 48 kHz and copies mono to both sides of a stereo track. It rounds cumulative edit boundaries to samples so hundreds of short shots do not accumulate rounding errors. The resampler keeps the fractional part of each in point and stops at the cut. The soundtrack for a two-minute edit takes about 44 MiB of working memory before compression.

The browser encodes one continuous track. Two short signals in a separate test encode measure the platform’s delay. They are never part of the movie. The renderer gives the decoder one packet of preroll, skips it with an MP4 edit list and shortens the last packet’s presentation duration to match the cut. [Sample selection](../src/take-pcm.ts) · [Timing](../src/core/aac-timing.ts) · [AAC encoding](../src/encode-takes.ts)

## Use your own footage

Choose **Use my footage**, select one finished movie and all the takes, then **Find the cuts**. The browser processes the media locally. The example archives include their takes. With your files the ZIP contains only project data. Unzip beside the source videos and keep their filenames unchanged.

Choose **Review now** when a shot needs a source, or **Review timeline** to double-check the matches. Review uses the files already open in this tab. Assign a take to every shot, including any previously kept from the finished export. Choose **Trim shots** to come back. If you change a shot’s boundaries, source or in point, the editor warns you before discarding that shot’s trims. Other shots keep theirs.

Before reloading, choose **Save project → Download project**. To [resume](session.md), open **Use my footage** and select the JSON with the same media. For an embedded example, open that example and select only its JSON. **Get project** exports the new durations for Shotcut. **Export timeline** in review keeps the original timing.

- Use straight cuts at normal speed, one constant frame rate and starting timestamps of zero. Start with H.264 MP4. File support depends on your browser. Allow up to 128 takes and 120,000 frames total including the movie.
- The MP4 encoder needs WebCodecs H.264 support. All used takes must share the same dimensions. [3840 × 2160 UHD](landscape.md#work-with-4k-originals) supports up to 30 seconds at up to 30 fps. Other sizes require even dimensions with at most 1920 × 1080 pixels in area. Stay within 60 fps, 120 seconds and 7,200 frames for those sizes. Output is assembled in memory. Use the project download for longer edits or if encoding is unavailable.
- The browser and Shotcut can both use the takes’ own sound. Extending a shot changes the timing of everything after it. To [keep an existing mix](export.md#keep-the-finished-mix) at its original timing, choose **Review timeline → Export timeline**.
- Similar frames can produce a wrong match. In a separate test with a slowly changing clock face, the correct start was missing from the first four candidates. Inspect repeated motions and static shots manually. In a [longer test](long-edit.md), 42 of 72 shots matched exactly at 360p and 63 at 720p.

## Colour in MP4 exports

The browser preview and the export decoder can disagree about an unlabelled
video. For H.264 below 720 lines before rotation, SpliceBack assumes the
SMPTE 170M colour space when the matrix, primaries and transfer tags are
all absent and the file does not declare full range. This matches the SD
clips we tested in desktop Chrome and Edge. It is a guess. If you know the
camera used a different space, supply correctly tagged footage.

The export checks the takes used by the edit. It can keep a common SDR
profile, or convert mixed SMPTE 170M and BT.709 material to studio-range
BT.709. A transformed or pillarboxed insert can also require conversion.
When converting SMPTE-C primaries, it changes the RGB basis in linear light
using [the D65 coordinates in ITU-R BT.2380-1](https://www.itu.int/dms_pub/itu-r/opb/rep/R-REP-BT.2380-1-2017-PDF-E.pdf#page=22)
and the [BT.709 transfer curve](https://www.itu.int/dms_pubrec/itu-r/rec/bt/R-REC-BT.709-6-201506-I!!PDF-E.pdf).
The SD fallback covers 8-bit I420 and NV12 pictures. HDR tone mapping and
colour grading are outside the scope of this check.

Run `python scripts/verify_color.py` with the browser and Python dependencies
below. The test copies the same H.264 pictures into two explicitly labelled
files. In offline Chrome it renders those and the unlabelled original, then
changes the order of shots across three mixed edits. It checks the exported
tags, timestamps and source frame positions. At selected frames it compares
a screenshot of the source and export against the same picture played with
the opposite colour label. A browser screenshot and a canvas pixel read can
differ because they follow different display paths.

## What we checked

Each exercise embeds the four videos. The matching worker receives no answer key. The default selection uses a source filename so you can start on the relevant shot. The checks below use known cuts outside the app. Frame numbers start at zero, with the end excluded.

| Exercise | Shot | Original frames | After one click | Output |
| --- | --- | --- | --- | --- |
| Road trip | 05, moonrise.mp4 | [62, 118) | [14, 118) | 640 × 360 |
| Street crossing | 03, geese.mp4 | [92, 159) | [44, 159) | 1280 × 720 |

In both runs the movie went from 240 to 288 frames at 24 fps. In the street crossing, output frames 107 through 154 came from source frames 44 through 91. The final skyline shot moved later by exactly 48 frames.

- **Browser export.** We checked every presentation timestamp. In the road trip, all 288 frames had the expected closest match by full-resolution luma among 504 source frames. In a separate one-frame extension we deliberately dropped one decoded frame. The renderer detected the gap, reopened the source at the missing frame and passed the same check for all 241 pictures. In the street crossing, all 288 grayscale thumbnails at 160 × 90 had the expected unique nearest match among 852 source thumbnails.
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

### Verify the sound and the picture

The [browser test](../scripts/verify_browser_sound.py) uses offline Chrome and downloads the actual MP4s. PyAV checks the source and frame number of every picture. FFmpeg decodes both audio channels for comparison with the original takes, including the first and last 256 samples. There are four cases.

| Download | Pictures | Samples per channel at 48 kHz | Sound check |
| --- | ---: | ---: | --- |
| Original bridge shot | 240 | 480,000 | Neither horn tap |
| Extended shot | 288 | 576,000 | Both taps at the restored positions |
| 30000/1001 fps | 300 | 480,480 | Independent noise on left and right |
| 44.1 kHz mono with 48 kHz stereo | 288 | 576,000 | Two rates, including a half-sample in point |

The two noise tests also require zero whole-sample lag in every frame window relative to the rounded source and output cut boundaries. The test covers cancellation, retry, playback, switching to silent export and a worker with no AAC encoder. To repeat it, use the dependencies above and run the following commands. The last command requires a native AAC encoder. Without `--require-aac`, a browser that reports no encoder must pass the fallback checks and prints a skip for sound downloads.

```sh
python -m pip install imageio-ffmpeg==0.8.2
python scripts/verify_mix.py make .cache/mix
python demo/location_sound.py
npm run build -- --sound
python scripts/verify_browser_sound.py --require-aac
```

The [desktop test](https://github.com/spikeyang1030-maker/spliceback/actions/runs/51444308163) uses independent calibration signals for the left and right channels. Both Linux Shotcut packages in the test (24.04.01 and 26.11.15) split V1 at frame 24, saved, quit, reopened and split it again at frame 264. They saved seven clips carrying their own sound. We rendered the saved timelines with MLT on Linux and again on Windows with the corresponding local test files. All 288 pictures matched. For each channel we compared each of the 288 audio windows to the matching source and measured zero samples of delay at 24 fps.

[![Seven clips with audio waveforms on V1 after the second split](source-shotcut.png)](https://github.com/spikeyang1030-maker/spliceback/actions/runs/51444308163)

A separate [test](../scripts/verify_source_sound.py) also shifts the final clip by a frame without changing its duration. At 30000/1001 fps a frame spans a fractional number of samples. In a 300-frame Windows render we measured up to two samples of delay at 48 kHz. We allow three in that test. These checks cover the supplied fixtures. They do not establish lip sync for arbitrary recordings.

To reproduce the comparison page, add `imageio-ffmpeg==0.8.2` to the packages above and put `melt` on the path. The two audio-bearing MP4s are made outside the browser. The renderer takes the two projects from browser downloads, excludes the finished video and checks all 528 frame positions. It also compares the decoded AAC on each side of each cut against the corresponding source ranges.

```sh
python demo/location_sound.py
npm run build -- --sound
node scripts/verify_source_sound.mjs --demo-only
python scripts/render_proof.py melt --source-sound --output .cache/comparison
node scripts/verify_recut.mjs
```

For the calibration test, run the following commands in the same environment. The last command requires an isolated Linux graphical environment with the packages from the [Shotcut workflow](../.github/workflows/shotcut.yml). The test files contain noise. Use them only for measurement.

```sh
python scripts/verify_mix.py make .cache/mix
node scripts/verify_source_sound.mjs --pack
python scripts/verify_source_sound.py check .cache/mix
bash scripts/verify_shotcut.sh .cache/SpliceBack-source.zip shotcut recut
```

### Camera footage

The silent 24 fps takes and edit are derived from [Shanghai at night by Tomtoom03](https://commons.wikimedia.org/wiki/File:Timelapse_de_nuit_de_la_vue_du_quartier_de_Lujiazui.webm), [Takeoff from Kolkata by Shyamal](https://commons.wikimedia.org/wiki/File:Takeoff_Kolkata.webm) and [Canada goose family by Packer1028](https://commons.wikimedia.org/wiki/File:Canada_goose_family.webm). All three are marked [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). [Plain text credits](camera-credits.txt)
