import {isObject, jobberEmbed, jobberPlacements, type AdminManifest, type JobberSettings, type JobberFormSetting} from '../../contracts/src/index.ts';
import {primary} from './installation-scope.ts';

export const jobberModule = {
  id:'jobber', version:1, label:'Jobber', permission:'jobber:manage' as const,
  description:'Website booking and quote request forms.',
};
type Row = {revision:number; booking_url:string; booking_enabled:number; quote_url:string; quote_enabled:number};
const columns = 'revision, booking_url, booking_enabled, quote_url, quote_enabled';
function settings(row?: Row | null): JobberSettings {
  return {
    revision:row?.revision ?? 0,
    booking:{enabled:!!row?.booking_enabled,url:row?.booking_url ?? ''},
    quote:{enabled:!!row?.quote_enabled,url:row?.quote_url ?? ''},
  };
}
export async function readJobber(db:D1Database, manifest:AdminManifest) {
  const row = await primary(db).prepare('SELECT '+columns+' FROM jobber_forms WHERE installation_id=? AND site_id=?')
    .bind(manifest.installationId,manifest.site.id).first<Row>();
  return settings(row);
}
function validForm(value:unknown): value is JobberFormSetting {
  return isObject(value) && Object.keys(value).length === 2 && typeof value.enabled === 'boolean' &&
    typeof value.url === 'string' && ((!value.enabled && value.url === '') || !!jobberEmbed(value.url));
}
export function validSettings(input:unknown): input is JobberSettings {
  return isObject(input) && Object.keys(input).length === 3 && typeof input.revision === 'number' &&
    Number.isSafeInteger(input.revision) && input.revision >= 0 && jobberPlacements.every(key=>validForm(input[key]));
}
export async function saveJobber(db:D1Database, manifest:AdminManifest, input:JobberSettings) {
  const identity = [manifest.installationId,manifest.site.id];
  const values = [input.booking.url,Number(input.booking.enabled),input.quote.url,Number(input.quote.enabled)];
  const session = primary(db);
  const statement = input.revision === 0
    ? session.prepare('INSERT INTO jobber_forms (installation_id,site_id,revision,booking_url,booking_enabled,quote_url,quote_enabled) VALUES (?,?,1,?,?,?,?) ON CONFLICT DO NOTHING RETURNING '+columns).bind(...identity,...values)
    : session.prepare('UPDATE jobber_forms SET booking_url=?,booking_enabled=?,quote_url=?,quote_enabled=?,revision=revision+1 WHERE installation_id=? AND site_id=? AND revision=? RETURNING '+columns).bind(...values,...identity,input.revision);
  const row = await statement.first<Row>();
  return row ? settings(row) : null;
}

export async function publicJobber(request:Request, db:D1Database, manifest:AdminManifest) {
  if (request.headers.get('origin') !== manifest.site.origin) return new Response(null,{status:403});
  const headers = {'access-control-allow-origin':manifest.site.origin,'vary':'Origin','access-control-allow-methods':'GET, OPTIONS'};
  if (!manifest.modules.includes(jobberModule.id)) return new Response(null,{status:404,headers});
  if (request.method === 'OPTIONS') return new Response(null,{status:204,headers});
  if (request.method !== 'GET') return new Response(null,{status:405,headers});
  const saved = await readJobber(db,manifest);
  const placements = Object.fromEntries(jobberPlacements.filter(key=>saved[key].enabled)
    .map(key=>[key,jobberEmbed(saved[key].url)]));
  return Response.json({version:1,installationId:manifest.installationId,siteId:manifest.site.id,siteOrigin:manifest.site.origin,placements},{headers});
}
