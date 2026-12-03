import {permissions,type AdminManifest,type ExtensionPermission,type Permission,type Role,type User} from '../../contracts/src/index.ts';
import {AccountError,body} from './accounts.ts';
import {verifyPassword} from './password.ts';
import {installationScope,primary} from './installation-scope.ts';
import type {AdminEnv,AdminModule} from './worker.ts';
const billingGrants = ['billing:invoices:read','billing:invoices:write','billing:invoices:send'] as const;
const contactGrants = ['customer-companies:read','customer-contacts:manage'] as const;
const roleNames = new Set(['owner','administrator','editor','analyst']);

export function staffRegistry(manifest:AdminManifest,modules:readonly AdminModule[]) {
  const all = new Map<ExtensionPermission,readonly Role[]>();
  const active = new Map<ExtensionPermission,readonly Role[]>();
  for (const module of modules) {
    for (const [key,roles] of Object.entries(module.staffPermissions ?? {})) {
      const name = key as ExtensionPermission;
      if (!/^[a-z][a-z0-9-]{0,62}:[a-z][a-z0-9-]{0,62}:[a-z][a-z0-9-]{0,62}$/.test(name)
        || (permissions as readonly string[]).includes(name) || all.has(name) || !roles || !roles.every(role => roleNames.has(role))) {
        throw new Error('Invalid or duplicate installation staff permission: '+name);
      }
      all.set(name,roles);
      if(manifest.modules.includes(module.id)) active.set(name,roles);
    }
  }
  const assignable = new Set<Permission>(active.keys());
  if (manifest.modules.includes('customers')) for (const permission of contactGrants) assignable.add(permission);
  if (manifest.modules.includes('billing')) for (const permission of billingGrants) assignable.add(permission);
  return {all:[...all.keys()],active,assignable};
}
export type StaffRegistry = ReturnType<typeof staffRegistry>;

async function available(db:D1Database | D1DatabaseSession) {
  return !!await db.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name='admin_staff_grants'").first();
}

export async function withStaffGrants(env:AdminEnv,manifest:AdminManifest,registry:StaffRegistry,user:User|null) {
  if (!user || user.webmaster || !registry.assignable.size) return user;
  const grants = [...registry.active].filter(([,roles]) => user.role==='owner'||roles.includes(user.role)).map(([name])=>name as Permission);
  const db = primary(env.DB);
  if (user.role!=='owner' && await available(db)) {
    const matching = await db.prepare('SELECT permission FROM admin_staff_grants WHERE scope=? AND user_id=?')
      .bind(installationScope(manifest),user.id).all<{permission:Permission}>();
    for (const row of matching.results) if (registry.assignable.has(row.permission)) grants.push(row.permission);
  }
  return {...user,grants:[...new Set(grants)]};
}

export async function staffGrantsRoute(request:Request,env:AdminEnv,manifest:AdminManifest,registry:StaffRegistry,user:User) {
  if (user.role!=='owner'||user.webmaster) throw new AccountError(403,'Owner access is required');
  const db=primary(env.DB),scope=installationScope(manifest);
  if (!registry.assignable.size || !await available(db)) throw new AccountError(404,'Staff grants are unavailable');
  if (request.method==='GET') {
    const rows=await db.prepare(`SELECT u.id,u.email,u.role,g.permission FROM users u LEFT JOIN admin_staff_grants g
      ON g.scope=? AND g.user_id=u.id WHERE u.active=1 AND u.role<>'owner' ORDER BY u.email,g.permission`).bind(scope)
      .all<{id:string;email:string;role:Role;permission:Permission|null}>();
    return Response.json({permissions:[...registry.assignable],rows:rows.results});
  }
  if (request.method!=='POST') throw new AccountError(405,'Method not allowed');
  const {userId,grants,password}=await body(request);
  if (typeof userId!=='string'||userId.length>100||!Array.isArray(grants)||grants.length>registry.assignable.size
    ||grants.some(grant=>!registry.assignable.has(grant))||new Set(grants).size!==grants.length) throw new AccountError(400,'Choose a staff account and supported permissions');
  if (!await verifyPassword(env,user.id,password)) throw new AccountError(403,'Confirm your password');
  const target=await db.prepare("SELECT id,email,role FROM users WHERE id=? AND active=1 AND role<>'owner'").bind(userId).first<User>();
  if (!target) throw new AccountError(404,'Staff account is unavailable');
  const fence="EXISTS(SELECT 1 FROM users WHERE id=? AND active=1 AND role='owner') AND EXISTS(SELECT 1 FROM users WHERE id=? AND active=1 AND role=? AND email=?)";
  const identity=[user.id,target.id,target.role,target.email];
  const statements=[
    ...[...registry.assignable].map(permission=>db.prepare('DELETE FROM admin_staff_grants WHERE scope=? AND user_id=? AND permission=? AND '+fence).bind(scope,userId,permission,...identity)),
    ...grants.map(grant=>db.prepare('INSERT OR IGNORE INTO admin_staff_grants(scope,user_id,permission) SELECT ?,?,? WHERE '+fence).bind(scope,userId,grant,...identity)),
  ];
  if (registry.assignable.has('customer-contacts:manage')&&!grants.includes('customer-contacts:manage')) {
    statements.push(db.prepare('UPDATE customer_actions SET revoked_at=unixepoch() WHERE scope=? AND issuer=? AND purpose=\'invite\' AND consumed_at IS NULL AND revoked_at IS NULL AND '+fence).bind(scope,userId,...identity));
  }
  statements.push(db.prepare("INSERT INTO audit(id,actor,action) SELECT ?,?,? WHERE "+fence)
    .bind(crypto.randomUUID(),user.id,'Updated staff grants for '+target.id,...identity));
  const results=await db.batch(statements);
  if (!results.at(-1)?.meta.changes) throw new AccountError(409,'Staff access changed. Review and try again.');
  return Response.json({ok:true});
}
