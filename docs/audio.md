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
3. Review each join. A gap may be an advertisement, a repeated phrase or
   a place where the match failed. Listen on both sides. Adjust the source
   in point or split a segment if necessary.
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
5 ms blocks. The result is rounded to the camera frame grid.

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

For the Windows MLT 7.43.0 check we also extracted the ZIP downloaded from
the offline app. All 162 frames selected the expected nearest source frames
from the original 240. Each channel had 324,000 samples. Cross-correlation
peaked at zero lag in all 162 windows per channel. The decoder logged
timestamp warnings at the MP3 edges. These are command-line render results.
The [Shotcut desktop exercise](export.md#split-save-and-reopen-in-shotcut)
covers the separate picture recovery workflow.
