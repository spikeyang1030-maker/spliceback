# Helping with SpliceBack

A missed cut is easiest to fix when we know exactly where it belongs.

## Report a mismatch

Include the browser and OS, container and codec, dimensions, frame rate and approximate duration. Give the expected source file, timeline frame and source frame, and say what the app showed instead. Use zero-based frame numbers. An example using the public demo is ideal.

Keep private footage, full local paths and confidential project files out of public issues. A short synthetic reproduction, anonymized cut list or public-domain clip usually suffices. Only post media you have permission to share.

## Check an editor import

Use **Get sample media** in the app, unzip the files together and enter their absolute folder when exporting. Report the editor version, OS, format, any relinking steps, clip count, cut positions and whether trimming beyond the in point works. Compare against the [expected shots](demo/manifest.json).

## Send code

Keep the offline build self-contained. Add a small regression case for behavior changes and describe the evidence for any matching threshold. An example that becomes ambiguous instead of incorrect is useful. Please show both abstentions and errors.

Run `npm run check`, `npm test`, `npm run build` and `npm run test:browser`. If you changed the matcher, include the [live-action results](docs/field.md) when possible. Keep downloaded footage, test caches and `dist` out of commits.
