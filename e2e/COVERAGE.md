# What the suite covers

The test host has four sites on two tenants. This file says which spec tests what, so that a feature without a test is easy to see.
Spec names leave out `.spec.ts`.

## Features

| Feature | Doc (`docs/architecture/`) | Specs |
|---|---|---|
| Page rendering, preview, drafts | page-routing 03, page-system | `matrix`, `page-editor`, `recycle-bin.write` |
| The Hidden flag: menu, lists | page-system, 09 | `hidden.write` |
| Code routes and route constraints | 03 | `lab-routes` |
| Page head and SEO fields, robots.txt | page-system | `seo` |
| Page layouts | page-system | `layouts`, `layouts.write` |
| Page history: compare, preview, revert, delete an entry | 01, 03 | `page-history.write` |
| Zones, nested zones, zone editor drag | 04 | `showcase`, `landing`, `zone-editor.write` |
| Widgets, view variants, inherited fields | widget-system | `help`, `widget-inheritance`, `widget-inheritance.write` |
| Form controls and validation | 02, form-control-system | `lab-fields`, `forms.write` |
| Content types and admin screens | 05, 06, content-system | `admin`, `relations`, `relations.write` |
| Dashboard | 09 | `dashboard` |
| Database logging | 07 | `logs.write` |
| Accounts, email, users, roles | 08 | `account.write`, `users.write`, `admin-address.write` |
| Two-factor sign-in, passkeys | 08 | `two-factor.write`, `passkeys.write` |
| API tokens | 08, 12 | `api-tokens.write` |
| Admin languages | 09 | `admin-languages`, `admin-languages.write` |
| Rendering-only, minimal, kernel and isolated hosts | 11, 14 | `minimal-host`, `kernel-host`, `isolated-host.write`, `host-modes` |
| MCP tools | 12 | `mcp`, `mcp-users.write`, `mcp-content.write`, `mcp-catalog.exclusive`; `mcp-guard.last` fails on a tool that no test calls |
| CSP, sanitizing, headers, rate limits | 13 | `security`, `first-party-assets` |
| Seeding | 15 | every read-only spec asserts seeded content |
| Media upload and images | 16 | `media`, `media.write` |
| Relations, delete cascade, recycle bin | 17 | `relations.write`, `recycle-bin.write`, `recycle-bin.exclusive` |
| Output and data caching | 18 | `tenant-cache.exclusive`, `themes.exclusive` |
| Sites, host names, site settings, tenants | 19 | `matrix`, `isolation.write`, `sites`, `site-access.write`, `admin-address.write`, `tenants.write`, `tenant-lifecycle.exclusive` |
| Unknown host names, served tenants | 19 | `host-modes` |
| Editing presence and change notices | 21 | `editing.write` |
| Scheduled publishing | 22 | `scheduling.write` |
| Languages, fallback, translated routes, segments | 23 | `languages`, `languages.write`, `widget-routes.write` |
| Permissions and rules | 24 | `permissions.write`, `parent-rules.write`, `isolation.write` |
| Review | 24 | `review.write` |
| Themes | 25 | `themes`, `themes.exclusive`, `matrix` |
| Cookie consent | 26 | `consent` |
| Personal data export and erasure | 08, gdpr-guide | `personal-data.write` |
| Redaction | 27 | `redaction.write` |
| Management and delivery APIs | 28 | `content-api.write`, `content-delivery.write` |
| Phone layout of the public sites |  | `phone` |

## Known gaps

- **External sign-in** (OpenID Connect and the like) has unit tests only: the stack has no identity provider.
- The suite runs in Chromium only, and by hand: there is no CI job.
- No seeded language is written right to left.

## Where each test of the previous fixtures went

The suite was written for one main site before the four sites existed. Each of its tests has a place in the current specs.

