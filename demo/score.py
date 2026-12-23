"""Last Light, a ten-second instrumental for the SpliceBack road trip."""

from pathlib import Path
import wave

import numpy as np

RATE = 48_000
FRAME = RATE // 24

# Start frame, MIDI pitch, length in frames, and accent.
# The opening G-B-D climb extends to E over the second desert shot.
MELODY = [
    (0, 67, 10, .90), (11, 71, 6, .74), (18, 74, 17, 1), (36, 69, 6, .64),
    (42, 71, 17, .94), (61, 67, 6, .75), (68, 66, 11, .78),
    (81, 67, 6, .71), (88, 71, 5, .62),
    (94, 67, 11, .89), (106, 71, 6, .78), (113, 74, 10, .9), (124, 76, 17, 1),
    (142, 72, 10, .93), (153, 71, 9, .74), (163, 69, 11, .9),
    (175, 66, 8, .73), (184, 67, 52, 1),
]

# Start, bass, upper strings, offbeat strum, second bass note, next downbeat.
CHANGES = [
    (0,   43, (54, 59, 62),  16, 38,  42),  # Gmaj7
    (42,  40, (55, 59, 62),  62, 35,  94),  # Em7
    (94,  36, (52, 59, 62), 113, 43, 142),  # Cmaj9
    (142, 33, (52, 55, 60), 150,  0, 163),  # Am7
    (163, 38, (54, 60, 64), 171,  0, 184),  # D9
    (184, 31, (50, 59, 64),   0,  0, 240),  # G6
]


def score():
    """Return ten seconds of stereo float audio, shape (480000, 2)."""
    mix = np.zeros((240 * FRAME, 2))

    def play(voice, start, pitch, length, level, pan=0):
        first = round(start * FRAME)
        out = mix[first:first + round(length * FRAME)]
        t = np.arange(len(out)) / RATE
        hz = 440 * 2 ** ((pitch - 69) / 12)
        phase = 2 * np.pi * hz * t
        if voice == "keys":
            # A bright tine fades faster than the gently wavering body.
            phase += .24 * np.sin(2 * np.pi * 4.2 * t)
            tine = .93 * np.exp(-14 * t) * np.sin(2 * phase)
            tone = np.sin(phase + tine) + .16 * np.sin(2 * phase + .6)
            decay = .78
        elif voice == "strings":
            # Paired, slightly detuned courses picked near the middle.
            tone = .56 * np.sin(phase) + .44 * np.sin(1.004 * phase)
            tone += (.33 * np.sin(2 * phase) + .21 * np.sin(3 * phase)) * np.exp(-6 * t)
            decay = .62 if start < 184 else 1.25
        else:
            phase += .4 * (1 - np.exp(-40 * t))
            tone = np.sin(phase) + .56 * np.sin(2 * phase) + .32 * np.sin(3 * phase)
            decay = .85 if start < 184 else 1.15

        attack = 1 - np.exp(-190 * t)
        release = np.minimum(1, (t[-1] - t) / .095)
        note = level * tone * attack * release * np.exp(-t / decay)
        out += note[:, None] * np.sqrt([1 - pan, 1 + pan])

    for start, bass, chord, upbeat, passing, end in CHANGES:
        play("bass", start, bass, end - start, .85)
        if passing:
            play("bass", end - 11, passing, 10, .53)
        for i, pitch in enumerate(chord):
            pan = (i - 1) * .66
            play("strings", start + .43 * i, pitch, end - start - i, .49, pan)
            if upbeat:
                play("strings", upbeat - .28 * i, pitch, 8, .38, -pan)
    for start, pitch, length, accent in MELODY:
        play("keys", start, pitch, length, accent * .8, -.09)
    # Let the last chord ring under two high harmonics at the lighthouse.
    play("strings", 190, 74, 47, .32, .48)
    play("strings", 197, 79, 42, .21, -.54)

    # Very soft brush strokes on the backbeat.
    rng = np.random.default_rng(24)
    for beat in [11, 32, 55, 81, 106, 130, 153, 174]:
        t = np.arange(5 * FRAME) / RATE
        noise = rng.standard_normal((len(t), 2))
        smooth = noise + np.roll(noise, 1, axis=0) + np.roll(noise, 2, axis=0)
        brush = smooth - np.roll(smooth, 4, axis=0)
        shape = (1 - np.exp(-140 * t)) * np.exp(-25 * t)
        mix[beat * FRAME:(beat + 5) * FRAME] += .019 * brush * shape[:, None]

    # Cross-channel reflections, then a quiet tail.
    for delay, gain in [(29, .15), (53, .12), (346, .13), (692, .045)]:
        n = RATE * delay // 1000
        mix[n:] += gain * mix[:-n, ::-1]
    mix[:480] *= np.linspace(0, 1, 480)[:, None]
    mix[-24000:] *= np.linspace(1, 0, 24000)[:, None]
    mix *= min(.72 / np.max(np.abs(mix)), .128 / np.sqrt(np.mean(mix ** 2)))
    return mix


if __name__ == "__main__":
    with wave.open(str(Path(__file__).with_suffix(".wav")), "wb") as wav:
        wav.setparams((2, 2, RATE, 0, "NONE", ""))
        wav.writeframes(np.rint(score() * 32767).astype("<i2").tobytes())
