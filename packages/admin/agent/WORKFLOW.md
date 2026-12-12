# Agent workflow for business admin changes

The admin is a Cloudflare application with an explicit installation manifest and trusted modules. A website agent can extend this backend through this workflow. Runtime does not execute arbitrary agent prompts or shell commands.

1. Inspect `admin.config.json`, Worker entry points, enabled module IDs, current migrations, and the public website's `launch.json.admin` connection. Inspect the module source before changing it. Confirm which installation and environment own each resource.
2. Describe the business task, required records, exact permissions, routes, and any new Cloudflare bindings. Store a short plan in `agent/changes/`. Keep Pages and Media outside the initial admin scope.
3. Add trusted module source with `vitris-admin module --slug MODULE_ID --name "Module name"`. Define its version, minimum read permission, and explicit permission checks for writes. Import it into both Worker entry points and pass it in `createAdmin(config, {modules: [...]})`. Enable its ID explicitly in each intended manifest.
4. Add a new numbered D1 migration for schema changes. Preserve data and existing migration files. Every business record query must constrain the manifest's site ID, and every action must enforce permissions server-side. Never trust IDs or role declarations from the browser.
5. Implement meaningful empty, loading, success, and error states. The built-in table renderer supports simple custom-module records with a title or name. Extend the packaged React UI for richer modules; never load runtime remote scripts.
6. Run package checks and exercise the module locally. Test unauthorized and disabled-module access, cross-site record IDs, invalid input, and migration from the previous supported schema. Verify desktop and mobile behavior.
7. Produce a release and installation diff. Review new permissions, resource bindings, migration effects, and backup/recovery instructions before deployment. Keep website builds and releases behind the harness's existing verification gates.
8. After an authorized deployment, verify the canonical admin domain, real authenticated permissions, module status, and stored records. Record the deployed revision. Never send test notifications to customer recipients without authorization.

Use `refs/modules.md` for module rules and `refs/cloudflare.md` for deployment. Updating this kit requires an explicit diff; do not overwrite installation-specific instructions automatically.

Read `refs/harness.md` before changing backend connections or data adapters. A connection grants access to existing data; it does not enable website collection or send notifications automatically.

Read `refs/search-console.md` before enabling Google Search Console, changing its OAuth/property/website verification setup, or using its reports in analytics and agent care. Google search data and website traffic have separate dates, scopes and metrics.

Read `refs/chatgpt-business.md` before enabling Businesses in ChatGPT or changing its Settings, public profile, or website attribution connection.

Read `refs/jobber.md` for per-client Jobber website booking and quote form configuration, pairing and verification.

Read `refs/webmaster.md` before enabling or changing a Managed by Webmaster relationship, its scoped accounts, revocation or optional client billing. Management and billing remain independent.

Read `refs/leads.md` for lead follow-up, full-history search, installation scoping, compatible backend migrations and read-only connections.

Read `refs/reporting-pairing.md` before enabling machine analytics pairing. It is separate from human membership and optional billing; trust each consumer installation explicitly.

Read `refs/webmaster-sign-on.md` before enabling named cross-installation sign-in or linked logout. Human sign-on, organization reporting and billing have independent grants.

For repeatable client onboarding, use refs/reporting-pairing.md�s 1.4.0 Add website plan/apply handoff. Configuration is not owner approval; retain separate reporting, named sign-in and billing grants.

Before maintenance and publication, run the installation update check and read `refs/package-updates.md`. Prepare and test compatible pinned updates; reuse existing daily care and follow existing publication permissions. Missing release or deployed-version evidence is unknown. Never overwrite authored configuration as a kit refresh.

Read `refs/email-campaigns.md` before enabling customer email, changing communication purposes, configuring native feedback, connecting website events, or editing templates/audiences. Preserve capture/send mode, exact per-business accounts, suppressions, and existing authentication and appointment mail.

Read `refs/customers.md` before enabling a customer portal, giving staff access to company contacts, accepting private artwork or linking company invoices. Review the installation’s mail, storage, provider and migration settings individually.

Read `refs/website-annotations.md` before connecting a website to client review or handing portal feedback to a Codex project.
