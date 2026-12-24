import { renderComparison, renderMovie, renderRoughCut } from "../render.ts";
import type { Edit } from "../core/types.ts";

const controller=new AbortController();
self.onmessage=async ({data}:MessageEvent<{
  edit:Edit;files:File[];sourceSound?:boolean;rough?:boolean;comparison?:{index:number|null};
}|null>)=>{
  if(!data){controller.abort();return;}
  try {
    const progress=(ratio:number)=>self.postMessage({ratio});
    let movie:Blob;
    if ("comparison" in data) {
      if (!data.comparison) throw new Error("RENDER_MATCH");
      movie=await renderComparison(data.edit,data.files,data.comparison.index,progress,controller.signal);
    } else if (data.rough===true) {
      movie=await renderRoughCut(data.edit,data.files,progress,controller.signal);
    } else {
      movie=await renderMovie(data.edit,data.files,progress,controller.signal,data.sourceSound===true);
    }
    self.postMessage({movie});
  } catch(cause) {
    self.postMessage({error:cause instanceof Error?cause.message:"RENDER_CODEC"});
  }
};
