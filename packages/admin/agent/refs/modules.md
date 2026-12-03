# Module contracts

A module is trusted source installed at build time. It declares `id`, `version`, `label`, `permission`, `description`, and an async `handle(context)` function. IDs cannot collide with core navigation or installed modules. A manifest may enable only registered IDs. Disabled IDs have no navigation or authorized API surface.

Trusted extensions may register exact POST hook paths under `/api/modules/MODULE_ID/hooks/NAME` and an optional scheduled handler. Hook paths must be unique and stay within the owning module namespace. Runtime checks the canonical host, explicit registration and enablement before invoking a hook; the handler must implement its own provider/machine authentication. This exception does not remove browser session or Origin checks from ordinary module routes. Hook functions and scheduler implementations are excluded from public bootstrap metadata. Preserve the returned scheduled handler in installation wrappers.

The optional Stripe module is supplied by `@tryvitris/website-admin-harness/billing`; read `refs/billing.md` before registering it or changing its records, hooks, setup, recovery or client connections. The `/prototypes/billing` export remains a separate local-only simulation.

The Worker routes `/api/modules/MODULE_ID` and its child paths to the module only after checking the canonical host, session, Origin on mutations, manifest enablement, and declared permission. The handler receives `request`, `env`, `manifest`, `user`, `require(permission)`, and `audit(action)`. Use `require` for each action's finer permission; the baseline read permission alone must never authorize writes.

The current capability vocabulary is intentionally small. Add a new capability to contracts and the role mapping with tests when a new business task requires it; do not reuse an unrelated capability to gain access. Agent-generated scaffolds default to read-only until their permissions and schema are reviewed.

Return JSON with `{rows: [...]}` for the built-in list renderer. Each row has a stable `id` and a human-readable `title` or `name`. The Work queue example has a dedicated interface, an additive migration, and separate read/write capabilities.

For a custom screen, import `mountAdmin` from `@tryvitris/website-admin-harness/ui` and its stylesheet from `@tryvitris/website-admin-harness/ui/styles.css`. Provide a `ui/index.html` with a root element and a local module entry, install Vite as an installation dev dependency, then run `vitris-admin build-ui --dir INSTALLATION`. The command builds into the installation’s `public` directory by default. Set `--out` to another installation-relative directory for an isolated build. Use React and React DOM from the installation’s dependency tree.

```tsx
import {mountAdmin} from '@tryvitris/website-admin-harness/ui';
import '@tryvitris/website-admin-harness/ui/styles.css';

mountAdmin(document.getElementById('root')!, {
  moduleIds: ['advertisers'],
  screens: [{id: 'advertisers', load: () => import('./advertisers.tsx')}],
});
```

Screen components receive `AdminScreenProps` with the authorized module metadata, query parameters, theme, a permission check, same-module navigation and a scoped JSON request helper. Worker handlers still check authority with `require`. A module can declare namespaced `staffPermissions` with role defaults using `namespace:resource:action` keys. Assign declarations to one installed module and use the grant from related enabled modules as needed. The owner can make additional grants to named local staff. Core IDs and built-in rich screens are reserved. No custom entry is needed to use the packaged stock UI and row renderer.

For customer API extensions, register `customerPermissions` and `handleCustomer` on a trusted module. The Worker resolves the active customer and company before invoking the handler under `/api/customer/companies/COMPANY_ID/modules/MODULE_ID`. Require the appropriate customer permission for each action, query within the supplied company scope, and recheck before returning a sensitive result from an upstream request. Fence customer writes with current membership inside the database transaction. See [Customer accounts](customers.md).

Filter records by `manifest.site.id`. Bind SQL parameters. Bound request bodies and validate all writable fields in the handler. Do not log tokens, form contents, customer email bodies, or raw network addresses. Generic modules are trusted code, not a security sandbox; installing source grants access to the installation's bindings.

New module scaffolds use `modules/<slug>/index.ts` with `satisfies AdminModule`. Import that TypeScript definition into `worker.ts` and `worker.local.ts`. Run `npm run check` in the installation to verify both Workers and all module sources. Preserve existing installation entry points during upgrades; the initializer only writes new installations.

`scheduling` is a built-in optional module. Do not scaffold or register an extension with that ID. Read `refs/scheduling.md` before enabling it or changing its contracts, schema, permissions or reservation rules. It currently accepts test appointments and captures jobs; it does not enable public booking. Opt-in Google/Outlook sync requires the separate setup in `calendar-sync.md`; test appointments write to enabled calendars.

`webmaster` is another reserved built-in optional module. It appears as a connection in Settings, with no separate navigation entry. Read `refs/webmaster.md` for explicit owner configuration, scoped team access, persistent revocation and independent optional billing.

`search-console` is a reserved built-in optional connection. It appears in Settings and Analytics without a new navigation section. Read `refs/search-console.md` for OAuth secrets, the additive migration, website verification and permission/data limits.

`chatgpt-business` is a reserved built-in optional module. It appears in the installation owner’s Settings and adds a report in Analytics. Read `refs/chatgpt-business.md` for the public profile handoff and migration.

The optional `email-campaigns` export registers narrowly scoped exact public routes and a named native feedback queue. Public routes declare allowed methods and implement purpose-specific authentication. Only explicitly retained opt-out/assets/feedback remain when sending is disabled; this grants no administrative surface. Queue names are exact, unique installation-owned registrations. Preserve both `scheduled` and `queue` in wrappers. Read `refs/email-campaigns.md` before setup.
