# Recut one video to a finished audio mix

[Open the audio preview](https://spikeyang1030-maker.github.io/spliceback/audio/) · [Download the offline ZIP](https://spikeyang1030-maker.github.io/spliceback/audio/SpliceBack-Audio.zip) · [Read the speech results](voice-tests.md)

Imagine cutting an interview down in an audio editor. You have a finished MP3,
the original camera file and no record of the pauses you removed. The audio
preview looks for shared sound in both files and builds a video track over the
new mix. It runs locally in a separate page from the [picture matcher](../README.md).

[![A 6.75-second mix connected to four parts of a ten-second source](audio.png)](https://spikeyang1030-maker.github.io/spliceback/audio/)

## Try the example

Select row **02**. At 1.75 seconds on the MP3, the van passes a lake.
That shot begins at 2.33 seconds in the original recording. The shaded
connections show which parts of the original soundtrack survived.

Press Play or Space to listen. Click the waveform to seek, or step one frame
with the arrow keys. **Split here** divides a segment. **Adjust in** changes
its source position without moving the audio. **Leave blank** removes its
picture. Undo remembers up to 50 changes.

Choose **Export project** and unzip the demo ZIP in one folder. Open
`short.mlt` in Shotcut. The sample contains `reference.mp4`, the camera
recording for this exercise, and `last-light.mp3`, the shorter music edit.
The app computes the four picture segments when you open it.

## Use your own recordings

1. Choose **Open files** in desktop Chrome or Edge. Use a constant-rate MP4
   or MOV with a single AAC-LC audio track. Start with H.264 video.
2. Choose an edited MP3 or uncompressed PCM WAV of the same performance.
   Use one or two audio channels at 8–192 kHz. Both files are limited to
   one hour each. Long recordings need substantial memory. An hour of
   analysis audio alone takes about 110 MiB per file.
3. Review each join. The map counts stretches with no picture and their
   total duration. Use **Longest gap** to go to the largest one, then
   **Next gap** to step through the others. Listen on both sides. A gap
   may be an advertisement, a repeated phrase or a missed match. Adjust
   the source in point or split a segment if necessary.
4. Export the MLT and put it beside both files. Keep the filenames unchanged.
   Shotcut gets the muted camera picture on V1 and the entire finished mix
   on A1. Unassigned sections stay blank. The export rounds the end of the
   mix up to a whole frame so a short tail can play.
5. Reopen the MLT in Shotcut to finish. You cannot reload it into this
   preview. The browser discards the current edit when you leave.

The preview seeks the camera player while the mix runs. It can lag at a jump.
Check sync in the editor. MP3s without gapless playback metadata may retain
encoder padding. M4A mixes are excluded after a 1,024-sample shift in an
MLT 7.43.0 render. Multiple cameras, new dialogue, speed changes, drifting
recorder clocks and separately rearranged speakers are outside this preview.

## How it works

A worker reads camera frame timestamps and decodes both soundtracks into
8 kHz mono guides. It compares compact descriptions of spectral changes,
then checks candidates against the waveform by normalized cross-correlation.
A run of matching offsets suggests a continuous excerpt. Near a possible
join, the matcher compares the residual error of the two placements in
5 ms blocks. The result is rounded to the camera frame grid. Two automatic
placements that line up end to end in both the mix and the source become
one clip. This keeps tiny clock differences from introducing extra cuts.
Splits you make in the preview are preserved.

The [search](../src/core/audio-index.ts) caps the number of candidates.
The [alignment step](../src/core/audio-align.ts) can leave a gap when
there is too little evidence. Neither safeguard catches every wrong match.
Silence, loops and music can obscure boundaries. The [speech test](voice-tests.md)
reports misses, timing errors and extra segments separately.

## Reproduce the demo

Use the [build prerequisites](../README.md#build-and-test), Python 3.12 or
newer and an installed MLT renderer. These commands rebuild a short mix from
the original score in a scratch folder, exercise the offline worker, then
render and check the MLT. The HTML test also checks the bundled MP3, actual
decoded frames, ZIP download, keyboard controls and touch seeking.

```sh
npm run build
node scripts/verify_audio_preview.mjs
python -m pip install av==19.1.0 numpy==2.5.5 Pillow==13.0.0 imageio-ffmpeg==0.8.2
python scripts/verify_audio_recut.py make .cache/voice-example
node --experimental-strip-types scripts/verify_audio_recut.mjs
python scripts/verify_audio_recut.py check .cache/voice-example
```

## Split the recovered video in Shotcut

Open a copy of `short.mlt` in Shotcut. Select V1, move to one second and
press **S**. Save, quit and reopen the project. Move to 5.75 seconds on
V1, press **S** again and save. Six clips should now sit above a single
MP3 on A1. The project still lasts 6.75 seconds.

![Shotcut 24.04.01 showing six video clips over the continuous music track](audio-shotcut.png)

The [desktop test](https://github.com/spikeyang1030-maker/spliceback/actions/runs/51427995386)
uses a ZIP downloaded from the offline page. Shotcut 24.04.01 and 26.11.15
on Linux both saved the splits at frames 24 and 138. To repeat on Ubuntu
with the [desktop dependencies](export.md#reproduce-the-desktop-check)
and the build above, run these commands.

```sh
node scripts/verify_audio_preview.mjs --pack
bash scripts/verify_shotcut.sh .cache/SpliceBack-audio-example.zip shotcut short
```

We rendered the original and both saves from each editor with MLT 7.22
on Linux and again with MLT 7.43.0 on Windows. All 162 frames selected
the expected nearest pictures from the original 240. Each channel had
324,000 samples. Cross-correlation peaked at zero lag in all 162 windows
per channel. On Linux the largest absolute sample difference from the
decoded MP3 was 0.00004601. On Windows it was zero. The two saves
produced identical audio within each run. Both platforms logged MP3
timestamp warnings. This short music exercise cannot establish lip sync
on a spoken interview.
