# Recover cuts from recorded speech

This optional test runs the [audio worker](../src/audio-worker.ts) in offline
Chrome. The browser receives only a video and a finished audio file. Node
compares the returned edit with the original cut list. The readings are real.
The pictures are a synthetic FFmpeg test pattern, and the edits are scripted.

We used *Analects* and *Oz* during development. We held *The Raven* back
from early development and used a different random seed for its cuts.
All three are now repeatable regression cases. Single readers in three short
excerpts cannot predict accuracy on interviews, overlapping voices or music.

## Reproduce the test

Use Node.js 24 or newer, installed Google Chrome and a Python environment.
From the repository root, install the dependencies once. The recorded run
used Python 3.14.5 and the FFmpeg 9.0.2 binary bundled with imageio-ffmpeg.

```sh
npm ci --ignore-scripts
python -m pip install numpy==2.5.5 imageio-ffmpeg==0.8.2
```

To fetch missing originals from Wikimedia Commons and build the fixtures,
explicitly opt in to a download of up to 15,686,902 bytes.

```sh
python scripts/voice/prepare.py --download
```

Alternatively, place the three original Ogg files in `.cache/voice-repeat/`
under the filenames below. To rebuild and test offline, run both commands.
After a successful build, only the second command is needed to repeat the test.

```sh
python scripts/voice/prepare.py
node scripts/voice/check.mjs
```

[prepare.py](../scripts/voice/prepare.py) checks file sizes and SHA-256
digests before decoding. A failed check leaves the original untouched.
[check.mjs](../scripts/voice/check.mjs) bundles the current worker in memory
and prints counts. Each `*.report.json` contains the edit, outlying frame
numbers, cut positions, extra starts and blank counts. The script checks
timing and frame accounting. Review the measured counts even if it exits
successfully. Keep all originals and derivatives in the ignored cache.

## Test edits

Each camera file contains 185 seconds of 25 fps H.264 with a mono AAC guide.
The generator edits the same 48 kHz mono samples before AAC encoding.

- **Random** keeps 0.62 to 5.35 seconds at a time, skips 0.075 to 1.55
  seconds between clips and changes gain per clip. MP3 and PCM WAV share
  the same edit.
- **Pause** shortens quiet runs longer than 280 ms, retaining 40 ms on
  each side. No pause qualified in *The Raven*, so that row tests an
  unchanged recording.
- **Insert** takes 42 seconds of the random edit and adds a three-second
  333 Hz tone at the beginning, after 20 seconds of speech and at the end.
  Each insert should leave 75 frames without video.

## Measured results

At 25 fps one frame spans 1,920 samples or 40 ms. For each frame the
scorer finds the expected clip at its centre, using the last available
sample if the centre falls past the end. **Within** counts source offsets
within one frame of the exact edit. **Outside** counts larger errors.
**Missing** counts blank frames where camera footage was expected.
There were zero ambiguous frames in this run. The remaining 225 frames
in each Insert row are scored separately below.

**Joins** counts cuts with an adjacent outgoing and incoming match at most
one frame from the true boundary, each with the correct source offset
within one frame. Transitions to and from tones are excluded. The report
also checks the incoming side alone and both sides allowing a gap. All
three counts agreed here. **Extra** counts matched segments left after
pairing each expected clip with its first overlapping match at the correct
offset. Every expected clip had at least one match.

| Reading | Edit | Frames | Within | Outside | Missing | Joins | Extra |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Analects | Random MP3 | 3547 | 3535 | 3 | 9 | 41/43 | 0 |
| Analects | Random WAV | 3547 | 3535 | 3 | 9 | 41/43 | 0 |
| Analects | Pause MP3 | 4140 | 4135 | 4 | 1 | 35/35 | 0 |
| Analects | Insert MP3 | 1275 | 1048 | 1 | 1 | 13/14 | 0 |
| Oz | Random MP3 | 3547 | 3476 | 4 | 67 | 42/43 | 2 |
| Oz | Random WAV | 3547 | 3476 | 4 | 67 | 42/43 | 2 |
| Oz | Pause MP3 | 3811 | 3789 | 10 | 12 | 62/62 | 0 |
| Oz | Insert MP3 | 1275 | 989 | 0 | 61 | 13/14 | 1 |
| The Raven | Random MP3 | 3510 | 3480 | 2 | 28 | 43/43 | 2 |
| The Raven | Random WAV | 3510 | 3488 | 2 | 20 | 43/43 | 2 |
| The Raven | Pause MP3 | 4625 | 4625 | 0 | 0 | No cuts | 0 |
| The Raven | Insert MP3 | 1275 | 1047 | 0 | 3 | 12/12 | 1 |

Chrome 159.0.8154.113 left all 75 frames blank in each of the three
insertions for *Analects* and *The Raven*. In *Oz* it left 74, 75 and
75 frames blank. Video resumed one frame early during the opening tone.
The two extra segments in the random *Raven* edits show why finding all
43 joins still leaves work for an editor.

## Recordings and credits

- `zh-analects.ogg` — [論語・學而第一](https://commons.wikimedia.org/wiki/File:論語-學而第一.ogg),
  read in Mandarin by 和平奮鬥救地球 in 2016.
  [Recording credit](https://commons.wikimedia.org/w/index.php?oldid=899527210)
  and [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).
- `en-oz.ogg` — [The Wonderful Wizard of Oz, chapter 1](https://commons.wikimedia.org/wiki/File:LibriVox_-_The_Wonderful_Wizard_of_Oz_01.ogg)
  by L. Frank Baum, read by J. Hall for LibriVox.
  [Recording credit and dedication](https://commons.wikimedia.org/w/index.php?oldid=979512463).
- `en-raven.ogg` — [The Raven](https://commons.wikimedia.org/wiki/File:LibriVox_-_The_Raven_-_Chris_Goringe.ogg)
  by Edgar Allan Poe, read by Chris Goringe for LibriVox.
  [Recording credit and dedication](https://commons.wikimedia.org/w/index.php?oldid=1109269614).

Commons lists the English recordings under the older Creative Commons
Public Domain Dedication in the US and notes that its effect may vary
elsewhere. The repository includes only the test recipe and measurements.
