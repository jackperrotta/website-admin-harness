export interface ReviewTarget {
  selector:string;
  text:string;
  tag:string;
  x:number;
  y:number;
  width:number;
  height:number;
  scrollX:number;
  scrollY:number;
}
export interface ReviewWebsite {id:string; name:string; origin:string}
export interface ReviewSite extends ReviewWebsite {company_id:string|null; revision:number}
export interface ReviewNote {
  seq:number; id:string; site_id:string; company_id:string|null;
  author_type:'staff'|'customer'; author_name:string;
  path:string; anchor:ReviewTarget|null; comment:string; created:number; resolved:number;
}
export const annotationsId='website-annotations';
export function reviewPath(value:unknown,origin:string):string|null {
  if(typeof value!=='string'||value.length>1500||!value.startsWith('/')||/^\/\/|[\\?#\u0000-\u001f\u007f]/.test(value))return null;
  try {
    const url=new URL(value,origin);
    return url.origin===origin&&url.pathname===value?value:null;
  }catch{return null;}
}
export function reviewTarget(value:unknown):ReviewTarget|null {
  if(!value||typeof value!=='object')return null;
  const {selector,text,tag,x,y,width,height,scrollX,scrollY}=value as ReviewTarget;
  const integer=(n:unknown,max:number)=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0&&n<=max;
  if(typeof selector!=='string'||!selector.trim()||selector.length>600||typeof text!=='string'||text.length>300||
    typeof tag!=='string'||!/^[a-z][a-z0-9-]{0,49}$/.test(tag)||!integer(width,32768)||!width||!integer(height,32768)||!height||
    !integer(x,width)||!integer(y,height)||!integer(scrollX,10000000)||!integer(scrollY,10000000))return null;
  return {selector,text,tag,x,y,width,height,scrollX,scrollY};
}
