# Four openings for the same ten seconds

[Try it](https://spikeyang1030-maker.github.io/spliceback/start/) · [中文](https://spikeyang1030-maker.github.io/spliceback/start/#zh) · [Edit the order yourself](https://spikeyang1030-maker.github.io/spliceback/split/?order=1#en)

The page plays real exports. A visitor needs an MP4 player in the browser, with no encoder or WebCodecs requirement. Selecting a card puts that shot first and preserves the relative order of the other three shots. The address retains that choice. Try [the railway opening](https://spikeyang1030-maker.github.io/spliceback/start/?first=3#en).

The single-video editor in [SpliceBack 0.7.0](https://github.com/spikeyang1030-maker/spliceback/releases/tag/v0.7.0) found cuts at frames 55, 118 and 185 of the 240-frame file `MOV_0820.mp4`. The input is a silent 640 × 360 edit of [three CC0 recordings](https://github.com/spikeyang1030-maker/spliceback/blob/v0.7.0/docs/wide-credits.txt). The thumbnail strip is from the [source viewer](https://github.com/spikeyang1030-maker/spliceback/tree/v0.7.0/docs/reveal). Posters show the beginning of each version.

| Pick | Playback | MP4 | Shotcut project, CSV, original and credits |
| --- | --- | --- | --- |
| Nightfall | 1, 2, 3, 4 | [Original](cut-1.mp4) | [Project 1](shots-1.zip) |
| Geese | 2, 1, 3, 4 | [Export 2](cut-2.mp4) | [Project 2](shots-2.zip) |
| Railway | 3, 1, 2, 4 | [Export 3](cut-3.mp4) | [Project 3](shots-3.zip) |
| City lights | 4, 1, 2, 3 | [Export 4](cut-4.mp4) | [Project 4](shots-4.zip) |

To reproduce, open the downloaded Split HTML in desktop Chrome or Edge. Choose **Reorder shots**, select a shot and **Move to start**. Save its project ZIP and make a silent MP4. Undo the move before testing a different shot. The first MP4 above is the original from its project ZIP.

## Check the results independently

From a checkout of the main repository at tag v0.7.0, copy this directory from the gh-pages branch into `.cache/start`. With Python 3.12 or newer and the packages from the [render checks](https://github.com/spikeyang1030-maker/spliceback/blob/v0.7.0/docs/split.md), run the following.

```sh
python .cache/start/check.py
```

The check reads the four actual project archives. It verifies each shot range and the referenced original, checks the time of every MP4 frame and looks for the unique closest grayscale picture in the original. On these four examples all 960 frames matched. This comparison is specific to the sample. Repeated images or compression can [make nearest-frame matches ambiguous](https://github.com/spikeyang1030-maker/spikeyang1030-maker/tree/main/notes/shot-order).

The site uses no analytics or third-party scripts. The repository owner initiated SpliceBack. OpenAI Codex implemented the project and this example. [MIT license](https://github.com/spikeyang1030-maker/spliceback/blob/v0.7.0/LICENSE).
