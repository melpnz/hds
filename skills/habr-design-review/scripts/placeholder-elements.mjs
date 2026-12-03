// A visible hint has its own CSS; using the input's font hides real differences.
export function withPlaceholders(elements){
  return elements.map(e=>e.placeholderDetails?.visible?{...e,id:String(e.id)+':placeholder',text:e.placeholderDetails.text,rawText:e.placeholderDetails.text,textRuns:undefined,tbox:undefined,style:{...e.style,...e.placeholderDetails.style},textOrigin:'::placeholder'}:e);
}
