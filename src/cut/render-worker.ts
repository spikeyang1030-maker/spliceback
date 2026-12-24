import { renderMovie, renderRoughCut } from "../render.ts";
import type { Edit } from "../core/types.ts";

const controller=new AbortController();
self.onmessage=async ({data}:MessageEvent<{edit:Edit;files:File[];sourceSound?:boolean;rough?:boolean}|null>)=>{
  if(!data){controller.abort();return;}
  try {
    const progress=(ratio:number)=>self.postMessage({ratio});
    const movie=data.rough===true
      ? await renderRoughCut(data.edit,data.files,progress,controller.signal)
      : await renderMovie(data.edit,data.files,progress,controller.signal,data.sourceSound===true);
    self.postMessage({movie});
  } catch(cause) {
    self.postMessage({error:cause instanceof Error?cause.message:"RENDER_CODEC"});
  }
};
