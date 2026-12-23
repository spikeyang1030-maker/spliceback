"""Build the optional road trip sound kit. Run python demo/location_sound.py
with numpy, imageio-ffmpeg and av. All sounds are synthesized here.
"""

from pathlib import Path
import shutil
import subprocess
from zipfile import ZipFile, ZipInfo

import av
import imageio_ffmpeg
import numpy as np

DEMO = Path(__file__).resolve().parent
OUT = DEMO.parent / ".cache" / "road-sound"
RATE = 48_000
FRAME = RATE // 24
TAU = 2 * np.pi
T = np.arange(168 * FRAME) / RATE


def stereo(signal, pan):
    return signal[:, None] * np.sqrt(np.stack((1 - pan, 1 + pan), axis=-1))


def noise(rng, center, width):
    """A soft band of noise with unit RMS. Width is in octaves."""
    hz = np.fft.rfftfreq(len(T), 1 / RATE)
    weight = np.exp(-.5 * (np.log2(hz[1:] / center) / width) ** 2)
    spectrum = np.fft.rfft(rng.standard_normal(len(T)))
    spectrum[0] = 0
    spectrum[1:] *= weight
    wave = np.fft.irfft(spectrum)
    return wave / wave.std()


def camper(scene, rng):
    # Follow the side-tracking camera in tour.frame, including the overtake.
    left, right, pitch = {
        "mesa": (104, 524, 82), "alpine": (83, 510, 70), "moonrise": (73, 480, 91)
    }[scene]
    u = T / 7
    x = left + (right - left) * (.65 * u + .35 * u**2 * (3 - 2 * u))
    pan = (x - 320) / 410
    near = 1 - .95 * pan**2
    rpm = 1 + .065 * np.sin(np.pi * u) - .075 * pan + .004 * np.sin(13 * T)
    phase = TAU * pitch * np.cumsum(rpm) / RATE
    engine = np.sin(phase) + .52 * np.sin(2 * phase + .4) + .27 * np.sin(3 * phase)
    engine += .14 * np.sin(4 * phase + 2) + .1 * np.sin(5 * phase)
    engine *= .038 + .005 * noise(rng, 11, 1)
    rubber = .023 * noise(rng, 225, .78) + .008 * noise(rng, 870, .71)
    if scene == "moonrise":
        # Dull, paired tire thumps where the two axles cross each bridge pier.
        for axle in (-41, 41):
            travel = x + 1.13 * axle + 196 * 1.15 * T
            elapsed = T - np.interp(travel // 182 * 182, travel, T)
            rubber += .058 * np.sin(TAU * 116 * elapsed) * np.exp(-29 * elapsed)
    return stereo((engine + rubber) * near, pan), pan


def birds(mix):
    # A call at the lake, then a reply across the water.
    for at, length, pitch, pan in [
        (1.34, .21, 2280, -.49), (1.61, .13, 2500, -.47), (1.79, .20, 2050, -.45),
        (3.94, .24, 1740, .52), (4.27, .15, 2020, .50), (4.47, .17, 1920, .49),
    ]:
        first = round(at * RATE)
        u = np.arange(round(length * RATE)) / (length * RATE)
        hz = pitch * (1 + .18 * np.sin(np.pi * u) - .23 * u + .021 * np.sin(29 * u))
        phase = TAU * np.cumsum(hz) / RATE
        note = .034 * np.sin(np.pi * u)**2 * (np.sin(phase) + .16 * np.sin(2 * phase))
        mix[first:first + len(u)] += stereo(note, pan)
        echo = first + round(.17 * RATE)
        mix[echo:echo + len(u)] += stereo(.22 * note, -pan)


def horn(pan):
    """Two taps of a dual-tone horn, including a short reflection off the water."""
    signal = np.zeros_like(T)
    for frame, duration, strength in [(25, .17, .83), (36, .235, 1)]:
        first = frame * FRAME
        t = np.arange(round((duration + .14) * RATE)) / RATE
        release = np.maximum(0, t - duration)
        # The two diaphragms take a few milliseconds to settle into pitch.
        for pitch, delay, level in [(398, 0, .125), (501, .007, .099)]:
            age = np.maximum(0, t - delay)
            hz = pitch * (1 - .035 * np.exp(-110 * age) - .024 * (1 - np.exp(-42 * release)))
            phase = TAU * np.cumsum(hz) / RATE
            tone = np.sin(phase) + .39 * np.sin(2 * phase + .8) + .23 * np.sin(3 * phase)
            tone += .16 * np.sin(4 * phase + .2) + .08 * np.sin(5 * phase)
            shape = (1 - np.exp(-136 * age)) * np.exp(-46 * release)
            signal[first:first + len(t)] += level * strength * shape * tone
    mix = stereo(signal, pan)
    for delay, gain, pan in [(.068, .12, .34), (.157, .067, .71), (.249, .037, -.2)]:
        n = round(delay * RATE)
        mix[n:] += stereo(gain * signal[:-n], pan)
    assert not mix[:14 * FRAME].any() and not mix[62 * FRAME:].any()
    return mix


def sound(scene, seed):
    rng = np.random.default_rng(seed)
    mix, pan = camper(scene, rng)
    for side in (-1, 1):
        # Desert gusts, mountain breeze and the slower rise and fall of surf.
        if scene == "mesa":
            wind = .022 * noise(rng, 330, 1) + .006 * noise(rng, 1800, .61)
            wind *= .86 + .32 * np.sin(1.96 * T + side * .48) + .14 * np.sin(5 * T)
        elif scene == "alpine":
            wind = .013 * noise(rng, 390, .93) + .005 * noise(rng, 2050, .82)
            wind *= .87 + .21 * np.sin(2.4 * T + side * .7)
        else:
            swell = .84 + .34 * np.sin(1.71 * T + side * .42)
            wind = .021 * noise(rng, 168, .85) * swell
            foam = .84 + .34 * np.sin(1.71 * (T - .33) + side * .42)
            wind += .011 * noise(rng, 1100, .96) * foam
        mix += stereo(wind, .82 * side) / np.sqrt(2)
    if scene == "alpine":
        birds(mix)
    if scene == "moonrise":
        mix += horn(pan)
    fade = np.linspace(0, 1, RATE // 60)[:, None]
    mix[:len(fade)] *= fade
    mix[-len(fade):] *= fade[::-1]
    return mix


def video_packets(path):
    with av.open(str(path)) as movie:
        video = movie.streams.video[0]
        assert video.frames == 168 and video.average_rate == 24
        return [(p.pts * p.time_base, p.dts * p.time_base, bytes(p))
                for p in movie.demux(video) if p.size]


def make_take(scene, seed):
    source = DEMO / (scene + ".mp4")
    target = OUT / source.name
    samples = sound(scene, seed)
    subprocess.run([
        imageio_ffmpeg.get_ffmpeg_exe(), "-v", "error", "-y", "-i", str(source),
        "-f", "f32le", "-ar", str(RATE), "-ac", "2", "-i", "pipe:0",
        "-map", "0:v:0", "-map", "1:a:0", "-c:v", "copy", "-c:a", "aac",
        "-profile:a", "aac_low", "-b:a", "192k", "-movflags", "+faststart", str(target)
    ], input=samples.astype("<f4").tobytes(), check=True)
    assert video_packets(source) == video_packets(target)
    with av.open(str(target)) as movie:
        audio = movie.streams.audio[0]
        assert audio.codec_context.rate == RATE and audio.codec_context.channels == 2
        assert audio.duration * audio.time_base == 7
        decoded = np.concatenate([f.to_ndarray() for f in movie.decode(audio=0)], axis=1)
        peak = np.max(np.abs(decoded))
        assert peak < .8
        print(f"{scene}: original video packets and timestamps verified, AAC peak {peak:.4f}")
    return target


README = """SpliceBack · 公路旅行 / Road trip

解压这个素材包，保留所有文件名。在支持原片同期声的 SpliceBack 改剪页中操作。
1. 选「用自己的视频」，将 reference.mp4 作为成片，其余三个 MP4 作为原片。
2. 选镜头 05 → 加回两秒。浏览器支持 AAC 编码时，可以点「生成原声 MP4」并下载成片。
   如需在 Shotcut 中继续剪，请点「导出剪辑工程」，勾选「使用原片同期声」并下载 ZIP。
3. 将下载的 recut.mlt 解压到这三个原片旁边，用 Shotcut 打开它。
   在 12 秒时间线的第 8 秒附近，房车驶上灯塔前的桥，轻按两声喇叭。
   恢复原始起点再导出同样的有声工程，就只剩桥上的行车声和海浪声。

成片保留原配乐。三个原片中的引擎、风、鸟鸣、海浪与喇叭均为程序合成音效，
仅用于演示原片声音如何跟随剪点，不能当作实地录音。素材采用 MIT 许可，见 LICENSE.txt。

Unzip this kit and keep the filenames. Use a version of SpliceBack that supports
audio from the takes. Follow these steps in the cut editor.
1. Choose Use my footage. Load reference.mp4 as the finished edit and the other
   three MP4 files as the original takes.
2. Select shot 05 → Bring back 2 seconds. If your browser can encode AAC,
   choose MP4 with take audio → Download MP4. To continue editing in Shotcut,
   choose Get project → check Use audio from the takes → Download ZIP.
3. Extract recut.mlt beside the three takes and open it in Shotcut. Listen for
   two light taps of the camper horn around 8 seconds into the 12-second edit.
   Restore the original start and export again with take audio to hear just
   the road and the surf on the bridge.

The finished edit retains its original score. All sounds in the three takes
are synthesized for this demonstration. Do not present them as field recordings.
These media are available under the MIT license in LICENSE.txt.
"""


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    files = [make_take(scene, seed) for seed, scene in enumerate(("mesa", "alpine", "moonrise"))]
    reference = OUT / "reference.mp4"
    shutil.copyfile(DEMO / reference.name, reference)
    readme = OUT / "README.txt"
    readme.write_text(README, encoding="utf-8", newline="\n")
    license_file = OUT / "LICENSE.txt"
    shutil.copyfile(DEMO.parent / "LICENSE", license_file)
    with ZipFile(OUT.parent / "SpliceBack-Sound.zip", "w") as bundle:
        for path in [reference, *files, readme, license_file]:
            bundle.writestr(ZipInfo(path.name, (2026, 1, 1, 0, 0, 0)), path.read_bytes())


if __name__ == "__main__":
    main()
