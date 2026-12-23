"""Run with python -m unittest discover -s tests -p test_check_shotcut.py."""
from copy import deepcopy
import unittest
import xml.etree.ElementTree as ET

from scripts.check_shotcut import check


def project():
    root = ET.fromstring("""
      <mlt>
        <profile width="640" height="360" frame_rate_num="24" frame_rate_den="1"/>
        <playlist id="bin"><entry producer="a"/></playlist>
        <producer id="bg"><property name="mlt_service">color</property>
          <property name="resource">black</property></producer>
        <playlist id="base"><entry producer="bg" out="239"/></playlist>
        <playlist id="picture">
          <property name="shotcut:video">1</property>
          <entry producer="m" in="00:00:01.000" out="00:00:01.000"/>
          <entry producer="m" in="00:00:01,042" out="00:00:02.708"/>
          <entry producer="a" in="82" out="133"/>
          <entry producer="m" in="97" out="144"/>
          <entry producer="a" in="24" out="65"/>
          <entry producer="l" in="62" out="117"/>
        </playlist>
        <playlist id="sound">
          <property name="shotcut:audio">1</property>
          <entry producer="p" in="0" out="00:00:09.958"/>
        </playlist>
        <tractor out="00:00:09.958">
          <track producer="base"/><track producer="picture" hide="audio"/>
          <track producer="sound" hide="video"/>
        </tractor>
      </mlt>
    """)
    for key, stem in zip("malp", ("mesa", "alpine", "moonrise", "proxy")):
        chain = ET.SubElement(root, "chain", id=key)
        ET.SubElement(chain, "property", name="resource").text = f"/tmp/{stem}.mp4"
        ET.SubElement(chain, "property", name="mlt_service").text = "avformat"
    return root


class ShotcutTest(unittest.TestCase):
    def test_splits_near_edges(self):
        root = project()
        self.assertEqual(check(root, 1)["split_frames"], [1])
        video = root.find("playlist[@id='picture']")
        video[-1].set("out", "116")
        ET.SubElement(video, "entry", {"producer": "l", "in": "117", "out": "117"})
        proxy = root.find("chain[@id='p']")
        rate = ET.SubElement(proxy, "property", name="meta.media.1.codec.sample_rate")
        rate.text = "48000"
        result = check(root, 2)
        self.assertEqual(result["split_frames"], [1, 239])
        self.assertEqual(result["audio_hz"], 48000)
        rate.text = "44100"
        with self.assertRaisesRegex(ValueError, "sample rates"):
            check(root, 2)
        rate.text = "48000"

        # Undo only the first split. All 240 frames still match.
        first, second = video.findall("entry")[:2]
        video.remove(first)
        second.set("in", "24")
        with self.assertRaisesRegex(ValueError, "Unexpected split"):
            check(root, 1)

    def test_rejects_corrupt_edits(self):
        for path, changes in [
            ("playlist[@id='picture']/entry[3]", {"in": "83", "out": "134"}),
            ("playlist[@id='picture']/entry[4]", {"producer": "a"}),
            ("playlist[@id='sound']/entry", {"out": "238"}),
            ("tractor/track[@producer='sound']", {"hide": "both"}),
            ("tractor", {"out": "238"}),
        ]:
            with self.subTest(path=path), self.assertRaises(ValueError):
                root = project()
                root.find(path).attrib.update(changes)
                check(root, 1)


def short_project():
    root = project()
    root.find("tractor").set("out", "00:00:06.708")
    root.find("playlist[@id='base']/entry").set("out", "161")
    video = root.find("playlist[@id='picture']")
    for entry in video.findall("entry"):
        video.remove(entry)
    for start, last in [(0, 41), (56, 91), (112, 140), (184, 238)]:
        ET.SubElement(video, "entry", {"producer": "m", "in": str(start), "out": str(last)})
    root.find("chain[@id='m']/property[@name='resource']").text = "reference.mp4"
    root.find("chain[@id='p']/property[@name='resource']").text = "last-light.mp3"
    root.find("playlist[@id='sound']/entry").set("out", "161")
    return root


