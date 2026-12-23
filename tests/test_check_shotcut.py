"""Run with python -m unittest discover -s tests -p test_check_shotcut.py."""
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

    def test_split_in_the_wrong_shot(self):
        root = project()
        video = root.find("playlist[@id='picture']")
        video[-1].set("out", "116")
        ET.SubElement(video, "entry", {"producer": "l", "in": "117", "out": "117"})
        video.remove(video[1])
        video[1].set("in", "24")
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
