# Website annotations

Enable `website-annotations` in the owning admin manifest and apply `0017_website_annotations.sql` after `0015_customer_accounts.sql`. The stock Worker, Pages adapter and React shell include the module. Existing deployments need the updated runtime and UI. For client review also enable `customers` and use the existing customer account invitation workflow. Back up the owning D1 database and test the migration in an isolated installation first.

In **Website annotations → Manage websites**, the owner chooses the installation website or a site from the enabled Websites directory. Select **Staff only** for internal work, or select a customer company. In **Customer accounts**, grant individual contacts **Annotate websites**. A contact signs in at `/customer` and selects their company. Assign staff `annotations:notes:read` to open the inbox and both read and `annotations:notes:write` to create, resolve and reopen notes. Website linking requires the owner. Choosing **Staff only** removes portal access. Linking another company gives it its own review history. Staff retain earlier submissions.

## Enable live element selection

Copy `agent/website-annotation-picker.js` from the admin package to a public asset in the **website** project. Include this script on the public pages approved for review, using the exact admin origin. For example, a site's page template can include the following tag.

```html
<script defer src="/website-annotation-picker.js" data-admin-origin="https://admin.example.test"></script>
```

Allow that exact admin origin in the reviewed website's `frame-ancestors` policy and reconcile any conflicting `X-Frame-Options` header on those pages. Keep authenticated and private areas outside the review integration. The picker activates inside the authenticated review preview. The admin frames only the selected site's exact origin inside a sandboxed wrapper. The editor supports a page-path comment when the website cannot be framed or its picker is unavailable.

Click **Pick an element**, select the element in the preview and enter the requested change. The selection captures a CSS selector, visible label, click point, viewport and scroll position. Page URLs omit query strings and fragments. Notes live in the owning admin's D1. Staff annotations are private to staff. Portal contacts with the grant share their company's client submissions and see staff's resolved status.

## Review in Codex

The sidebar count shows open client annotations and refreshes every 30 seconds in a visible admin. Open **Website annotations** for the cross-website inbox or choose one website to narrow the view. In a note, expand **Send to Codex** and choose the absolute local project folder. **Open draft in Codex** opens a new composer with the website, canonical page, exact feedback and captured element context. Review the folder and send the draft to begin implementation. **Copy for an existing chat** prepares the same request for a project chat already in use. The browser remembers the selected folder for that website on that device. Mark the annotation resolved after reviewing the resulting change. [Codex desktop deep links](https://developers.openai.com/codex/app/commands)

Disable `website-annotations` in the installation manifest to close both staff and portal routes. Retain its D1 tables for recovery. Release, migration, website script installation and deployment follow each project's existing approval process.
