import React, {useEffect, useState} from 'react';
import {jobberEmbed, shareLinkFromJobberSnippet, jobberPlacements, type JobberSettings} from '../../../contracts/src/index.ts';
import './jobber.css';

type Api = <T>(path:string,data?:unknown)=>Promise<T>;
const endpoint = 'settings/jobber';
const labels = {booking:'Appointment booking',quote:'Quote requests'};

export function JobberSettingsPanel({api,site}:{api:Api;site:string}) {
  const [draft,setDraft] = useState<JobberSettings>();
  const [loading,setLoading] = useState(true);
  const [reload,setReload] = useState(0);
  const [error,setError] = useState('');
  const [notice,setNotice] = useState('');
  useEffect(()=>{
    let current = true;
    setLoading(true);
    setError('');
    api<JobberSettings>(endpoint).then(value=>{if (current) setDraft(value);})
      .catch(reason=>{if (current) setError(reason.message);})
      .finally(()=>{if (current) setLoading(false);});
    return ()=>{current=false;};
  },[api,reload]);

  async function save(event:React.FormEvent) {
    event.preventDefault();
    if (!draft || loading) return;
    setError('');
    setNotice('');
    for (const key of jobberPlacements) {
      if ((draft[key].enabled || draft[key].url) && !jobberEmbed(draft[key].url)) {
        setError('Enter the public Jobber sharing link for '+labels[key].toLowerCase()+'.'); return;
      }
    }
    setLoading(true);
    try {
      setDraft(await api<JobberSettings>(endpoint,draft));
      setNotice('Website form settings saved.');
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Unable to save Jobber settings.'); }
    finally { setLoading(false); }
  }
  return <section className="panel form-panel jobber-settings" aria-labelledby="jobber-heading">
    <h2 id="jobber-heading">Jobber forms</h2>
    <p>Choose the forms available on {site}. Copy a public form link or paste its embed code from Requests and bookings in Jobber.</p>
    {!draft && loading && <p role="status">Loading forms…</p>}
    {error && <p role="alert">{error} <button type="button" disabled={loading} onClick={()=>setReload(r=>r+1)}>Reload saved forms</button></p>}
    {draft && <form onSubmit={save}><div className="jobber-fields">
      {jobberPlacements.map(key=>{
        const form = draft[key];
        const preview = jobberEmbed(form.url);
        function update(patch:Partial<typeof form>) {
          setNotice(''); setError('');
          setDraft(current=>current && ({...current,[key]:{...current[key],...patch}}));
        }
        return <fieldset key={key} disabled={loading}>
          <legend>{labels[key]}</legend>
          <label><input type="checkbox" checked={form.enabled} onChange={e=>update({enabled:e.target.checked})}/> Enable {labels[key].toLowerCase()}</label>
          <label className="jobber-url">Public form link
            <input type="url" aria-label={labels[key]+' link'} required={form.enabled} value={form.url} onPaste={event=>{
              const raw=event.clipboardData.getData('text/plain');
              if (!raw.trimStart().startsWith('<')) return;
              event.preventDefault();
              const url=shareLinkFromJobberSnippet(raw);
              if (url) update({url});
              else setError('This embed format is unavailable. Copy the public form sharing link from Jobber.');
            }} onChange={e=>update({url:e.target.value.trim()})}/>
          </label>
          {preview && <a href={preview.href} target="_blank" rel="noreferrer">Preview {labels[key].toLowerCase()} in Jobber</a>}
        </fieldset>;
      })}
    </div><button className="primary" type="submit" disabled={loading}>Save Jobber forms</button></form>}
    {notice && <p role="status">{notice}</p>}
  </section>;
}
