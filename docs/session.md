# Save and resume a review

Choose **Save project → Download project** before closing the tab. Keep the
downloaded `.spliceback.json` file together with the finished video and
**all** original takes, including any that are currently unused. For another
computer, copy the project and the same media files.

1. Open SpliceBack and choose **Open footage → Open a saved project**.
2. Select the project JSON. Check the list of expected filenames.
3. Choose the finished video and every take in any order. You can add files
   in batches. For a saved sample edit, choose **Use sample media** instead.
4. Choose **Resume review**. Check the selected shot and playhead, then
   continue editing. Download a fresh project after your next changes.

The player starts muted each time you open a project. The app checks audio
timing again. To export the finished soundtrack, select it in the export
dialog. Neither setting is stored in the project. Saved sample reviews from
0.2.0 reopen with their original silent reference.

The project preserves cuts, manual in points, automatic matches, unresolved
shots, alternative placements and the playhead frame. SpliceBack verifies
the media and rebuilds the preview strip without repeating the match search.
Undo history starts empty. There is no automatic save or browser storage.
Use [timeline export](export.md) to take the edit into another application.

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

Version 1 accepts UTF-8 projects up to 4 MiB, with up to 128 sources,
120,000 total video frames, 10,000 shots and eight alternatives per shot.
The reader checks the schema, frame coverage, playhead, IDs and every
source interval, including unselected alternatives. Use plain filenames
of up to 255 UTF-16 code units without path separators, colons or control
characters. Media verification requires Web Crypto. Use the downloaded
app in desktop Chrome or Edge, or a copy served over HTTPS.

## Verification

From the repository root with Node 24 and the project dependencies installed,
run the core tests and the offline browser test. The latter uses installed
Chrome and the built app.

```sh
node --experimental-strip-types --test tests/session.test.ts
npm run build
node scripts/verify_session.mjs
```
