import type {ComponentType,ReactElement} from 'react';
import type {ModuleDefinition,Permission,WebsiteTheme} from '../../../contracts/src/index.ts';

export interface AdminScreenRequest {
  method?:'GET'|'POST'|'PATCH'|'PUT'|'DELETE';
  json?:unknown;
  signal?:AbortSignal;
}

export interface AdminScreenProps {
  module:ModuleDefinition;
  query:URLSearchParams;
  theme:WebsiteTheme|null;
  can:(permission:Permission)=>boolean;
  navigate:(query?:URLSearchParams)=>void;
  request:<T>(path?:string,options?:AdminScreenRequest)=>Promise<T>;
}
export interface AdminScreen {
  id:string;
  load:()=>Promise<{default:ComponentType<AdminScreenProps>}>;
}
export interface AdminShellOptions {
  moduleIds?:readonly string[];
  screens?:readonly AdminScreen[];
}
export declare function mountAdmin(root:Element,options?:AdminShellOptions):void;
export declare function CompanyContacts(properties:{id:string;canManage:boolean}):ReactElement;
