/** This is an export capability of the open media, not a persisted project choice. */
export type Mix = { status: "ready"; channels: 1 | 2; sampleRate: number } |
  { status: "silent" | "multiple" | "unsupported" | "timing" | "unknown" };

type Packet = {timestamp: number; duration: number; byteLength: number};

/** Check an AAC-LC sample grid without decoding or keeping audio buffers.
 * The first packet can be preroll at -1024 samples. A final packet can
 * contain padding. Allow a millisecond for container timestamp rounding.
 */
export async function checkMix(codec: string | undefined, channels: number, sampleRate: number,
                               duration: number, packets: AsyncIterable<Packet>): Promise<Mix> {
  if (codec !== "mp4a.40.2" || (channels !== 1 && channels !== 2) ||
      (sampleRate !== 44100 && sampleRate !== 48000)) return { status: "unsupported" };
  const step = 1024 / sampleRate;
  const tolerance = 0.00101;
  let expected: number | undefined;
  let end: number | undefined;
  for await (const packet of packets) {
    const { timestamp, duration: length } = packet;
    if (expected === undefined) expected = timestamp < -tolerance ? -step : 0;
    if (!Number.isFinite(timestamp) || !(packet.byteLength > 0) || !(length > 0 && length <= step + tolerance) ||
        Math.abs(timestamp - expected) > tolerance || timestamp >= duration + tolerance ||
        (end !== undefined && Math.abs(timestamp - end) > tolerance)) {
      return { status: "timing" };
    }
    expected += step;
    end = timestamp + length;
  }
  if (!Number.isFinite(duration) || end === undefined || !(duration > 0 && end > 0) || end < duration - tolerance ||
      end > duration + step + tolerance) return { status: "timing" };
  return { status: "ready", channels, sampleRate };
}
