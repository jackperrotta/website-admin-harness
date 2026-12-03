# Jobber website forms

The optional `jobber` module adds two controls under Settings → Jobber forms. A local owner or administrator with `jobber:manage` can configure the current installation. Each form starts off. The visitor completes an embedded Jobber form on the business website. Availability, assessment approval, notifications and completed submissions are managed in Jobber.

The first compatible pair is website harness 1.7.0 and admin runtime 1.12.0. New admin installations can use initializer 1.12.0.

## Pair one installation

1. Use compatible builds of the website compiler, admin Worker and packaged admin UI containing Jobber support. Include `jobber` in this client's admin manifest modules. Registering the built-in module requires no Worker wrapper changes. For an existing installation, review the additive packaged migration `0018_jobber_forms.sql` and apply it to this installation's D1 through its normal migration workflow. Existing forms and appointments are independent.
2. Run `vitris-admin jobber-connect --site WEBSITE --dir ADMIN --plan`. The default placements are `/book-estimate` and `/request-a-quote` and the contact fallback is `/contact`. Override these with `--route`, `--quote-route` and `--contact-path`. Use a real existing contact page. For local-only pairing add `--local` and use exact loopback origins.
3. Review the plan, then repeat the same command with `--apply`. It writes only the local website's public `launch.json.jobber` connection and ignored plan/backup/receipt files. Add service-page links to the paired routes. Build and release each intended installation through its normal workflow.
4. In the business's Jobber account, open **Settings → Requests and bookings → Share links** for each form. Copy the public form URL or the embed code. Pasting recognized Jobber embed code into the link field extracts its public destination. Use an assessment or job booking form for **Appointment booking** and a request-only form for **Quote requests**. Set the form's branding, approval policy and confirmation message in Jobber.
5. In **Vitris Settings → Jobber forms**, paste the links and preview the destination branding and service. Save each desired enabled state using **Save Jobber forms**. No OAuth connection is needed. Pause either placement by clearing its checkbox and saving. Opening the website page again reads the new state. An existing visitor session and links distributed outside the website are controlled in Jobber.

## Acceptance

Check the enabled and paused pages in a new browser visit. Test a request and a booking using authorized recipients in the intended Jobber test business. Check that a scheduled staff block changes website availability and that completed work reaches the expected customer, property and team. Fixture-based tests cover Vitris integration and publicly shaped Jobber responses. A reachable frame or a button click cannot confirm an appointment.

The admin stores public sharing links, separate enabled flags and a revision under the installation and site IDs. Only active form descriptors are returned to the exact website origin by `GET /api/jobber/v1/placements`. The private `/api/settings/jobber` route validates origin, permission and revision. A conflict requires reloading saved forms. No calendar tokens, personal invitation URLs or customer records belong in these settings. Jobber supports source tracking on public form links. Preserve any configured campaign source. A link without one receives `utm_source=website`.

[Jobber website form setup](https://help.getjobber.com/en/articles/add-your-request-and-booking-forms-to-your-website-and-social-media/) · [Jobber online booking](https://help.getjobber.com/en/articles/online-booking/)
