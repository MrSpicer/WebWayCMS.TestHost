# WebWayCMS.TestHost

The integration host for WebWayCMS: a small site that consumes the CMS the way a real host would and
exercises it end to end. It adds its own content types, widgets, form components, page types and
code routes. On boot it seeds a complete test site, which the [Playwright suite](#playwright-suite)
in `e2e/` checks. It lives as a submodule at `WebWayCMS.TestHost/` in the CMS repo and builds the CMS
libraries from source through a **project reference** to the metapackage (`../WebWayCMS/WebWayCMS.csproj`). `KernelHost/`
is a second host on `WebWayCMS.Kernel` alone, and `MinimalHost/` renders this same site on the fewest packages. No package
feed or packing step is needed.

## Quick start

Run these from the **CMS repo root**:

```bash
./scripts/StartIntegrationHost.sh          # tear down any existing stack + its DB volume, build, start, wait for 200
./scripts/StartIntegrationHost.sh -p       # (--persist) keep the existing DB volume
./scripts/StartIntegrationHost.sh -u       # (--update) rebuild + redeploy only web/rendering/minimal/isolated of a running stack
./scripts/TearDownIntegrationhost.sh       # stop + remove the stack and the DB volume (-p keeps the volume)
```

`StartIntegrationHost.sh` builds the image from the repo root (`Dockerfile`) and starts
`docker-compose.yml`. It polls all five hosts until they answer 200, then leaves the stack running and
prints the admin credentials. If anything fails it dumps the compose logs and tears the stack down.
By default every start is a **fresh database**. The seeded fixtures and the Playwright suite assume
one, so pass `-p` only when you deliberately want to keep existing data.
For a faster restart after a code change, `-u` (`--update`, implies `-p`) rebuilds the image and
recreates only the `web` container, then `rendering`, `minimal` and `isolated` once `web` is healthy; postgres, smtp4dev and the
data are left alone (it fails if the stack is not running, and an unchanged image recreates nothing).

## Hosts and ports

All compose values are hardcoded; this is a throwaway test stack.

| Service | URL / port | What it is |
|---|---|---|
| `web` | `http://localhost:45847` | Full / admin mode (`AddWebWayCms` + `UseWebWayCms`): admin UI at `/wadmin`, JSON content seeding, MCP at `/mcp`, the content APIs at `/api/content` and `/content-api` |
| `rendering` | `http://localhost:45854` | Rendering-only mode (`WEBWAYCMS_DEPLOYMENT_MODE=rendering` → `AddWebWayCmsRendering` + `UseWebWayCmsRendering`), on the **same database**: no admin, no MCP. It sees the admin host's publishes through the shared cache-generation stamp, within one poll interval (5 s) |
| `minimal` | `http://localhost:45856` | `MinimalHost/`: this site, rendering-only, on the **same database**, built on `WebWayCMS.Kernel` plus the modules its pages use (`Articles`, `ContentBlocks`, `Media`). No accounts, admin or MCP server assembly is in its image. It compiles this project's public sources (registrations shared through `SiteHostSetup`), and prepares no database (`Tenancy__Provision=false`), which `web` does |
| `isolated` | `http://tenant.localhost:45857` | The second tenant alone (`Tenancy__Mode=Isolated`): a rendering-only host that is given the database `second-tenant` and nothing else, neither the main database nor its certificate. Any other host name shows the same site, since it knows no other |
| `kernel` | `http://localhost:45855` | `KernelHost/`: `WebWayCMS.Kernel` alone, on its own database `kernel-host` on the same server. No accounts, admin or MCP assembly is in its image; it creates its tables and serves the seeded Home page |
| `db` | `localhost:16196` → 5432 | `postgres:18-alpine`, database/user/password `integration-host`, volume `integration-host_pgdata`. On a fresh volume it also creates the database and user `second-tenant`; that user can't open the main database |
| `smtp4dev` | `http://localhost:45852` (UI + REST API), SMTP `localhost:45853` | Mail catcher, see [Email](#email) |

All hosts run as `Production`, with `PublicUrl__BaseUrl` set to their own URL. Their healthcheck is
`/healthz/ready`. `rendering`, `minimal` and `isolated` start only after `web` is healthy, so no two hosts run EF migrations
against the database at the same time. `web` and `rendering` raise the Identity rate limit to 100 requests per minute
(`AuthRateLimiting__PermitLimit`; the CMS default is 5) so the e2e account flows fit.

`certs/key-ring.pfx` (password `integration-host`) is a throwaway certificate that encrypts the Data Protection keys. The CMS
requires one outside Development as soon as there is a second tenant, so `web`, `rendering` and `minimal` all get it. Never use it
for a real host.

The delivery API (`/content-api`) is on for `web`, `rendering` and `isolated`, for pages of `https://one.example` and
`https://two.example`. The management API (`/api/content`) takes the same tokens as MCP. This host keeps its `segments` type and a FAQ's
helpfulness rating out of the delivery API, as an example of each opt-out.

A volume from before the `second-tenant` user existed (kept with `-p`) leaves that tenant unavailable. Start fresh once.

## Accounts, MCP and CKEditor

- **Seeded admin:** `admin@example.com` / `XKX%aeOtKcte7jBcHn` (`AdminUser__*` in compose, `AdminUser` in
  `appsettings.json`). Log in at `http://localhost:45847/Identity/Account/Login`.
- **MCP** is enabled at `/mcp` on the admin host. A throwaway personal access token for the seeded admin
  is seeded at boot (`Mcp__SeedTokens__0__*`). Seed tokens are Development-only unless a host opts in, so
  the Production-mode compose sets `Mcp__AllowSeedTokensOutsideDevelopment`. To connect Claude Code:

  ```json
  { "mcpServers": { "webwaycms-testhost": { "type": "http", "url": "http://localhost:45847/mcp",
    "headers": { "Authorization": "Bearer 9d7437edbe9cd29b4b71f53a51b66378bc3b1808355a7e47" } } } }
  ```

- **CKEditor license key:** the only value compose takes from the environment. `StartIntegrationHost.sh`
  (and `Scripts/DockerRun.sh`) use `CKEDITOR_LICENSE_KEY`, else the host's user secret:

  ```bash
  dotnet user-secrets set "CKEditor:LicenseKey" "<key>" --project WebWayCMS.TestHost/Integration-Host.csproj
  ```

  A real key must not be committed. Without a key, rich-text fields stay plain textareas.

## Email

The compose stack runs [smtp4dev](https://github.com/rnwood/smtp4dev) (`rnwood/smtp4dev:3.15.0`), a
mail catcher. Every email the CMS sends (invitation, confirmation, resend, password reset, email-change
notices) is captured, and nothing is delivered. Browse it at **`http://localhost:45852`**. Its REST API
under `/api` is what the Playwright account and user specs read. Both hosts point `Smtp:*` at it
(`smtp4dev:25`, no TLS, from `noreply@integration-host.test`). `appsettings.json` points a host run
outside Docker at the published SMTP port `localhost:45853`. Messages live in memory and reset with the
stack.

## Local development without Docker

Run these from **this folder** (`WebWayCMS.TestHost/`). The scripts live in `Scripts/` (capital S), and
each `.sh` has a `.ps1` twin:

| Script | What it does |
|---|---|
| `Scripts/SetupLocalPostgresDBContainer.sh` | Creates a standalone `postgres:18-alpine` container (`integration-host-db`). It prompts for name/user/password/port, with defaults that match `appsettings.json` (`integration-host` on `16196`) |
| `Scripts/HotReloadRun.sh` | `dotnet watch run` with `ASPNETCORE_ENVIRONMENT=Development` (Razor runtime compilation on). Listens on the launch profile URL, `http://localhost:5085` |
| `Scripts/DockerBuild.sh` | Builds the image alone (`integration-host-webwaycms-example`) from the repo-root context |
| `Scripts/DockerRun.sh` | Plain `docker compose up`, with the CKEditor key taken from user secrets. Unlike `StartIntegrationHost.sh` it does not tear down, poll or fail fast |

If the scripts lost their executable bit, run `chmod +x Scripts/*.sh`. A local run uses `appsettings.json`:
DB `localhost:16196`, SMTP `localhost:45853`, MCP enabled, and the same seed token. Run smtp4dev
separately if you want to see the mail.

## What the host extends

All of this lives in this project, with no CMS source changes (`Program.cs`):

- **Content types with their own EF tables:** `faqs` (`FaqDTO`), `faqtopics` (`FaqTopicDTO`) and the worked-example
  segment type `segments` (`SegmentDTO`), registered by
  `AddContentType`. The schema is in the host migrations context `MySiteMigrationsDbContext`
  (`Migrations/…_AddFaqs`, history table `__EFMigrationsHistory_MySite`), which is migrated after the CMS's.
  `FaqModel`/`FaqTopicModel` write them (both modes) and `FaqAdminHandler`/`FaqTopicAdminHandler` are their
  admin screens (admin mode only), with custom index/upsert views in
  `Views/AdminFaq/`; `SegmentModel`/`Views/AdminSegment/` is the segment axis's own CRUD. Its migration is
  `Migrations/…_AddSegments`.
- **Relations:** an FAQ sits under a topic by one containment (`FaqUpsertViewModel.FaqTopicId`) and also
  references several topics (`TopicIds`, `Detach` on delete). There are no FK columns.
- **Widgets:** `Faq`, `FaqCount` and `FaqTopic`, with the two routable ones registered as
  `IRoutableViewComponent` (both modes). See [Test widgets](#test-widgets).
- **Form components:** `StarRating` and `IconPicker`. See [Host form components](#host-form-components).
- **Content variants / the paid-module seam:** the seed's `site` block enables `en-us` (default) and `fr-ca`;
  `contentseed/fr.json` translates the FAQ Test page (published) plus a `RichText` widget that exists only in French, and
  translates the first article. `SegmentVariantResolver` (a cookie-selected `ww_segment`) replaces the free culture-only
  resolver, and `SegmentAdminVariantAxis` adds the segment axis beside the language axis in the admin variant switcher.
  `/_diag/segment?value=<segments node id>` selects one for the browser (omit `value` to clear).
- **Log probe:** `/_diag/log?id=<guid>` logs one warning on the site it is called on, to see which database keeps it.
- **Page types:** `PageTestHub`, `ZoneShowcasePage` and `ConfiguredPage`. See [Page controller types](#page-controller-types).
- **Code routes:** `CodeTestController`'s `[CmsRoute]` attributes under `/code-test`: literals,
  `{name}`, `{id:int}`, `{query?}`, `{id:guid}`, `page-{slug}`, `{**path}`, a regex constraint, a custom action,
  and nav-named entries.
- **Page layouts:** a second layout file, `Views/Shared/_LayoutWide.cshtml` (`data-testid="layout-wide"`, a
  `Banner` layout zone), is the **Wide** page layout (`contentseed/layouts.json`). `/layout-test` picks it;
  `/layout-own` picks it too, but its view (`ZoneShowcasePage/OwnLayout`) sets `Layout = "_Layout"` itself, which wins.
- **View overrides:** the public site is **Bootstrap**. `Views/Shared/_Layout.cshtml` defines the layout,
  with a `RouteNavigation` navbar and the `Footer` layout zone (owned by the CMS seed's **Default** page layout, the
  site default). The host shadows the CMS's
  `RouteNavigation/view.default` and every `Layout/view.*` with Bootstrap versions (host views outrank
  the RCL). The admin navbar is unaffected, because it renders `admin.Navbar`.

**`GET /_diag/extensibility`** (admin host; the rendering host has no admin handler registry, so `handler_in_registry` fails there) runs 10 checks that the wiring works, and should report 10/10:
`faq_entity_in_model`, `faq_table_exists`, `migration_histories` (AddFaqs only in the host history),
`content_store_registered`, `handler_in_registry`, `mapper_works`, `widget_seeded` (`Faq` supports list,
`FaqCount` doesn't), `routable_widgets_registered`, `route_seeded` (`/code-test`) and `form_components_seeded`.

## Seeded fixtures

A fresh boot of the admin host seeds the whole test site through the JSON content seeder, so nothing
has to be created by hand in `/wadmin` before anything can be asserted. The fixtures span both source
providers:

| File | Provider | Contents |
|---|---|---|
| `Fixtures/faqs.contentseed.json` | embedded resource (`.contentseed.json` suffix) | 2 `faqtopics` + 7 `faqs` items |
| `contentseed/pages.json` | disk folder (`ContentSeed:Path` defaults to `contentseed`) | the site (`site` block: id `517e0000-…-000000000001`, host names `localhost` and `127.0.0.1`, cultures `en-us` (default) + `fr-ca`, `defaultPageLayout` = the CMS's Default layout) and 10 `pages` items |
| `contentseed/second-site.json` | disk folder | a second site in the same database: host names `second.localhost` (`Public`) and `admin.second.localhost` (`Admin`), a `/faq-test` of its own, `/second-only`, and a welcome text on its Home |
| `contentseed/second-tenant.json` | disk folder | a second tenant with its own database, `second-tenant` on the same server (`ConnectionStrings:SecondTenant`), and its site: host name `tenant.localhost`, a page at `/faq-test` and text on Home (`e2e/tests/tenants.write.spec.ts`) |
| `contentseed/content.json` | disk folder | 4 `contentblocks`, 1 `images` (`@media:media/test-pattern.png`), 1 `articlelists` + 2 `articles` |
| `contentseed/zones.json` | disk folder | zone items (`zone` locators) filling every page's zones and the Default layout's `Footer`, see below |
| `contentseed/layouts.json` | disk folder | the **Wide** `pagelayouts` item (`_LayoutWide`) and a `RichText` "Seeded wide banner" in its `Banner` zone |
| `contentseed/fr.json` | disk folder | `culture: fr-ca` variant items: the FAQ Test page translation, a French-only `RichText` widget, and a translated article |
| `contentseed/segments.json` | disk folder | 2 `segments` items (the worked-example segment axis) |

The CMS's own pages (Home `/`, the `/wadmin` Dashboard, `/wadmin/users`, `/wadmin/roles`) come from the
CMS's seed file, not these.

Seed-id ranges: `11111111-…` FAQs, `22222222-…` pages, `33333333-…` other content, `44444444-…` zone items,
`55555555-…` FAQ topics, `77777777-…` page layouts, `88888888-…` segments, `a1a1a1a1-…` French variant items, `99999999-…` the second site, `bbbbbbbb-…` the second tenant.

Because the second site sets its host names' kinds, the stack serves `/wadmin`, the account pages and MCP only on
declared names that are not `Public`: `localhost`, `127.0.0.1`, `admin.second.localhost` and `tenant.localhost`. Any other name shows the
default site without them. Reach the second site with `curl -H 'Host: second.localhost' http://localhost:45847/`, or in a
browser at `http://second.localhost:45847/`.

FAQ topics `general` and `billing` (both published) are the host's `faqtopics` content type. Each FAQ
names its topic with `"faqTopicId": "@seed:5555…"`, a containment relation
(`[ContentRelation("faqtopics", Kind = Containment)]` on `FaqUpsertViewModel.FaqTopicId`). As a result, a
topic's edit screen lists its FAQs, unpublishing the topic hides them, and deleting it deletes them.
FAQs also carry a many **Topics** reference (`TopicIds`): `general-account-page` is about General and
Billing, `billing-update-card` about Billing and General, and every other published FAQ about just its
own topic.

FAQ slugs:

| Slug | Topic | Rating | Published |
|---|---|---|---|
| `general-reset-password` | `general` | 5 | yes |
| `general-account-page` | `general` | 4 | yes |
| `general-contact-support` | `general` | 3 | yes |
| `general-support-hours` | `general` | 2 | yes |
| `billing-update-card` | `billing` | 1 | yes |
| `billing-refunds` | `billing` (sanitization probe) | 0 | yes |
| `draft-unpublished` | (no topic) | 5 | no |

`FaqCount` renders **6**. `FaqTopic` on `general` lists that topic's **4** FAQs (page size 2, so two full
pages), and on `billing` it matches **2**. The ratings are all distinct, so `data-faq-rating` assertions
pin the right row.

Page slugs: `faq-test`, `page-test` (+ its child `page-test/nested`), `zones`, `zones-landing`,
`configured`, `articles-test`, `inherit`.

Seeded zone content. Every page is published with its zones, so nothing is pending:

| Page / zone | Items, in order |
|---|---|
| `/faq-test` `Main` | `FaqCount`; `Faq` **List** (`list.Accordion`, heading "Seeded FAQ List", featured `general-reset-password`, `data-cfg-testmarker="faq-test-list"`); `Faq` **Single** (configured `general-account-page`, owns `/faq-test/{slug}`); `FaqTopic` (page size 2) |
| Default layout `Footer` | `FaqCount` (on every page rendered in `_Layout`) |
| Wide layout `Banner` | `RichText` "Seeded wide banner" (on `/layout-test`) |
| `/zones` `PageHeader` | `ContentBlock` "Showcase Header Block" |
| `/zones` `PageMain` | `Layout` `TwoColumnSidebar` → nested `Main`: `ContentBlock` "Layout Main Block"; nested `Sidebar`: `Faq` **List** (`list.Compact`, "Sidebar FAQs") |
| `/zones` `PageAside` | `FaqCount` |
| `/zones-landing` `LandingHero` | `ContentBlock` "Landing Hero Block"; `Image` (the test pattern, with caption) |
| `/zones-landing` `PageMain` | `Faq` **List** (`list.default`, "Landing FAQs") |
| `/zones-landing` `LandingCta` | `FaqCount` |
| `/inherit` `Main` | `Faq` **Single** (`view.WithRelated` / `edit.WithRelated`, configured `general-account-page`, Topics General and Billing, owns `/inherit/{slug}`) → its `Related` drop zone: `FaqTopic` **List** with `TopicIds@inherit = { faqs, TopicIds }` (all the FAQ's topics); `FaqTopic` **Single** with `TopicId@inherit = { faqs, TopicIds }` (the first topic's FAQs; owns `/inherit/topics/{topic}`) |
| `/articles-test` `Main` | `Article` **List** (the "Test Articles" list, newest first), which owns `/articles-test/{slug}` (`first-seeded-article`, `second-seeded-article`) |

The seed `id` in each file is a **stable key, not a node id**. The ledger maps it to a CMS-generated
`ContentNode.Id`, so Playwright keys off **slugs**, not seed guids. Cross-item references (e.g.
`ConfiguredPage.FeaturedFaqId` → `general-reset-password`, and the `nested` page's `parentNodeId` →
`page-test`) use `@seed:{guid}` tokens resolved through the ledger.

`/inherit` is the widget inheritance example (see the CMS's `docs/widget-system.md` → Widget Context and
Inherited Fields). Widgets dropped into the FAQ widget's `Related` drop zone show that FAQ's topics. The
parent needs only the two views that contain the zone. The children are ordinary `FaqTopic` widgets whose
topic pickers are bound to "FAQ › Topics". The children follow different FAQs depending on the URL:

- On `/inherit` they follow the configured FAQ (General, Billing).
- On `/inherit/billing-update-card` they follow the URL's FAQ (Billing, General). The FAQ is inferred
  from the parent's view model, with no parent code.
- On `/inherit/topics/billing` the Single child's own route wins for that child.

A widget added to the zone in the editor starts out inheriting (List: all topics; Single: the first,
with an Item choice).

Seeding is **idempotent**. An admin edit to a seeded item survives reboots, and changing a fixture file
re-applies it as a new version on the same node. To build the site by hand instead, disable seeding with
`WEBWAYCMS_SKIP_CONTENTSEED=true` (or `ContentSeed:Enabled=false`) and visit a page once so its lazily
created zones exist.

## Test widgets

Three host-owned content-zone widgets exercise the widget system end to end. Each also renders a
stable, assertable empty state for a hand-built zone.

| Widget | Type | Category | What it covers |
|---|---|---|---|
| `Faq` | routing (1 route), `SupportsList` | `FAQ Test` | Single/List display modes with per-mode configurators. **Single**: `{slug:regex(^[a-z0-9-]+$)}` route, slug → `GetBySlugAsync`, configured-FAQ fallback, views `view.default`/`view.Card`/`view.WithRelated` (+ `edit.WithRelated` with a `Related` drop zone). **List**: owns no route; full config matrix (one property per `EditorType`), `[ContentRelation("faqs")]` pickers (`FaqId`, `FeaturedFaqId`; stored as `config.*` relations, `Detach`), `ListViewName` over `list.default`/`list.Accordion`/`list.Compact`, plus a `HeadingIcon` on the host `IconPicker` |
| `FaqCount` | non-routing | `FAQ Test` | The zero-config path (`HasConfiguration == false`, the modal renders no fields) |
| `FaqTopic` | routing (2 routes, Single only), `SupportsList` | `FAQ Test Routing` | **Single**: `topics/{topic}` + `topics/{topic}/page/{pageNumber:int}` (multi-route, literal segments, inline `int` constraint). `{topic}` is a `faqtopics` slug, else the `TopicId` picker, and the widget lists that topic's FAQs through the containment. Views `view.default`/`view.Table`. **List**: the topics in its `TopicIds` picker (`list.default`), no routes |

Zones exercised: `Main` (page-scoped, `GenericPage`), the `Layout` widget's nested `Main` + `Sidebar`, the
`Footer` and `Banner` layout zones (`_Layout.cshtml`, `_LayoutWide.cshtml`), the `ZoneShowcasePage` slots, and a widget-owned drop zone
(`Faq` `Related`).

**Assertion surfaces:**

- `data-testid="faq-list"`, with:
  - `data-view` and `data-faq-count`
  - a `data-testid="faq-list-empty"` empty state
  - one `data-cfg-{property}` per config value. Dates are emitted as `yyyy-MM-dd` / `yyyy-MM-ddTHH:mm`
    via `FormValueFormatter`, matching what the form submitted.
- `data-testid="faq-count"`, with `data-count`.
- `data-testid="faq-detail"`, with `data-slug` and `data-source="route|config|missing"`. The slug is
  read only on this item's own `{slug}` route, so on the plain page the widget renders nothing unless
  a fallback FAQ is configured.
- `data-testid="faq-topic"`, with `data-topic`, `data-page`, `data-page-size` (the effective size) and
  `data-match-count`.

Every element that represents one FAQ also carries `data-faq-rating`, the host `HelpfulnessRating`
column edited through the `StarRating` form component. It is the public-side proof that a
*content-type* field round-tripped through a custom form component.

FAQ answers are rich text, sanitized on save. Every Faq view renders them with `@Html.Raw`, and the
seeded `billing-refunds` answer is the probe that its `<script>` and `onclick` are gone.

### Manual checks (admin host, fresh DB)

1. `/_diag/extensibility`: 10/10.
2. `/wadmin/widgets`: the three widgets in categories `FAQ Test` / `FAQ Test Routing`, in `Order`, with icons.
   Deactivating `FaqCount` removes it from the add-widget picker, and existing placements keep rendering.
3. `/wadmin/faqs`: seven FAQs, six published plus the `draft-unpublished` draft.
4. Pages → **FAQ Test** → **Edit zones** (`/wadmin/contentzones/page/{id}`):
   - Add **FaqCount**. Its modal shows no fields.
   - Add **FAQ** with the **List** toggle. The *Featured FAQ* picker fills from `/wadmin/faqs/api/list`.
   - Change each *List View* in turn. The render changes each time.
   - *Heading Icon* is a `<select>` with a server-rendered preview.
   - Every value survives a re-open. Flipping Single/List swaps the fields and keeps values typed in
     either mode.
   - The cog dialog's *Display Mode* appears only for `FAQ` and `FaqTopic`, not for `FaqCount`.
5. Publish the page. `/wadmin/routes` then shows the widget routes under the page route:
   `/faq-test/{slug:regex(^[a-z0-9-]+$)}` (the **Single** `FAQ` only), `/faq-test/topics/{topic}` and
   `/faq-test/topics/{topic}/page/{pageNumber:int}`.
6. Check these public URLs:
   - `/faq-test`, `/faq-test/<slug>`, `/faq-test/topics/general` and `/faq-test/topics/general/page/2` render.
   - `/faq-test/topics/general/page/abc` and `/faq-test/Not_A_Slug` return 404.
   - `/faq-test/nope` falls back to the configured FAQ (`data-source="config"`).
7. Remove the `FaqTopic` item and publish. Its two route rows go and the URLs return 404. Restore it from
   its history (or re-add it) and publish again, and they come back. Widget routes on a page change only
   at publish.
8. Read context: the unpublished FAQ is absent from `/faq-test` but present in the page's draft preview
   (`/_preview/{pageNodeId}`). Reopening `/faq-test` afterwards still shows only published FAQs, because
   drafts are read per request.

## Host form components

Two `[CMSFormComponent]` ViewComponents (`ViewComponents/Forms/`) exercise the host form-component seam.
The form-component seeder registers them automatically, because the host calls
`cms.AddApplicationAssembly(typeof(FaqDTO).Assembly)`. Fields pick them by name
(`[FormProperty(FormComponent = "…")]`), not by `EditorType`. Each one ships only `adminwrite.default` /
`adminread.default` views.

| Component | Used by | Binding | Shape |
|---|---|---|---|
| `FormStarRating` (registry name `StarRating`) | `faqs` upsert form, field `HelpfulnessRating` (`int`, 0–5) | Model-bound | Six radios sharing one `name` |
| `FormIconPicker` (registry name `IconPicker`) | `Faq` widget config and `ConfiguredPage` page config, field `HeadingIcon` (`string?`) | Model- or JSON-bound | One `<select>` + a server-rendered `<i class="…">` preview |

The split is deliberate. `form-components.js` serializes every `[data-prop]` element in a JSON-bound
(widget/page) configuration sub-form, and a malformed shape makes deserialization drop the *entire*
saved configuration. A control that emits several inputs sharing one `name` (a radio group, like
`StarRating`) is therefore safe only on a **model-bound** form. `IconPicker` emits exactly one
`data-prop` element, so it works in both. Both components render static HTML only (no JavaScript, no CSP
changes). `IconPicker`'s preview reflects the last saved value and does not update live as the `<select>`
changes.

## Page controller types

Three host-owned `[PageController]` page types exercise the editor-managed page pipeline:

page-type seeding → the page form's type and View Name pickers → `ConfigurationJson` round-trip →
publish → `CMSRouteTransformer` dispatch → `CMS:PageData`/`CMS:PageConfig` → per-page view → page-scoped
zones

The page-type seeder discovers them from the host's entry assembly, so no `Program.cs` change or DI
registration is needed.

| Page type | Views | Seeded page | What it covers |
|---|---|---|---|
| `PageTestHub` | `Index` | `page-test` | Index of the suite: `_PageDiagnostics`, a rich-text intro, a `HubNotice` zone |
| `ZoneShowcasePage` | `Index`, `TwoColumn`, `Landing`, `Bare`, `OwnLayout` | `zones` (`TwoColumn`), `zones-landing` (`Landing`), `page-test/nested` (`Bare`), `layout-own` (`OwnLayout`) | Several views over one page type; page-scoped and nested zones; view-switch persistence; a zero-zone view; a view that sets its own layout |
| `ConfiguredPage` | `Index` | `configured` | One config field per `EditorType` plus `HeadingIcon` on the host `IconPicker`, echoed as `data-cfg-*` attributes to prove the `ConfigurationJson` → `CMS:PageConfig` round-trip |

`ZoneShowcasePage` slot names carry a `Page*` prefix (`PageHeader`, `PageMain`, `PageAside`, `PageFooter`)
on purpose. The `Layout` widget renders *nested* zones named `Main`/`Sidebar`/`Header`/`Content`/`Footer`,
and unprefixed page slots would produce duplicate `data-zone-name` values once a Layout is dropped in.
`Landing` adds `LandingHero`/`LandingCta`.

Page-type registration rows are created once. After that, a boot syncs only the code-owned columns
(`ConfigurationTypeName`, `PropertyDefinitionsJson`), so a changed display attribute on
`[PageController]` has no effect on an existing database. Edit the metadata at `/wadmin/pagetypes`, or
start on a fresh DB.

**Assertion surfaces:**

- `data-testid="showcase-view-{index|two-column|landing|bare}"` on each view root.
- `data-testid="zone-{page-header|page-main|page-aside|page-footer|landing-hero|landing-cta|hub-notice}"`
  on each zone wrapper.
- The `_PageDiagnostics` block: `active-view`, `page-controller`, `page-viewname`, `page-slug`,
  `page-node-id`, `page-version`, `route-pattern`.
- One `data-cfg-{property}` per `ConfiguredPage` config value (dates via `FormValueFormatter`).

### Manual checks

1. `/wadmin/pagetypes`: the three types are listed under **Page Tests**, each with its `ConfigurationTypeName`.
2. New page → **Zone Showcase Page**:
   - The **View Name** dropdown offers `Bare`, `Index`, `Landing` and `TwoColumn`, populated from
     `GET /wadmin/pages/registry/{name}/properties`.
   - Switching to **Configured Page** narrows the list to that type's views and clears the stale
     selection.
   - A saved view stays selected on re-open.
3. Before publishing, Preview (`/_preview/{nodeId}`) renders the draft with no `CMSRoutes` row.
4. After publishing, the slug renders, with `active-view` and `route-pattern` as saved.
5. In the page zone editor for `zones`:
   - All four page slots are editable; **Edit layout** opens the Default layout's editor (its `Footer`).
   - A `Layout` (`TwoColumnSidebar`) in `PageMain` adds distinct nested `Main`/`Sidebar` zones.
6. View switch: change `zones` to `Landing` and republish.
   - `PageMain` content stays, `LandingHero` is created, and `PageAside` content is dormant, not deleted.
   - Switching back brings `PageAside` back.
   - `Bare` renders with no zone markup.
7. Config round-trip: fill every field on `configured`, save, re-open, publish, and compare the
   `data-cfg-*` attributes. An empty numeric field leaves the rest intact, because numeric properties
   are `int?` on purpose.
8. Anonymous visitors: `/zones`, `/zones-landing` and `/configured` render with no edit markup.

## Known gaps exposed here

- **Rich text inside a page's `ConfigurationJson` is not sanitized.** `RichTextSanitizer` runs over top-level
  rich-text properties at `AdminCrudModel.SaveUpsertAsync`. Widget config JSON is sanitized on every zone-item
  write. A page's config JSON only has its relations extracted and its length and constraints checked, so a
  rich-text value inside it is stored raw. `ConfiguredPage/Index.cshtml` and `PageTestHub/Index.cshtml` render
  that value with `@Html.Raw` on purpose (TODO in the view).

## Playwright suite

`e2e/` is a [Playwright](https://playwright.dev) suite (`@playwright/test`, TypeScript, Chromium) that
asserts exactly what the seeded fixtures render. Expected content strings are read from the seed files
themselves (`e2e/support/seed.ts`). Expected orders and counts are literals in the specs. It targets the
admin host only.

```bash
./scripts/StartIntegrationHost.sh          # from the CMS repo root; starts on a fresh DB
cd WebWayCMS.TestHost/e2e
npm ci
npm run install-browsers                   # once: downloads Chromium
npm test                                   # or: npm run test:ui, npm run report, npm run typecheck
```

Projects (`playwright.config.ts`):

- `setup` (`tests/auth.setup.ts`) logs the seeded admin in once and saves the session to `e2e/.auth/`.
  The login is rate-limited, and the account locks after 5 failures.
- `chromium` runs every read-only spec.
- `writes` runs the `*.write.spec.ts` specs only after all read-only specs pass, because the read-only
  ones assert the seeded state exactly.
- `exclusive` runs the `*.exclusive.spec.ts` specs after the write specs: they make a tenant fail on purpose, which the
  others assert never happens.

The write specs either sweep what they create (titled `E2E …`) or put it back, so the suite can be
re-run against the same stack. Specs that sweep by title run in parallel, so each uses its own prefix that no
other spec's sweep matches (`E2E Rel …` for relations, `E2E Layout …` for layouts). The exception is test users, which are left in the database. They are
named `e2e-…` / `a-e2e-<reverse timestamp>-…` so each run's users stay on the first list page.

| Spec | Covers |
|---|---|
| `faq-test.spec.ts` | `/faq-test`'s zone, in order: count, Accordion list, Single fallback, topic list |
| `faq-routes.spec.ts` | The `Faq`/`FaqTopic` widget routes, constraints and 404s, and the list yielding on a widget route |
| `zones.spec.ts` / `zones-landing.spec.ts` | `ZoneShowcasePage` on `TwoColumn` / `Landing`, nested Layout zones, the Image widget |
| `page-test.spec.ts` | `PageTestHub` diagnostics and rich-text intro, and the nested `Bare` child page |
| `configured.spec.ts` | `ConfiguredPage` `data-cfg-*` round-trip and the resolved `@seed:` reference |
| `articles.spec.ts` | Article List widget on `/articles-test` and its `{slug}` route |
| `widget-inheritance.read.spec.ts` | `/inherit` children following the configured FAQ, the URL's FAQ, and their own route |
| `layout.spec.ts` | Host `_Layout`: brand, `RouteNavigation` navbar from the route table, the `Footer` layout zone |
| `layouts.spec.ts` | Page layouts: a page in the Wide layout and its `Banner`, a view's own `Layout` winning, the site default, the rendering-only host, the Page Layouts list, the layout editor, layout preview, **Edit layout** links |
| `code-test.spec.ts` | The `[CmsRoute]` code routes under `/code-test` |
| `media.spec.ts` | `/media/{sha256}/{fileName}` serving and caching of the seeded image |
| `security.spec.ts` | Default CSP and security headers, and the zone editor's edit markup |
| `minimal-host.spec.ts` | The `minimal` host (`MINIMAL_URL`): the same pages as the rendering host, and no admin, account pages or MCP |
| `tenants.write.spec.ts` | The second tenant: its content on the admin and rendering hosts and in its own database only, the refused `delete_site`, a rename and provisioning again |
| `isolated-host.write.spec.ts` | The `isolated` host (`ISOLATED_URL`): the second tenant only, whatever the host name, no admin or account pages, and a publish, a setting and a new host name made on `web` seen within a poll |
| `api-tokens.write.spec.ts` | A token limited to the second site on the account's API tokens page: refused on another site, its sites shown at `/wadmin/apitokens`, changed to every site, revoked |
| `content-api.write.spec.ts` | The management API: the same work through REST and MCP, languages, limited users and tokens, zone rules, cookie writes, `If-Match`, the switch, the "via the API" notice |
| `content-delivery.write.spec.ts` | The delivery API on `web`, `rendering` and `isolated`: what it never returns, publishes and permission rules, languages, CORS on cached answers, and pages against what the site renders |
| `tenant-lifecycle.exclusive.spec.ts` | A tenant made over MCP with a wrong password: 503 on both hosts while every other site answers, then a new connection string creates its database and serves it at once; a second site of it served at once, and deleted with its content |
| `sites.spec.ts` | Two sites in one database: each host name's Home, one URL on both sites, no content across them (public, MCP), an undeclared name, and the admin paths on `Public` / `Admin` names |
| `mcp.spec.ts` | MCP smoke over streamable HTTP: the seed token accepted, a bad one refused, the tool surface |
| `admin.spec.ts` | Admin lists for the seeded content and the `faq-test` draft preview (as the seeded admin) |
| `relations.spec.ts` | Children panels (article list → articles, FAQ topic → FAQs) and the delete-confirm counts |
| `relations.write.spec.ts` | Reference modal round trip, Explicit route via the routes modal, parent rename rewriting a live child's URL, Parent Page move and the move-under-own-child refusal, two-level subtree delete with its confirm count |
| `widget-inheritance.write.spec.ts` | Editing the `Related` drop zone in place: a new widget starts inheriting, and a Single child picks a specific related topic |
| `layouts.write.spec.ts` | A layout zone edit is a draft until the layout publishes (then live on both hosts), Discard changes and history, the delete refusals (site default, in use), a page's layout change waiting for its publish |
| `account.write.spec.ts` | Register → confirm by email → log in, unconfirmed login refused, resend confirmation, forgot/reset password (via smtp4dev) |
| `users.write.spec.ts` | `/wadmin/users` and `/wadmin/roles`: invite/accept, filters and paging, profile/email edits, roles and Admin-grant password re-entry, admin reset, lock/unlock, sign-out everywhere, soft delete/restore/purge, self safeguards, non-Admin refusal |

| Variable | Default | Purpose |
|---|---|---|
| `BASE_URL` | `http://localhost:45847` | The stack under test |
| `RENDERING_URL` / `MINIMAL_URL` / `ISOLATED_URL` | `http://localhost:45854` / `:45856` / `:45857` | The other hosts |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | the `docker-compose.yml` values | The seeded admin (`auth.setup.ts`, `users.write.spec.ts`, `mcp.spec.ts`) |
| `MCP_APIKEY` | the compose seed token | Bearer token for `mcp.spec.ts` |
| `SMTP4DEV_URL` | `http://localhost:45852` | The smtp4dev REST API the account and user specs read mail from |

`e2e/**` is excluded from the host's build and publish (`DefaultItemExcludes`). The Docker build context is
the CMS repo root, which has no `.dockerignore` (this folder's `.dockerignore` does not apply to a
repo-root context), so `e2e/node_modules` is sent in the build context. That is harmless, just slower.
