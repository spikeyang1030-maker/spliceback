// Called by verify_color.py with an isolated directory and the edit plan.
import { build } from "esbuild";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright-core";

const folder = process.argv[2];
const {cases, starts, length} = JSON.parse(process.argv[3]);
await build({
  stdin:{contents:'export {renderMovie} from "./src/render.ts"', resolveDir:process.cwd()},
  bundle:true, globalName:"app", outfile:join(folder, "app.js"),
});
const html = join(folder, "view.html");
await writeFile(html, '<style>body{margin:0;display:flex}</style><input type=file multiple hidden><script src="app.js"></script>');
const browser = await chromium.launch({channel:"chrome", args:["--disable-background-networking"]});
try {
  const page = await browser.newPage({offline:true, viewport:{width:3*640, height:360}});
  await page.goto(pathToFileURL(html).href);
  await page.setInputFiles("input", ["demo/alpine.mp4", join(folder,"smpte170m.mp4"), join(folder,"bt709.mp4")]);
  await page.exposeFunction("capture", async (name, shot) => {
    await page.screenshot({path:join(folder, `${name}-${shot}.png`)});
  });

  for (const [name, order] of Object.entries(cases)) {
    const data = await page.evaluate(async ({name, order, starts, length}) => {
      const files = [...document.querySelector("input").files];
      const sources = files.map(file => ({
        name:file.name, id:file.name, width:640, height:360, fps:24, frameCount:168,
      }));
      const reference = {...sources[0], name:"ref.mp4", id:"ref", frameCount:order.length*length};
      const segments = order.map((index,i) => ({
        start:i*length, end:(i+1)*length, status:"matched", alternatives:[],
        match:{sourceId:sources[index].id, sourceStart:starts[i], score:1},
      }));
      const movie = await app.renderMovie({sources, reference, segments}, files, () => {}, new AbortController().signal);

      // Sample the browser compositor, including its colour management.
      async function show(blob, index) {
        const video = document.createElement("video");
        video.muted = true;
        document.body.append(video);
        await new Promise((resolve, reject) => {
          video.onerror = () => reject(new Error(video.error.message));
          video.onloadedmetadata = () => { video.currentTime = (index+.25)/24; };
          video.onseeked = resolve;
          video.src = URL.createObjectURL(blob);
        });
        const frame = new VideoFrame(video);
        const actual = Math.round(frame.timestamp*24/1e6);
        frame.close();
        if (actual !== index) throw new Error(`${name} expected frame ${index}, saw ${actual}`);
        return video;
      }
      for (const [i,index] of order.entries()) {
        // Left to right: source, export, identical source with the opposite matrix.
        const offset = length-2;
        const views = await Promise.all([
          show(files[index], starts[i]+offset),
          show(movie, i*length+offset),
          show(files[index===2 ? 1 : 2], starts[i]+offset),
        ]);
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        await capture(name,i);
        for (const video of views) {
          URL.revokeObjectURL(video.src);
          video.remove();
          video.removeAttribute("src");
          video.load();
        }
      }
      return new Uint8Array(await movie.arrayBuffer()).toBase64();
    }, {name, order, starts, length});
    await writeFile(join(folder, name+".mp4"), Buffer.from(data, "base64"));
  }
} finally {
  await browser.close();
}
