/** A paused seek can finish while drawImage still sees the previous
 * frame. Prefer the compositor's timestamp. If presentation ran before
 * seeked, or a same-frame seek causes no callback, allow a paint cycle
 * for the video surface to catch up. Cancel on a newer seek or play. */
export function whenPresented(video: HTMLVideoElement, frame: number, fps: number, draw: ()=>void) {
  let next = 0, presented: number | undefined;
  function cancel() {
    cancelAnimationFrame(next);
    if (presented !== undefined) video.cancelVideoFrameCallback(presented);
  }
  function finish() {
    cancel();
    if (video.paused && !video.seeking && !video.error && video.readyState>=2) draw();
  }
  if (typeof video.requestVideoFrameCallback==="function") {
    presented = video.requestVideoFrameCallback((_,meta)=>{
      if (Math.round(meta.mediaTime*fps)===frame) finish();
    });
  }
  next = requestAnimationFrame(()=>{ next = requestAnimationFrame(finish); });
  return cancel;
}
