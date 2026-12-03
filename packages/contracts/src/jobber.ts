export const jobberPlacements = ['booking', 'quote'] as const;
export type JobberPlacement = typeof jobberPlacements[number];
export interface JobberFormSetting { enabled: boolean; url: string }
export interface JobberSettings {
  revision: number;
  booking: JobberFormSetting;
  quote: JobberFormSetting;
}
export interface JobberEmbed {
  href: string;
  embedUrl: string;
  wrapper: boolean;
}

const hubId = '[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}';
const booking = new RegExp('^/booking/'+hubId+'/?$', 'i');
const requestForm = new RegExp('^/hubs/'+hubId+'/public/requests/[0-9]+/new/?$', 'i');
const legacyRequest = new RegExp('^/client_hubs/'+hubId+'/public/work_request/new/?$', 'i');

/** Extract a recognized destination from copied Jobber markup. The snippet is never rendered or stored. */
export function shareLinkFromJobberSnippet(markup:string): string | undefined {
  if (markup.length > 16384 || !markup.trimStart().startsWith('<')) return;
  for (const match of markup.matchAll(/\s(?:form_url|src)\s*=\s*["']([^"']{1,2048})["']/gi)) {
    let candidate:URL;
    try { candidate=new URL(match[1].replaceAll('&amp;','&')); } catch { continue; }
    if (candidate.origin!=='https://clienthub.getjobber.com') continue;
    candidate.pathname=candidate.pathname.replace(/\/embedded\/?$/,'')
      .replace(/\/(?:embedded_work_request_form|embedded_new)\/?$/,'/new');
    if (jobberEmbed(candidate.href)) return candidate.href;
  }
}
/** Only public form sharing links. Client Hub sign-in and personal access links are never published. */
export function jobberEmbed(raw: unknown): JobberEmbed | undefined {
  if (typeof raw !== 'string' || raw.length > 2048) return;
  let url: URL;
  try { url = new URL(raw); } catch { return; }
  if (url.origin !== 'https://clienthub.getjobber.com' || url.username || url.password || url.hash) return;
  for (const [key,value] of url.searchParams) {
    if (!/^(?:utm_(?:source|medium|campaign|term|content)|source|request_form_id|form_id)$/.test(key) ||
        !/^[\w .+-]{1,160}$/.test(value) || url.searchParams.getAll(key).length !== 1) return;
  }
  const path = url.pathname.replace(/\/$/, '');
  let embedPath: string;
  let wrapper = false;
  if (booking.test(path)) embedPath = path + '/embedded';
  else if (requestForm.test(path)) embedPath = path.replace(/\/new$/, '/embedded_new');
  else if (legacyRequest.test(path)) {
    embedPath = path.replace(/\/new$/, '/embedded_work_request_form');
    wrapper = true;
  } else return;
  if (!url.searchParams.has('utm_source')) url.searchParams.set('utm_source','website');
  const href = url.href;
  url.pathname = embedPath;
  if (!url.searchParams.has('source')) url.searchParams.set('source','embedded_inline');
  return {href, embedUrl:url.href, wrapper};
}
