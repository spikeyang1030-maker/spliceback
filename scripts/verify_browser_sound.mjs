// Called by verify_browser_sound.py. Save the actual downloads from offline Chrome.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright-core";

const build = resolve(process.env.SPLICEBACK_BUILD || "dist");
const out = resolve(".cache/direct-oracle");
await mkdir(out, {recursive:true});
const browser = await chromium.launch({channel:"chrome", args:["--mute-audio"]});
const errors = [];

async function open(name) {
  const p = await browser.newPage({offline:true, locale:"en-US"});
  p.on("pageerror", error => errors.push(error.message));
  p.on("request", r => { if (!/^(file|blob|data):/.test(r.url())) errors.push(r.url()); });
  await p.goto(pathToFileURL(join(build, "SpliceBack-" + name + ".html")).href);
  await p.waitForSelector("#desk");
  return p;
}

async function render(p, file, sound = true) {
  await p.click(sound ? "#renderSound" : "#render");
  await p.waitForSelector("#packing", {state:"hidden"});
  assert.ok(await p.isHidden("#limit"), await p.textContent("#limit"));
  await p.waitForFunction(() => document.querySelector("#result").readyState >= 2);
  if (sound) assert.ok(await p.locator("#result").evaluate(v => v.paused && !v.muted));
  const [download] = await Promise.all([p.waitForEvent("download"), p.click("#download")]);
  assert.equal(download.suggestedFilename(), sound ? "SpliceBack-recut-sound.mp4" : "SpliceBack-recut.mp4");
  await download.saveAs(join(out, file + ".mp4"));
}

async function cancelDuringRender(p) {
  // Stop as soon as the actual render worker has made progress. Avoid
  // timers here, since the same test runs on different hardware encoders.
  await p.evaluate(() => {
    const meter = document.querySelector("#meter");
    const observer = new MutationObserver(() => {
      if (meter.value > 0 && meter.value < 1) {
        observer.disconnect();
        document.querySelector("#stop").click();
        window.stopped = true;
      }
    });
    observer.observe(meter, {attributes:true, attributeFilter:["value"]});
    document.querySelector("#renderSound").click();
  });
  await p.waitForSelector("#packing", {state:"hidden"});
  assert.ok(await p.evaluate(() => window.stopped));
  assert.ok(await p.isHidden("#limit") && await p.isHidden("#delivery"));
}

async function fromFiles(folder, start, name) {
  const q = await open("Cut");
  await q.click("#open");
  await q.setInputFiles("#finished", join(folder, "成片 & mix.mp4"));
  await q.setInputFiles("#takes", ["mesa", "moonrise", "alpine"].map(n => join(folder, n + ".mp4")));
  await q.click("#pick .primary");
  await q.waitForSelector("#busy", {state:"hidden"});
  assert.ok(await q.isHidden("#problem"), await q.textContent("#error"));
  await q.locator(".tile").last().click();
  await q.click("#bring");
  assert.equal(await q.inputValue("#in"), start);
  await render(q, name);
  await q.close();
}

async function unavailable() {
  const p = await open("Sound");
  await p.waitForSelector("#renderSound");
  // Leave the main window and the earlier take probe intact. Only the
  // worker created for export should have no WebCodecs audio encoder.
  await p.evaluate(() => {
    const create = URL.createObjectURL;
    URL.createObjectURL = blob => {
      if (blob.type === "text/javascript") {
        blob = new Blob(["delete self.AudioEncoder;\n", blob], {type:blob.type});
      }
      return create(blob);
    };
    window.Worker = class extends Worker {
      constructor(...args) {
        super(...args);
        this.addEventListener("message", ({data}) => {
          if (data?.error) window.exportError = data.error;
        });
      }
    };
  });
  await p.click("#renderSound");
  await p.waitForSelector("#limit");
  assert.equal(await p.evaluate(() => window.exportError), "RENDER_AUDIO_CODEC");
  assert.match(await p.textContent("#limit"), /AAC.*Shotcut/);
  assert.ok(await p.isHidden("#delivery"));
  await p.click("#hearTake");
  await render(p, "silent", false);
  await p.close();
}

try {
  await unavailable();
  const p = await open("Sound");
  await p.waitForSelector("#renderSound");
  const supported = await p.evaluate(async () => !!window.AudioEncoder &&
    (await AudioEncoder.isConfigSupported({
      codec:"mp4a.40.2", sampleRate:48000, numberOfChannels:2, bitrate:192000,
    })).supported);
  if (!supported) {
    await p.click("#renderSound");
    await p.waitForSelector("#limit");
    assert.match(await p.textContent("#limit"), /AAC.*Shotcut/);
    assert.ok(await p.isHidden("#delivery"));
    process.exitCode = 77;
  } else {
    await cancelDuringRender(p);
    await render(p, "bridge");
    await p.click("#bring");
    assert.equal(await p.inputValue("#in"), "14");
    assert.ok(await p.isHidden("#delivery"));
    await render(p, "horn");
    await p.locator("#result").evaluate(v => { v.currentTime = 8; return v.play(); });
    await p.waitForFunction(() => {
      const v = document.querySelector("#result");
      return v.currentTime > 8.75 && v.webkitAudioDecodedByteCount > 0;
    });
    await render(p, "silent-after-sound", false);
    assert.match(await p.textContent("#tagline"), /both honks/);
    await p.locator("#out").evaluate(slider => {
      slider.value = "20";
      slider.dispatchEvent(new Event("input", {bubbles:true}));
    });
    assert.doesNotMatch(await p.textContent("#tagline"), /both honks/);
    await p.close();

    // Only the finished reference is mono. Each camera has independent L/R noise.
    await fromFiles(resolve(".cache/mix/mono2997"), "2", "calibration");
    await fromFiles(join(out, "mixed"), "14", "mixed");
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
