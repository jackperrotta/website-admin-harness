const epoch=1000;

export function validInvoiceTimezone(value:unknown):value is string {
  if(typeof value!=='string'||!value||value.length>100||/^[+-]/.test(value))return false;
  try {new Intl.DateTimeFormat('en',{timeZone:value});return true;}catch{return false;}
}

export function invoiceDay(timestamp:number,timezone:string) {
  const formatted=new Intl.DateTimeFormat('en',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(timestamp*epoch);
  const parts=Object.fromEntries(formatted.map(part=>[part.type,part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

// Resolve the last second of the selected local calendar day, including offset changes and skipped dates.
export function invoiceDeadline(value:unknown,timezone:string):number|null {
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||value<'2000-01-01'||value>'9998-12-31')return null;
  const nominal=Date.parse(value+'T00:00:00Z')/epoch;
  if(!Number.isFinite(nominal)||new Date(nominal*epoch).toISOString().slice(0,10)!==value)return null;
  let low=nominal-86400,high=nominal+3*86400;
  while(high-low>1) {
    const mid=Math.floor((low+high)/2);
    if(invoiceDay(mid,timezone)<=value)low=mid;
    else high=mid;
  }
  return invoiceDay(low,timezone)===value?low:null;
}