class ShortShotcutTest(unittest.TestCase):
    def test_saves(self):
        root = short_project()
        result = check(root, 0, short=True)
        self.assertEqual(result["video_entries"], 4)
        self.assertEqual(result["video_frames"], 162)
        self.assertEqual(result["audio_frames"], 162)
        self.assertEqual(result["audio_source"], "last-light.mp3")
        with self.assertRaises(ValueError):
            check(root, 0)

        mix = root.find("chain[@id='p']")
        ET.SubElement(mix, "property", name="audio_index").text = "0"
        ET.SubElement(mix, "property", name="meta.media.0.codec.sample_rate").text = "48000"
        video = root.find("playlist[@id='picture']")
        first = video.find("entry")
        first.set("in", "00:00:01.000")
        video.insert(1, ET.Element("entry", {"producer": "m", "out": "00:00:00,958"}))
        self.assertEqual(check(root, 1, short=True)["split_frames"], [24])
        video[-1].set("out", "220")
        ET.SubElement(video, "entry", {"producer": "m", "in": "221", "out": "238"})
        result = check(root, 2, short=True)
        self.assertEqual(result["split_frames"], [24, 144])
        self.assertEqual(result["audio_hz"], 48000)
        video.remove(video[1])
        first.set("in", "0")
        with self.assertRaisesRegex(ValueError, "Unexpected split"):
            check(root, 1, short=True)

    def test_mute_each_active_clip_or_whole_track(self):
        root = short_project()
        track = root.find("tractor/track[@producer='picture']")
        del track.attrib["hide"]
        with self.assertRaisesRegex(ValueError, "not muted"):
            check(root, 0, short=True)
        ET.SubElement(root.find("chain[@id='m']"), "property", name="audio_index").text = "-1"
        check(root, 0, short=True)
        copy = root.find("chain[@id='a']")
        copy.find("property[@name='resource']").text = "reference.mp4"
        ET.SubElement(copy, "property", name="audio_index").text = "-1"
        ET.SubElement(copy, "property", name="astream").text = "0"
        root.find("playlist[@id='picture']/entry[4]").set("producer", "a")
        with self.assertRaisesRegex(ValueError, "not muted"):
            check(root, 0, short=True)
        track.set("hide", "audio")
        check(root, 0, short=True)

    def test_rejects_corrupt_edits(self):
        for path, changes in [
            ("playlist[@id='picture']/entry[4]", {"in": "185", "out": "239"}),
            ("playlist[@id='picture']/entry[2]", {"producer": "l"}),
            ("playlist[@id='sound']/entry", {"in": "1", "out": "162"}),
            ("playlist[@id='sound']/entry", {"producer": "m"}),
            ("tractor", {"out": "239"}),
        ]:
            with self.subTest(path=path), self.assertRaises(ValueError):
                root = short_project()
                root.find(path).attrib.update(changes)
                check(root, 0, short=True)
        for name in ("audio_index", "astream"):
            with self.subTest(name=name), self.assertRaisesRegex(ValueError, "A1 audio stream"):
                root = short_project()
                ET.SubElement(root.find("chain[@id='p']"), "property", name=name).text = "1"
                check(root, 0, short=True)


def recut_project():
    root = project()
    tractor = root.find("tractor")
    tractor.set("out", "00:00:11.958")
    tractor.remove(tractor.find("track[@producer='sound']"))
    del tractor.find("track[@producer='picture']").attrib["hide"]
    root.remove(root.find("playlist[@id='sound']"))
    root.remove(root.find("chain[@id='p']"))
    root.find("playlist[@id='base']/entry").set("out", "287")
    video = root.find("playlist[@id='picture']")
    first, second, *_, last = video.findall("entry")
    video.remove(first)
    second.set("in", "24")
    last.set("in", "14")
    for node in root.findall("chain"):
        ET.SubElement(node, "property", name="astream").text = "0"
    return root


class RecutShotcutTest(unittest.TestCase):
    def test_saves_keep_source_sound(self):
        root = recut_project()
        video = root.find("playlist[@id='picture']")
        result = check(root, 0, recut=True)
        self.assertEqual(result["video_entries"], 5)
        self.assertEqual(result["video_frames"], 288)
        self.assertEqual(result["audio_frames"], 288)
        self.assertEqual(result["audio_source"], "V1")
        self.assertIsNone(result["audio_hz"])

        # A split may create another producer for the same file.
        copy = deepcopy(root.find("chain[@id='m']"))
        copy.set("id", "split")
        root.append(copy)
        stream = ET.SubElement(copy, "property", name="audio_index")
        stream.text = "1"
        video.find("entry").set("in", "00:00:02.000")
        video.insert(1, ET.Element("entry", {"producer": "split", "in": "24", "out": "47"}))
        self.assertEqual(check(root, 1, recut=True)["split_frames"], [24])
        video[-1].set("out", "92")
        ET.SubElement(video, "entry", {"producer": "l", "in": "93", "out": "117"})
        rate = ET.SubElement(copy, "property", name="meta.media.1.codec.sample_rate")
        rate.text = "48000"
        result = check(root, 2, recut=True)
        self.assertEqual(result["split_frames"], [24, 263])
        self.assertEqual(result["audio_hz"], 48000)
        self.assertEqual(result["video_entries"], 7)
        rate.text = "44100"
        with self.assertRaisesRegex(ValueError, "V1 sample rates"):
            check(root, 2, recut=True)
        rate.text = "48000"
        stream.text = "-1"
        with self.assertRaisesRegex(ValueError, "V1 audio stream"):
            check(root, 2, recut=True)

    def test_rejects_muting_and_slips(self):
        for path, changes in [
            ("tractor/track[@producer='picture']", {"hide": "audio"}),
            ("playlist[@id='picture']/entry[5]", {"in": "15", "out": "118"}),
            ("playlist[@id='picture']/entry[2]", {"producer": "m"}),
            ("tractor", {"out": "239"}),
        ]:
            with self.subTest(path=path), self.assertRaises(ValueError):
                root = recut_project()
                root.find(path).attrib.update(changes)
                check(root, 0, recut=True)
        root = recut_project()
        root.find("chain[@id='l']/property[@name='astream']").text = "-1"
        with self.assertRaisesRegex(ValueError, "V1 audio stream"):
            check(root, 0, recut=True)

    def test_rejects_audio_track_and_unused_mix(self):
        root = recut_project()
        root.append(project().find("playlist[@id='sound']"))
        ET.SubElement(root.find("tractor"), "track", producer="sound", hide="video")
        with self.assertRaisesRegex(ValueError, "Unexpected A1"):
            check(root, 0, recut=True)
        root = recut_project()
        root.append(project().find("chain[@id='p']"))
        ET.SubElement(root.find("playlist[@id='bin']"), "entry", producer="p")
        with self.assertRaisesRegex(ValueError, "Unexpected resource"):
            check(root, 0, recut=True)
