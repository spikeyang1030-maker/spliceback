import { renderMovie } from "../render.ts";
import type { Edit } from "../core/types.ts";

const controller=new AbortController();
self.onmessage=async ({data}:MessageEvent<{edit:Edit;files:File[];sourceSound?:boolean}|null>)=>{
  if(!data){controller.abort();return;}
  try {
    const movie=await renderMovie(data.edit,data.files,ratio=>self.postMessage({ratio}),controller.signal,data.sourceSound===true);
    self.postMessage({movie});
  } catch(cause) {
    self.postMessage({error:cause instanceof Error?cause.message:"RENDER_CODEC"});
  }
};
