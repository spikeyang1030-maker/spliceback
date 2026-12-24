# Save and resume a review or recut

For a single movie without the takes, see [Resume a single-video edit](split.md#resume-a-single-video-edit).

Choose **Save project → Download project** before closing the tab. Keep the
downloaded `.spliceback.json` file together with the finished video and
**all** original takes, including any that are currently unused. For another
computer, copy the project and the same media files.

On the [review page](https://spikeyang1030-maker.github.io/spliceback/)

1. Choose **Open footage → Open a saved project**.
2. Select the project JSON. Check the list of expected filenames.
3. Choose the finished video and every take in any order. You can add files
   in batches. For a saved sample edit, choose **Use sample media** instead.
4. Choose **Resume review**. Check the selected shot and playhead, then
   continue editing. Download a fresh project after your next changes.

On the [trim page](https://spikeyang1030-maker.github.io/spliceback/cut/),
choose **Use my footage** and select your JSON with the finished video and
all the takes. For a built-in example, open the same example and select
only its JSON. In particular, reopen a [sound exercise](https://spikeyang1030-maker.github.io/spliceback/cut/sound/)
in that same example. Its takes share filenames with the silent road trip
but contain different media. Choose **Find the cuts**. If a shot still needs a source,
choose **Review now** to finish matching it.

Within one tab, **Review timeline** and **Trim shots** share the same
files. You can switch to trimming once every shot has a source. Changing
the boundaries, source or in point of a trimmed shot triggers a warning
before its trims are discarded. Other shots keep their adjustments.

The player starts muted each time you open a project. In trimming mode,
choose **MP4 with take audio** or enable source audio for a Shotcut export.
The app checks the timing again. To export the finished soundtrack, select it in the export
dialog. Audio choices stay out of the project file. Saved sample reviews from
0.2.0 reopen with their original silent reference.

The project preserves cuts, manual in points, automatic matches, unresolved
shots, alternative placements and the playhead frame. SpliceBack verifies
the media and rebuilds the preview strip without repeating the match search.
Undo history starts empty. There is no automatic save or browser storage.
**Export timeline** in review keeps the [original timing](export.md).
To take the adjusted timing to Shotcut, choose **Get project** while
[trimming](cut.md).

## Moving and renaming files

* You can rename the JSON and move the media to different folders. Each
  video must have a unique filename, ignoring case and Unicode composition.
* A renamed video can be recognized by size and sampled content. If several
  copies match, SpliceBack first reserves copies with their original names.
  If multiple assignments remain possible, restore the original filenames.
* A transcode, trim or metadata rewrite can change the media check. Supply
  the original files. To use new versions, start a new match.
* Saving after a successful relink records the current filenames. An import
  that fails verification leaves the open edit in place.

## What the JSON contains

Version 1 stores `format` (`SpliceBack`), `version`, `frame`, `edit` and
`fingerprints`. The edit includes clip IDs, filenames, dimensions, frame
counts, frame rates and the shot list. Frame numbers start at zero. Each
shot includes its first frame and excludes its out point. Fingerprints are
ordered by the finished video first, followed by the saved source order.
The file contains no video, thumbnails, directory paths or author fields.
Filenames can still reveal information about a production.

Version 2 adds a `trims` array in shot order. Each entry has signed integer
frame counts `before` and `after`. Positive values extend the shot and
negative values shorten it. For example, `{"before":48,"after":0}` adds
two seconds at the start at 24 fps. The adjusted shot must contain at least
one frame and fit inside its take. Both counts must be zero for a shot
without a linked take. The playhead still refers to the finished video.

SpliceBack 0.6.0 and 0.7.0 read all four project versions. Ordinary edits use
version 1 until you save a nonzero trim, which requires version 2.
SpliceBack 0.4.0 cannot read version 2.

Landscape recovery uses version 3 for a fixed crop (`cropX`). If a match
or any alternative contains a moving crop, the project uses version 4.
Its `cropPath` records one horizontal position per frame of that shot.
Both landscape formats can include `trims`. SpliceBack 0.5.0 and earlier
cannot open either format.

Keep the [offline editor](https://spikeyang1030-maker.github.io/spliceback/local/SpliceBack-Local.zip)
with your media. Local contains no samples. Supply all the original files
or reopen a sample project in the edition that includes those exact videos.

Choosing **Use the finished export → Apply to shot** saves the shot as
`kept`. This removes it from **Next unresolved**. You can still choose
**Review** to restore a suggested take. Existing `ambiguous` and `missing`
shots stay pending when you reopen an older project. Older readers that
only recognize the three original statuses reject projects containing
`kept` shots. Open these projects with the updated app.

Each fingerprint records the byte length and one SHA-256 digest. For files
up to 192 KiB, the digest covers the whole file. For larger files it covers
three concatenated 64 KiB samples from the beginning, center and end.
This helps catch accidental substitutions. Changes outside the samples may
go undetected. The project is editable JSON and carries no proof of origin.

All four versions accept UTF-8 projects up to 4 MiB, with up to 128 sources,
120,000 total video frames, 10,000 shots and eight alternatives per shot.
The reader checks the schema, frame coverage, playhead, IDs and every
source interval, including unselected alternatives. Use plain filenames
of up to 255 UTF-16 code units without path separators, colons or control
characters. Media verification requires Web Crypto. Use the downloaded
app in desktop Chrome or Edge, or a copy served over HTTPS.

## Verification

From the repository root with Node 24 and the project dependencies installed,
run the core tests and the offline browser tests. These use installed
Chrome and the built app.

```sh
node --experimental-strip-types --test tests/session.test.ts
npm run build
node scripts/verify_session.mjs
node scripts/verify_workspace.mjs
node scripts/verify_trim_session.mjs
```
