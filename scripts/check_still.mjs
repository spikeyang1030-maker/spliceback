import assert from "node:assert/strict";

// At the first paint after a seek, the frame counter can already be right
// while the canvas still contains the previous shot. Compare actual RGB
// samples to the paused video after the decoder has presented its frame.
export async function checkStill(page,frame) {
  await page.waitForSelector("#picture[data-frame='"+frame+"']",{timeout:7000});
  await page.click("#wide");
  const difference = await page.evaluate(async()=>{
    const picture=document.querySelector("#picture");
    const film=document.querySelector("#film");
    const ctx=picture.getContext("2d");
    const expected=document.createElement("canvas");
    expected.width=picture.width;
    expected.height=picture.height;
    const view=expected.getContext("2d",{alpha:false});
    const pixels=ctx.getImageData(0,0,640,360).data;
    await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
    view.drawImage(film,0,0);
    const target=view.getImageData(0,0,640,360).data;
    let sum=0;
    for (let i=0;i<target.length;i++) sum+=Math.abs(target[i]-pixels[i]);
    return sum/(640*360*3);
  });
  assert.ok(difference<1,"Stale picture at frame "+frame+" · RGB error "+difference);
}
