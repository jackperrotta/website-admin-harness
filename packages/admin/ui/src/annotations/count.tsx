import React,{useEffect,useState} from 'react';
export function AnnotationCount(){
  const [count,setCount]=useState(0);
  useEffect(()=>{
    let active=true,revision=0;
    async function refresh(){
      if(document.visibilityState==='hidden')return;
      const current=++revision;
      try{
        const response=await fetch('/api/modules/website-annotations/count');
        const data=response.ok?await response.json() as {open:number}:null;
        if(active&&revision===current)setCount(data&&Number.isSafeInteger(data.open)?data.open:0);
      }catch{if(active&&revision===current)setCount(0);}
    }
    void refresh();const timer=setInterval(refresh,30000);
    addEventListener('focus',refresh);addEventListener('vitris-annotations-updated',refresh);
    return ()=>{active=false;clearInterval(timer);removeEventListener('focus',refresh);removeEventListener('vitris-annotations-updated',refresh);};
  },[]);
  return <span aria-live="polite">{count>0&&<span className="small-tag" aria-label={count+' open client annotations'}>{count}</span>}</span>;
}