| Previous spec | Test | Now in | Site |
|---|---|---|---|
| `account.write` | register, confirm by email, then log in | `account.write` | Magazine |
| `account.write` | an unconfirmed account cannot log in | `account.write` | Magazine |
| `account.write` | resend email confirmation sends a second working link | `account.write` | Magazine |
| `account.write` | forgot password emails a reset link that sets a new password | `account.write` | Magazine |
| `admin-languages` | every navbar link works in French, then the admin returns to English | `admin-languages` | Magazine, Shop |
| `admin-languages` | the French navbar names the translated admin pages | `admin-languages` | Magazine, Shop |
| `admin-languages` | the culture-neutral ${screen} screen keeps the French navbar and the language dropdown | `admin-languages` | Magazine, Shop |
| `admin-languages` | switching language on a culture-neutral edit form stays on it | `admin-languages` | Magazine, Shop |
| `admin-languages` | the zone editor of an untranslated page offers to translate it | `admin-languages` | Magazine, Shop |
| `admin-languages` | the zone editor shows the languages as tabs above the segments | `admin-languages` | Magazine, Shop |
| `admin-languages` | an edit form can enter a segment and leave it again | `admin-languages` | Magazine, Shop |
| `admin-languages` | the French Dashboard counts French articles and the untranslated rest | `admin-languages` | Magazine, Shop |
| `admin-languages` | zh-hans works in the admin but is not public | `admin-languages` | Magazine, Shop |
| `admin-languages` | admin screens and the rich-text editor speak ${language.culture} | `admin-languages` | Magazine, Shop |
| `admin-languages.write` | two tabs in different languages each save to their own variant | `admin-languages.write` | Magazine |
| `admin-languages.write` | a dimmed row is translated and goes live from the French list | `admin-languages.write` | Magazine |
| `admin` | /wadmin/faqs lists all seven FAQs; only the draft offers Publish | `admin` | Shop, Magazine |
| `admin` | /wadmin/pages lists every seeded page plus the default Home and Dashboard | `admin` | Shop, Magazine |
| `admin` | /wadmin/articlelists lists Test Articles, which lists both articles | `admin` | Shop, Magazine |
| `admin` | the faq-test draft preview reads drafts for that request only | `admin` | Shop, Magazine |
| `api-tokens.write` | a token works on the sites chosen for it, which can be changed | `api-tokens.write` | Magazine, Shop |
| `api-tokens.write` | an admin changes the sites of a token | `api-tokens.write` | Magazine, Shop |
| `articles` | emits the seeded meta description | `articles` | Magazine |
| `articles` | lists the articles newest first with dates, summaries and detail links | `articles` | Magazine |
| `articles` | a list link navigates to the article detail | `articles` | Magazine |
| `articles` | renders ${article.slug} with date, author and HTML body | `articles` | Magazine |
| `articles` | an unknown slug renders the not-found notice | `articles` | Magazine |
| `articles` | a slug failing the inline regex constraint is a 404 | `articles` | Magazine |
| `auth.setup` | log in as the seeded admin | `auth.setup` | every admin host |
| `code-test` | /code-test renders the index | `lab-routes` | Campaign |
| `code-test` | a literal route | `lab-routes` | Campaign |
| `code-test` | a {name} parameter | `lab-routes` | Campaign |
| `code-test` | an {id:int} parameter | `lab-routes` | Campaign |
| `code-test` | an {id:int} parameter rejects a non-integer | `lab-routes` | Campaign |
| `code-test` | an optional {query?} parameter, absent and present | `lab-routes` | Campaign |
| `code-test` | an {id:guid} parameter | `lab-routes` | Campaign |
| `code-test` | an {id:guid} parameter rejects a non-guid | `lab-routes` | Campaign |
| `code-test` | a parameter inside a segment (page-{slug}) | `lab-routes` | Campaign |
| `code-test` | a {**path} catch-all captures slashes | `lab-routes` | Campaign |
| `code-test` | two routes on one controller (multi/a, multi/b) | `lab-routes` | Campaign |
| `code-test` | an explicit Action name | `lab-routes` | Campaign |
| `code-test` | a regex constraint accepts a match and rejects a miss | `lab-routes` | Campaign |
| `configured` | echoes every seeded configuration value | `lab-fields` | Campaign |
| `configured` | the @seed: FeaturedFaqId resolves to the same FAQ node as the /faq-test list | `lab-fields` | Campaign |
| `configured` | renders the heading with its icon, the intro and the rich-text body | `lab-fields` | Campaign |
| `consent` | the banner is shown and no gated script or embed loads before consent, also on a cached page | `consent` | Shop |
| `consent` | accepting a category loads its script, rejecting withdraws it and deletes its cookies | `consent` | Shop |
| `consent` | rejecting loads nothing and the choice holds across a reload | `consent` | Shop |
| `content-api.write` | the same work through REST and through MCP gives the same item | `content-api.write` | Magazine, Shop |
| `content-api.write` | a page takes children, which move; the widgets of a zone take an order | `content-api.write` | Magazine, Shop |
| `content-api.write` | a write without a culture changes the default language, whatever the admin's language cookie says | `content-api.write` | Magazine, Shop |
| `content-api.write` | a limited user sees and counts only what they may view, by token and by cookie | `content-api.write` | Magazine, Shop |
| `content-api.write` | a rule on one zone lets a user add widgets there and nowhere else, by REST and by MCP | `content-api.write` | Magazine, Shop |
| `content-api.write` | a limited token sent with an admin's cookie keeps the token's limits | `content-api.write` | Magazine, Shop |
| `content-api.write` | a cookie write needs the antiforgery header, and no sign-in is a 401 rather than a redirect | `content-api.write` | Magazine, Shop |
| `content-api.write` | tokens are refused while the switch is off, on another site and on a public name | `content-api.write` | Magazine, Shop |
| `content-api.write` | the second of two edits with the same If-Match is a 412 | `content-api.write` | Magazine, Shop |
| `content-api.write` | an open editor is told that the change came through the API | `content-api.write` | Magazine, Shop |
| `content-api.write` | the OpenAPI document needs the same rights and lists every endpoint | `content-api.write` | Magazine, Shop |
| `content-delivery.write` | returns published content, and never the admin's or an internal type | `content-delivery.write` | all but Magazine |
| `content-delivery.write` | shows a publish, and never a draft, a binned item or an unpublished edit | `content-delivery.write` | all but Magazine |
| `content-delivery.write` | never returns the fields that are kept out | `content-delivery.write` | all but Magazine |
| `content-delivery.write` | each allowed origin gets its own header on a cached answer, and an unlisted one none | `content-delivery.write` | all but Magazine |
| `content-delivery.write` | ${path} holds the zones and widgets the site renders | `content-delivery.write` | all but Magazine |
| `content-delivery.write` | a widget, or a whole zone, that Everyone is denied View on is left out without a publish | `content-delivery.write` | all but Magazine |
| `content-delivery.write` | no admin page is returned by any endpoint, though each is a published page | `content-delivery.write` | all but Magazine |
| `content-delivery.write` | a signed-in admin gets the visitor's answer | `content-delivery.write` | all but Magazine |
| `content-delivery.write` | on the ${host.name} host the language comes from the path or the query, with its fallback, and an unknown one is refused | `content-delivery.write` | all but Magazine |
| `faq-routes` | resolves the FAQ named by the URL slug | `help-routes` | Shop |
| `faq-routes` | the List-mode Faq yields on a widget route; FaqCount and FaqTopic still render | `help-routes` | Shop |
| `faq-routes` | the sanitized Refunds answer renders without script or handlers | `help-routes` | Shop |
| `faq-routes` | an unresolvable slug (${slug}) falls back to the configured FAQ | `help-routes` | Shop |
| `faq-routes` | a slug failing the inline regex constraint is a 404 | `help-routes` | Shop |
| `faq-routes` | topics/general page 1 shows two of the four general FAQs | `help-routes` | Shop |
| `faq-routes` | topics/general pages 1 and 2 together list exactly the general FAQs | `help-routes` | Shop |
| `faq-routes` | each listed FAQ links to its slug anchor and carries its rating | `help-routes` | Shop |
| `faq-routes` | topics/billing matches the two billing FAQs | `help-routes` | Shop |
| `faq-routes` | a page past the end renders the empty message | `help-routes` | Shop |
| `faq-routes` | a non-integer page number fails the :int constraint (404) | `help-routes` | Shop |
| `faq-routes` | the configured Single FAQ still renders on topic routes; the list yields | `help-routes` | Shop |
| `faq-test` | emits the seeded meta description from the page config | `help` | Shop |
| `faq-test` | renders the Main zone items in seeded order | `help` | Shop |
| `faq-test` | FaqCount counts only the six published FAQs | `help` | Shop |
| `faq-test` | the List-mode Faq renders list.Accordion with its seeded configuration | `help` | Shop |
| `faq-test` | the accordion lists the first five FAQs by title with their ratings | `help` | Shop |
| `faq-test` | answers render as sanitized HTML, not escaped markup | `help` | Shop |
| `faq-test` | the Refunds XSS probe is sanitized: no script, no event handler, no dialog | `help` | Shop |
| `faq-test` | the Single-mode Faq falls back to its configured FAQ on the plain page | `help` | Shop |
| `faq-test` | FaqTopic renders its empty state when no topic is in the URL | `help` | Shop |
| `faq-test` | the unpublished draft FAQ never renders | `help` | Shop |
| `first-party-assets` | signed-out Identity pages | `first-party-assets` | Magazine, Corporate |
| `first-party-assets` | account pages | `first-party-assets` | Magazine, Corporate |
| `first-party-assets` | admin screens | `first-party-assets` | Magazine, Corporate |
| `isolated-host.write` | serves its tenant, and is ready | `isolated-host.write` | Corporate, Campaign |
| `isolated-host.write` | has no ${path} | `isolated-host.write` | Corporate, Campaign |
| `isolated-host.write` | serves no other tenant, whatever the host name | `isolated-host.write` | Corporate, Campaign |
| `isolated-host.write` | shows a publish made on the admin host within a poll | `isolated-host.write` | Corporate, Campaign |
| `isolated-host.write` | follows a setting and a host name of its site within a poll | `isolated-host.write` | Corporate, Campaign |
| `kernel-host` | seeds Home and serves it as a whole page | `kernel-host` | kernel host |
| `kernel-host` | has no ${path} | `kernel-host` | kernel host |
| `kernel-host` | has no MCP endpoint | `kernel-host` | kernel host |
| `layout` | ${url} renders the brand and the Footer layout zone | `navigation` | Campaign |
| `layout` | the navbar lists every seeded page and the named [CmsRoute] routes | `navigation` | Campaign |
| `layout` | every seeded page title appears in the navbar exactly once | `navigation` | Campaign |
| `layout` | the navbar omits admin, reserved and parameterized routes | `navigation` | Campaign |
| `layout` | the default Home page renders an empty main area | `navigation` | Campaign |
| `layouts` | a page that picks the Wide layout renders in it, with its Banner layout zone | `layouts` | Magazine, Campaign |
| `layouts` | a view that sets its own layout keeps it, whatever layout its page picks | `layouts` | Magazine, Campaign |
| `layouts` | pages that pick no layout render in the site default | `layouts` | Magazine, Campaign |
| `layouts` | the rendering-only host renders the same layouts | `layouts` | Magazine, Campaign |
| `layouts` | /wadmin/pagelayouts lists the seeded layouts and marks the site default | `layouts` | Magazine, Campaign |
| `layouts` | the layout editor shows the layout's own zones | `layouts` | Magazine, Campaign |
| `layouts` | a layout previews on its own, with its zones | `layouts` | Magazine, Campaign |
| `layouts` | a page's editor links to its layout: its own choice, else the site default | `layouts` | Magazine, Campaign |
| `layouts.write` | a layout zone edit is a draft until the layout publishes, then live on both hosts | `layouts.write` | Magazine |
| `layouts.write` | Discard changes returns the layout's zones to what is live | `layouts.write` | Magazine |
| `layouts.write` | a layout that is the site default, or that a page picks, can't be deleted | `layouts.write` | Magazine |
| `layouts.write` | a page's layout change is a draft until the page publishes | `layouts.write` | Magazine |
| `logs.write` | a tenant's log entry from the ${name} host shows on the tenant's site only | `logs.write` | Corporate, Magazine |
| `logs.write` | a log entry of the default tenant's sites stays in the main database | `logs.write` | Corporate, Magazine |
| `mcp` | a bad key is refused (fail closed) | `mcp` | Magazine |
| `mcp` | the tool surface includes the media list and relation-aware tools | `mcp` | Magazine |
| `mcp` | describe_content_type advertises the containment relations | `mcp` | Magazine |
| `mcp` | describe_content_type leaves plain types relation-free | `mcp` | Magazine |
| `media` | serves the seeded image bytes with immutable cache headers | `media` | Magazine |
| `media` | the file name segment is cosmetic: the hash alone addresses the blob | `media` | Magazine |
| `media` | a matching If-None-Match answers 304 | `media` | Magazine |
| `media` | an unknown hash is a 404 | `media` | Magazine |
| `minimal-host` | renders ${path} like the rendering host | `minimal-host` | Magazine, Shop |
| `minimal-host` | serves the images and styles its pages link | `minimal-host` | Magazine, Shop |
| `minimal-host` | has no ${path} | `minimal-host` | Magazine, Shop |
| `minimal-host` | has no MCP endpoint | `minimal-host` | Magazine, Shop |
| `page-editor` | the view picker offers the page type's views and keeps the stored one | `page-editor` | Campaign |
| `page-test` | renders the hub view with its title | `lab` | Campaign |
| `page-test` | the diagnostics show the Index view of a page with no stored view name | `lab` | Campaign |
| `page-test` | the seeded rich-text intro renders as HTML | `lab` | Campaign |
| `page-test` | the cards link to the other seeded page-type pages | `lab` | Campaign |
| `page-test` | the unseeded HubNotice zone renders nothing | `lab` | Campaign |
| `page-test` | resolves under its parent page URL with the Bare view | `lab` | Campaign |
| `page-test` | the Bare view renders no zone markup | `lab` | Campaign |
| `page-test` | the child page is not reachable at a top-level URL | `lab` | Campaign |
| `permissions.write` | each right on a page is given, and refused, on its own | `permissions.write` | Magazine |
| `permissions.write` | a page publish needs Publish on its widgets, and is refused whole | `permissions.write` | Magazine |
| `permissions.write` | an item's Permissions screen sets a rule's language, segment and state | `permissions.write` | Magazine |
| `permissions.write` | a widget's permissions are set from the page editor, live without a publish | `permissions.write` | Magazine |
| `permissions.write` | a zone's cog says who may add widgets to it | `permissions.write` | Magazine |
| `permissions.write` | the role matrix has a Delete column for widgets and page types | `permissions.write` | Magazine |
| `permissions.write` | a type that needs approval is published only once approved, by someone who may | `permissions.write` | Magazine |
| `permissions.write` | the MCP schema, registry, media and editor tools answer an Admin | `permissions.write` | Magazine |
| `personal-data.write` | an Admin exports and purges a user; an Admin of another site only may not | `personal-data.write` | Magazine, Shop |
| `personal-data.write` | a user downloads their own data and erases their account, each with their password | `personal-data.write` | Magazine, Shop |
| `recycle-bin.exclusive` | Empty bin deletes every entry for good, a translation deleted before its page included | `recycle-bin.exclusive` | Magazine |
| `recycle-bin.write` | a page with child pages and widgets goes to the bin whole, and comes back as drafts | `recycle-bin.write` | Magazine, Shop |
| `recycle-bin.write` | a widget's own route goes with its page, and comes back once it is published again | `recycle-bin.write` | Magazine, Shop |
| `recycle-bin.write` | a slug taken while the page was in the bin gets a suffix | `recycle-bin.write` | Magazine, Shop |
| `recycle-bin.write` | a page whose parent is gone asks where to go | `recycle-bin.write` | Magazine, Shop |
| `recycle-bin.write` | a deleted translation is an entry of its own and comes back into its page | `recycle-bin.write` | Magazine, Shop |
| `recycle-bin.write` | a purge deletes the entry for good | `recycle-bin.write` | Magazine, Shop |
| `recycle-bin.write` | an Editor may restore but not purge what someone else created, and cannot empty the bin | `recycle-bin.write` | Magazine, Shop |
| `recycle-bin.write` | each site has its own bin | `recycle-bin.write` | Magazine, Shop |
| `redaction.write` | redacts a page, its history, its route and its cached copy, and a later publish keeps it so | `redaction.write` | Magazine |
| `relations` | the Test Articles list edit screen lists both articles and preselects itself on New | `relations` | Magazine, Shop |
| `relations` | New Article from the panel opens the form with the list preselected | `relations` | Magazine, Shop |
| `relations` | /wadmin/faqtopics lists both seeded topics with their FAQ counts | `relations` | Magazine, Shop |
| `relations` | a topic edit screen lists its FAQs in the children panel | `relations` | Magazine, Shop |
| `relations` | /wadmin/faqs shows each FAQ's topic; the draft FAQ has none | `relations` | Magazine, Shop |
| `relations` | the FAQ form renders the topic as a relation picker | `relations` | Magazine, Shop |
| `relations.write` | reference modal: New Article List from the Article form, validation inside the modal, then picked | `relations.write` | Magazine |
| `relations.write` | modal publish: a New list created through the picker modal goes live, not stranded as a draft | `relations.write` | Magazine |
| `relations.write` | routes: a modal-added Explicit route, a parent rename rewriting the child URL, a move, and a subtree delete | `relations.write` | Magazine |
| `security` | ${url} sends the default security headers | `security` | all |
| `security` | ${url} renders no zone-editor affordances | `security` | all |
| `security` | /wadmin redirects to the Identity login page | `security` | all |
| `security` | a draft preview URL is a 404 without an Admin/Editor session | `security` | all |
| `security` | an unknown URL is a 404 | `security` | all |
| `site-access.write` | a role granted on a site counts there, one granted on the tenant on the tenant's sites | `site-access.write` | Magazine, Shop, Corporate |
| `site-access.write` | the draft preview answers an editor on the admin name only | `site-access.write` | Magazine, Shop, Corporate |
| `site-access.write` | account emails, the CSP and secrets follow the site's own settings | `site-access.write` | Magazine, Shop, Corporate |
| `sites` | each host name serves its own Home, on both hosts | `sites` | Magazine, Shop |
| `sites` | the same URL is another page on each site | `sites` | Magazine, Shop |
| `sites` | a site does not serve or link the other's pages | `sites` | Magazine, Shop |
| `sites` | an undeclared host name shows the default site, without the admin | `sites` | Magazine, Shop |
| `sites` | ${path} answers on the admin name only | `sites` | Magazine, Shop |
| `sites` | MCP lists only the content of the site it is called on | `sites` | Magazine, Shop |
| `tenant-cache.exclusive` | a publish evicts the cached pages of its own tenant only | `tenant-cache.exclusive` | Magazine, Corporate |
| `tenant-lifecycle.exclusive` | a tenant whose database fails takes only itself out, and comes back with another connection | `tenant-lifecycle.exclusive` | a temporary tenant, Business |
| `tenant-lifecycle.exclusive` | a disabled tenant is not served by an isolated host either, until it is on again | `tenant-lifecycle.exclusive` | a temporary tenant, Business |
| `tenants.write` | serves its own content, on both hosts | `tenants.write` | Corporate |
| `tenants.write` | is active, and its content is written to its own database only | `tenants.write` | Corporate |
| `tenants.write` | refuses to delete its site from the main host while the site has content | `tenants.write` | Corporate |
| `tenants.write` | keeps working after a rename and after its site changes | `tenants.write` | Corporate |
| `themes.exclusive` | public and admin themes change separately, the same theme can be both, and an uninstalled name is refused | `themes.exclusive` | all |
| `themes.exclusive` | a switch shows on the rendering-only host within its poll | `themes.exclusive` | all |
| `themes.exclusive` | the zone editor of a themed page shows the theme's edit views and variants inside an admin without a theme | `themes.exclusive` | all |
| `themes.exclusive` | the preview of a page below /wadmin that was never published uses the admin theme | `themes.exclusive` | all |
| `themes.exclusive` | an account can be made and signed in to with a public theme on | `themes.exclusive` | all |
| `themes` | the second site uses the worked public theme on the admin and rendering hosts; the main site does not | `themes` | all |
| `themes` | account pages follow the public theme on the admin host name | `themes` | all |
| `themes` | a host with Themes:Ignore=Public renders the same site without its theme | `themes` | all |
| `themes` | theme assets are served from the theme package | `themes` | all |
| `themes` | MCP list_themes reports the installed theme and the site using it | `themes` | all |
| `users.write` | the seeded Users and Roles pages, each linked from the admin navbar | `users.write` | Magazine |
| `users.write` | invite → accept → sign in; the link works once and the user shows as active | `users.write` | Magazine |
| `users.write` | role and status filters, and paging by offset | `users.write` | Magazine |
| `users.write` | edit profile and phone; an email change must be confirmed and notifies the old address | `users.write` | Magazine |
| `users.write` | roles: assign, granting Admin needs your password, custom role create / rename / delete | `users.write` | Magazine |
| `users.write` | send a password reset email; the link sets a new password | `users.write` | Magazine |
| `users.write` | a self-registered user gets the User role; resend confirmation, then confirm by hand | `users.write` | Magazine |
| `users.write` | lock refuses sign-in until unlocked; sign out everywhere | `users.write` | Magazine |
| `users.write` | delete (soft) → hidden → restore → delete → delete permanently frees the email | `users.write` | Magazine |
| `users.write` | safeguards: no self-lock or self-delete, and Admin stays on your own account | `users.write` | Magazine |
| `users.write` | an unknown user id shows a not-found notice; the user widgets are admin-only | `users.write` | Magazine |
| `users.write` | the Users and Roles pages are not available to a non-Admin | `users.write` | Magazine |
| `variants` | the French page variant serves French text and its French-only widget | `languages` | Magazine |
| `variants` | hreflang alternates name every enabled culture and x-default | `languages` | Magazine |
| `variants` | an untranslated page falls back to the default content | `languages` | Magazine |
| `variants` | a translated article renders in French, and an untranslated sibling falls back | `languages` | Magazine |
| `variants` | page history is kept per variant | `languages` | Magazine |
| `variants.write` | publishing the French variant leaves the default version live and untouched | `languages.write` | Magazine |
| `widget-inheritance.read` | a List widget in the drop zone lists all of the FAQ's topics, in order | `widget-inheritance` | Shop |
| `widget-inheritance.read` | a Single widget in the drop zone shows the first related topic | `widget-inheritance` | Shop |
| `widget-inheritance.read` | on the parent's own {slug} route the children follow the URL's FAQ | `widget-inheritance` | Shop |
| `widget-inheritance.read` | a child's own route still wins for that child | `widget-inheritance` | Shop |
| `widget-inheritance.write` | the parent FAQ's drop zone is edited inside the FAQ, not as unplaced content | `widget-inheritance.write` | Shop |
| `widget-inheritance.write` | a top-level widget offers no inherit toggle | `widget-inheritance.write` | Shop |
| `widget-inheritance.write` | a widget dropped into the zone starts out inheriting the FAQ's topics | `widget-inheritance.write` | Shop |
| `widget-inheritance.write` | a Single child can pick a specific related topic, and back to the first | `widget-inheritance.write` | Shop |
| `widget-inheritance.write` | switching to Select item and back round-trips the binding through a save | `widget-inheritance.write` | Shop |
| `zones-landing` | renders the Landing view without diagnostics or the note | `landing` | Campaign |
| `zones-landing` | LandingHero holds the hero block then the captioned image | `landing` | Campaign |
| `zones-landing` | the image actually loads in the browser | `landing` | Campaign |
| `zones-landing` | PageMain renders list.default with the first four FAQs by title and no answers | `landing` | Campaign |
| `zones-landing` | LandingCta holds FaqCount | `landing` | Campaign |
| `zones` | renders the TwoColumn view with the seeded heading and note | `showcase` | Campaign |
| `zones` | the page diagnostics reflect the published page and its route | `showcase` | Campaign |
| `zones` | PageHeader holds the header content block | `showcase` | Campaign |
| `zones` | PageMain holds a TwoColumnSidebar Layout with nested Main and Sidebar zones | `showcase` | Campaign |
| `zones` | the nested Sidebar Faq List renders list.Compact with the first three FAQs by title | `showcase` | Campaign |
| `zones` | PageAside holds FaqCount | `showcase` | Campaign |
| `zones` | the empty PageFooter zone renders no zone markup | `showcase` | Campaign |
| `zones` | page-scoped and nested zone names stay distinct in the DOM | `showcase` | Campaign |
