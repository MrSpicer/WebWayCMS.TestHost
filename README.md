# WebWayCMS.TestHost

The integration host for WebWayCMS: it consumes the CMS the way a real host would and exercises it end to end. It adds
its own content types, widgets, form components, page types, code routes and themes. On boot it seeds
[four sites on two tenants](#sites), in several languages and themes, which the [Playwright suite](#playwright-suite) in `e2e/` checks. It lives as a submodule at `WebWayCMS.TestHost/` in the CMS repo and builds the CMS
libraries from source through a **project reference** to the metapackage (`../WebWayCMS/WebWayCMS.csproj`). `KernelHost/`
is a second host on `WebWayCMS.Kernel` alone, and `MinimalHost/` renders the default tenant's sites on the fewest packages. No package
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

## Sites

| Site | Tenant | Host names | Languages | Theme | What it carries |
|---|---|---|---|---|---|
| **Field Notes** (Magazine, the default site) | default | `localhost`, `127.0.0.1` | en-us, fr, fr-ca | `Magazine` | article lists, a second page layout, SEO fields, translated slugs, a fallback chain (fr-ca → fr → en-us) |
| **Harbor Goods** (Shop) | default | `shop.localhost` (public), `admin.shop.localhost` (admin) | en-us, es, zh-hans (admin only) | `Shop` | the FAQ help centre, inherited widgets, segments, the consent banner and cookie list |
| **Meridian Group** (Corporate) | `Business` | `corporate.localhost` | en-us, zh-hans, fr | `Corporate` (public and admin) | nested pages, images, a role with rules from a seed file, a robots.txt setting |
| **Launch Week** (Campaign) | `Business` | `campaign.localhost` (public), `admin.campaign.localhost` (admin) | en-us | none: the host's own Bootstrap views | landing pages on several page views, and the technical fixtures under `/lab` |

A browser resolves `*.localhost` itself: open `http://shop.localhost:45847/`. With curl, send the name:
`curl -H 'Host: shop.localhost' http://localhost:45847/`. A public name serves no admin, account pages, MCP or preview.
The `Business` tenant has a database of its own, `business`, on the same server.

## Hosts and ports

All compose values are hardcoded; this is a throwaway test stack.

| Service | URL / port | What it is |
|---|---|---|
| `web` | `http://localhost:45847` | Full / admin mode (`AddWebWayCms` + `UseWebWayCms`): admin UI at `/wadmin`, JSON content seeding, MCP at `/mcp`, the content APIs at `/api/content` and `/content-api` |
| `rendering` | `http://localhost:45854` | Rendering-only mode (`WEBWAYCMS_DEPLOYMENT_MODE=rendering` → `AddWebWayCmsRendering` + `UseWebWayCmsRendering`), on the **same databases**: no admin, no MCP. It sees the admin host's publishes through the shared cache-generation stamp, within one poll interval (5 s). A host name it doesn't know is a 404 (`Sites__UnknownHost=NotFound`); `web` shows the default site |
| `minimal` | `http://localhost:45856` | `MinimalHost/`: the default tenant's two sites (`Tenancy__Served`), rendering-only, without their themes (`Themes__Ignore=Public`), on the **same database**, built on `WebWayCMS.Kernel` plus the modules its pages use (`Articles`, `ContentBlocks`, `Media`). No accounts, admin or MCP server assembly is in its image. It compiles this project's public sources (registrations shared through `SiteHostSetup`), and prepares no database (`Tenancy__Provision=false`), which `web` does |
| `isolated` | `http://corporate.localhost:45857`, `http://campaign.localhost:45857` | The `Business` tenant alone (`Tenancy__Mode=Isolated`): a rendering-only host that is given the database `business` and nothing else, neither the main database nor its certificate |
| `kernel` | `http://localhost:45855` | `KernelHost/`: `WebWayCMS.Kernel` alone, on its own database `kernel-host` on the same server. No accounts, admin or MCP assembly is in its image; it creates its tables and serves the seeded Home page |
| `db` | `localhost:16196` → 5432 | `postgres:18-alpine`, database/user/password `integration-host`, volume `integration-host_pgdata`. On a fresh volume it also creates the database and user `business`; that user can't open the main database |
| `smtp4dev` | `http://localhost:45852` (UI + REST API), SMTP `localhost:45853` | Mail catcher, see [Email](#email) |

All hosts run as `Production`, with `PublicUrl__BaseUrl` set to their own URL; the seed gives every site but the default one its own
as a site setting. Their healthcheck is `/healthz/ready`. `web` runs scheduled publishing every 5 seconds (`Scheduling__PollInterval`). `rendering`, `minimal` and `isolated` start only after `web` is healthy, so no two hosts run EF migrations
against the database at the same time. `web` and `rendering` raise the Identity rate limit to 100 requests per minute
(`AuthRateLimiting__PermitLimit`; the CMS default is 5) so the e2e account flows fit.

`certs/key-ring.pfx` (password `integration-host`) is a throwaway certificate that encrypts the Data Protection keys. The CMS
requires one outside Development as soon as there is a second tenant, so `web`, `rendering` and `minimal` all get it. Never use it
for a real host.

The delivery API (`/content-api`) is on for `web`, `rendering` and `isolated`, for pages of `https://one.example` and
`https://two.example`. The management API (`/api/content`) takes the same tokens as MCP. This host keeps its `segments` type and a FAQ's
helpfulness rating out of the delivery API, as an example of each opt-out.

A volume from before the `business` user existed (kept with `-p`) leaves that tenant unavailable. Start fresh once.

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
- **Languages and segments:** the languages come from each site's `site` block. `SegmentVariantResolver` (a cookie-selected
  `ww_segment`) replaces the culture-only resolver, and `SegmentAdminVariantAxis` adds the segment axis beside the language
  axis in the admin variant switcher. `/_diag/segment?value=<segments node id>` selects one for the browser (omit `value` to clear).
- **Themes:** `WebWayCMS.TestHost.Theme.{Magazine,Shop,Corporate}`, registered in `SiteHostSetup`. Each uses other parts of the theme system:

  | Theme | What it replaces |
  |---|---|
  | `Magazine` | the layout and a second layout file (`_LayoutFeature`), an Article list variant (`list.Cards`), account page styles |
  | `Shop` | the layout with a `ConsentBanner` zone, the `RichText` and `Faq` views, an `edit.*` view |
  | `Corporate` | the layout, and the admin: `admin.css` and the navbar |

  None ships a script: the phone menu is a `<details>`.
- **Log probe:** `/_diag/log?id=<guid>` logs one warning on the site it is called on, to see which database keeps it.
- **Page types:** `PageTestHub`, `ZoneShowcasePage` and `ConfiguredPage`. See [Page controller types](#page-controller-types).
- **Code routes:** `CodeTestController`'s `[CmsRoute]` attributes under `/lab/routes` (on every site, as code routes are): literals,
  `{name}`, `{id:int}`, `{query?}`, `{id:guid}`, `page-{slug}`, `{**path}`, a regex constraint, a custom action,
  and nav-named entries.
- **Page layouts:** `Views/Shared/_LayoutWide.cshtml` (`data-testid="layout-wide"`, a `Banner` layout zone) is Campaign's
  **Wide** page layout. `/wide` picks it; `/own-layout` picks it too, but its view (`ZoneShowcasePage/OwnLayout`) sets
  `Layout = "_Layout"` itself, which wins.
- **View overrides:** the host's own public views are **Bootstrap**, seen on the site without a theme (Campaign).
  `Views/Shared/_Layout.cshtml` has a `RouteNavigation` navbar and the `Footer` layout zone, and the host replaces the CMS's
  `RouteNavigation/view.default` and every `Layout/view.*`. The admin navbar is unaffected, because it renders `admin.Navbar`.

**`GET /_diag/extensibility`** (admin host; the rendering host has no admin handler registry, so `handler_in_registry` fails there) runs 10 checks that the wiring works, and should report 10/10:
`faq_entity_in_model`, `faq_table_exists`, `migration_histories` (AddFaqs only in the host history),
`content_store_registered`, `handler_in_registry`, `mapper_works`, `widget_seeded` (`Faq` supports list,
`FaqCount` doesn't), `routable_widgets_registered`, `route_seeded` (`/lab/routes`) and `form_components_seeded`.

## Seeded fixtures

A fresh boot of the admin host seeds the four sites through the JSON content seeder, so nothing has to be created by hand in
`/wadmin`. The files are flat in `contentseed/` (the seeder doesn't look in subfolders), named `{site}-{topic}.json`:

| File | Contents |
|---|---|
| `{site}-site.json` | the `site` block with its settings (Corporate's also declares the tenant), its page layouts or segments |
| `{site}-pages.json` | its pages |
| `{site}-content.json` | articles, content blocks, images (`@media:media/…`) and Campaign's own FAQs |
| `{site}-zones.json` | the widgets on its pages and in its layouts' zones |
| `{site}-{language}.json` | one translation: pages, widgets and articles |
| `corporate-permissions.json` | the rules of the role `Press Officers` |
| `campaign-lab.json` | the technical pages under `/lab` |
| `Fixtures/faqs.contentseed.json` | Shop's FAQ topics and FAQs, as an embedded resource, so both seed sources are used |

The CMS's own pages (Home `/`, the `/wadmin` Dashboard, `/wadmin/users`, `/wadmin/roles`) come from the CMS's seed files, once per
site; each site fills its Home through zone items.

Seed ids tell the site and the kind: `a…` Magazine, `b…` Shop, `c…` Corporate, `d…` Campaign, then `1` layouts, `2` pages, `3` content,
`4` zone items, `5` translations (`a2a2a2a2-…` is a Magazine page). Shop's FAQs are `11111111-…` and its topics `55555555-…`.

Pages and what is on them:

| Site | Page | Widgets, in order |
|---|---|---|
| Magazine | `/stories`, `/news` | `Article` **List**, which owns `/stories/{slug}` and `/news/{slug}` |
| | `/about`, `/about/team` | `RichText`; `/about` fills every SEO field |
| | `/winter-crossing` | in the **Feature** layout: `Layout` with nested `RichText` and `ContentBlock` |
| | `/drafts-desk` | `RichText`, for the history and review tests |
| Shop | `/help` | `FaqCount`; `Faq` **List** (accordion); `Faq` **Single** (owns `/help/{slug}`); `FaqTopic` (page size 2, owns `/help/topics/{topic}`) |
| | `/account-guide` | `Faq` **Single** with a `Related` drop zone holding two inheriting `FaqTopic` widgets, see below |
| | `/workshop`, `/offers` | `RichText`, an `Image` on `/workshop` |
| | `/privacy` | `CookieList` |
| Corporate | `/company` → `/history` → `/early-years` | `RichText`, three levels deep |
| | `/press` | `Article` **List** |
| | `/board-papers` | `RichText`, kept from robots |
| Campaign | `/launch-week` (`TwoColumn` view) | `PageHeader`: `ContentBlock`; `PageMain`: `Layout` with nested `ContentBlock` and `Faq` **List**; `PageAside`: `FaqCount` |
| | `/sign-up` (`Landing` view) | `LandingHero`: `ContentBlock`, `Image`; `PageMain`: `Faq` **List**; `LandingCta`: `FaqCount` |
| | `/wide`, `/own-layout` | the Wide layout, and a view that sets its own |
| | `/lab`, `/lab/fields`, `/lab/nested` | page diagnostics, every config field type, a view without zones |

The seed `id` in each file is a **stable key, not a node id**. The ledger maps it to a CMS-generated
`ContentNode.Id`, so Playwright keys off **slugs**, not seed guids. Cross-item references (e.g.
`/lab/fields`' featured FAQ, and the `nested` page's `parentNodeId` →
`/lab`) use `@seed:{guid}` tokens resolved through the ledger, within one site.

`/account-guide` is the widget inheritance example (see the CMS's `docs/widget-system.md` → Widget Context and
Inherited Fields). Widgets dropped into the FAQ widget's `Related` drop zone show that FAQ's topics. The
parent needs only the two views that contain the zone. The children are ordinary `FaqTopic` widgets whose
topic pickers are bound to "FAQ › Topics". The children follow different FAQs depending on the URL:

- On `/account-guide` they follow the configured FAQ (General, Billing).
- On `/account-guide/billing-update-card` they follow the URL's FAQ (Billing, General). The FAQ is inferred
  from the parent's view model, with no parent code.
- On `/account-guide/topics/billing` the Single child's own route wins for that child.

A widget added to the zone in the editor starts out inheriting (List: all topics; Single: the first,
with an Item choice).

Seeding is **idempotent**. An admin edit to a seeded item survives reboots, and changing a fixture file
re-applies it as a new version on the same node. To build the site by hand instead, disable seeding with
`WEBWAYCMS_SKIP_CONTENTSEED=true` (or `ContentSeed:Enabled=false`) and visit a page once so its lazily
created zones exist.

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

## Test widgets

Three host-owned content-zone widgets exercise the widget system end to end. Each also renders a
stable, assertable empty state for a hand-built zone.

| Widget | Type | Category | What it covers |
|---|---|---|---|
| `Faq` | routing (1 route), `SupportsList` | `FAQ Test` | Single/List display modes with per-mode configurators. **Single**: `{slug:regex(^[a-z0-9-]+$)}` route, slug → `GetBySlugAsync`, configured-FAQ fallback, views `view.default`/`view.Card`/`view.WithRelated` (+ `edit.WithRelated` with a `Related` drop zone). **List**: owns no route; full config matrix (one property per `EditorType`), `[ContentRelation("faqs")]` pickers (`FaqId`, `FeaturedFaqId`; stored as `config.*` relations, `Detach`), `ListViewName` over `list.default`/`list.Accordion`/`list.Compact`, plus a `HeadingIcon` on the host `IconPicker` |
| `FaqCount` | non-routing | `FAQ Test` | The zero-config path (`HasConfiguration == false`, the modal renders no fields) |
| `FaqTopic` | routing (2 routes, Single only), `SupportsList` | `FAQ Test Routing` | **Single**: `topics/{topic}` + `topics/{topic}/page/{pageNumber:int}` (multi-route, literal segments, inline `int` constraint). `{topic}` is a `faqtopics` slug, else the `TopicId` picker, and the widget lists that topic's FAQs through the containment. Views `view.default`/`view.Table`. **List**: the topics in its `TopicIds` picker (`list.default`), no routes |

Zones exercised: `Main` (page-scoped, `GenericPage`), the `Layout` widget's nested `Main` + `Sidebar`, the
`Footer`, `Banner` and `ConsentBanner` layout zones, the `ZoneShowcasePage` slots, and a widget-owned drop zone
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

### Manual checks (`http://admin.shop.localhost:45847`, fresh DB)

1. `/_diag/extensibility`: 10/10.
2. `/wadmin/widgets`: the three widgets in categories `FAQ Test` / `FAQ Test Routing`, in `Order`, with icons.
   Deactivating `FaqCount` removes it from the add-widget picker, and existing placements keep rendering.
3. `/wadmin/faqs`: seven FAQs, six published plus the `draft-unpublished` draft.
4. Pages → **Help** → **Edit zones** (`/wadmin/contentzones/page/{id}`):
   - Add **FaqCount**. Its modal shows no fields.
   - Add **FAQ** with the **List** toggle. The *Featured FAQ* picker fills from `/wadmin/faqs/api/list`.
   - Change each *List View* in turn. The render changes each time.
   - *Heading Icon* is a `<select>` with a server-rendered preview.
   - Every value survives a re-open. Flipping Single/List swaps the fields and keeps values typed in
     either mode.
   - The cog dialog's *Display Mode* appears only for `FAQ` and `FaqTopic`, not for `FaqCount`.
5. Publish the page. `/wadmin/routes` then shows the widget routes under the page route:
   `/help/{slug:regex(^[a-z0-9-]+$)}` (the **Single** `FAQ` only), `/help/topics/{topic}` and
   `/help/topics/{topic}/page/{pageNumber:int}`.
6. Check these URLs on `http://shop.localhost:45847`:
   - `/help`, `/help/<slug>`, `/help/topics/general` and `/help/topics/general/page/2` render.
   - `/help/topics/general/page/abc` and `/help/Not_A_Slug` return 404.
   - `/help/nope` falls back to the configured FAQ (`data-source="config"`).
7. Remove the `FaqTopic` item and publish. Its two route rows go and the URLs return 404. Restore it from
   its history (or re-add it) and publish again, and they come back. Widget routes on a page change only
   at publish.
8. Read context: the unpublished FAQ is absent from `/help` but present in the page's draft preview
   (`/_preview/{pageNodeId}`). Reopening `/help` afterwards still shows only published FAQs, because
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

Three host-owned `[PageController]` page types, all used on Campaign, exercise the editor-managed page pipeline:

page-type seeding → the page form's type and View Name pickers → `ConfigurationJson` round-trip →
publish → `CMSRouteTransformer` dispatch → `CMS:PageData`/`CMS:PageConfig` → per-page view → page-scoped
zones

The page-type seeder discovers them from the host's entry assembly, so no `Program.cs` change or DI
registration is needed.

| Page type | Views | Seeded page | What it covers |
|---|---|---|---|
| `PageTestHub` | `Index` | `lab` | Index of the suite: `_PageDiagnostics`, a rich-text intro, a `HubNotice` zone |
| `ZoneShowcasePage` | `Index`, `TwoColumn`, `Landing`, `Bare`, `OwnLayout` | `launch-week` (`TwoColumn`), `sign-up` (`Landing`), `lab/nested` (`Bare`), `own-layout` (`OwnLayout`) | Several views over one page type; page-scoped and nested zones; view-switch persistence; a zero-zone view; a view that sets its own layout |
| `ConfiguredPage` | `Index` | `lab/fields` | One config field per `EditorType` plus `HeadingIcon` on the host `IconPicker`, echoed as `data-cfg-*` attributes to prove the `ConfigurationJson` → `CMS:PageConfig` round-trip |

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

### Manual checks (`http://admin.campaign.localhost:45847`)

1. `/wadmin/pagetypes`: the three types are listed under **Page Tests**, each with its `ConfigurationTypeName`.
2. New page → **Zone Showcase Page**:
   - The **View Name** dropdown offers `Bare`, `Index`, `Landing` and `TwoColumn`, populated from
     `GET /wadmin/pages/registry/{name}/properties`.
   - Switching to **Configured Page** narrows the list to that type's views and clears the stale
     selection.
   - A saved view stays selected on re-open.
3. Before publishing, Preview (`/_preview/{nodeId}`) renders the draft with no `CMSRoutes` row.
4. After publishing, the slug renders, with `active-view` and `route-pattern` as saved.
5. In the page zone editor for `launch-week`:
   - All four page slots are editable; **Edit layout** opens the Default layout's editor (its `Footer`).
   - A `Layout` (`TwoColumnSidebar`) in `PageMain` adds distinct nested `Main`/`Sidebar` zones.
6. View switch: change `launch-week` to `Landing` and republish.
   - `PageMain` content stays, `LandingHero` is created, and `PageAside` content is dormant, not deleted.
   - Switching back brings `PageAside` back.
   - `Bare` renders with no zone markup.
7. Config round-trip: fill every field on `lab/fields`, save, re-open, publish, and compare the
   `data-cfg-*` attributes. An empty numeric field leaves the rest intact, because numeric properties
   are `int?` on purpose.
8. Anonymous visitors: `/launch-week`, `/sign-up` and `/lab/fields` on `campaign.localhost` render with no edit markup.

## Known gaps exposed here

- **Rich text inside a page's `ConfigurationJson` is not sanitized.** `RichTextSanitizer` runs over top-level
  rich-text properties at `AdminCrudModel.SaveUpsertAsync`. Widget config JSON is sanitized on every zone-item
  write. A page's config JSON only has its relations extracted and its length and constraints checked, so a
  rich-text value inside it is stored raw. `ConfiguredPage/Index.cshtml` and `PageTestHub/Index.cshtml` render
  that value with `@Html.Raw` on purpose (TODO in the view).

## Playwright suite

`e2e/` is a [Playwright](https://playwright.dev) suite (`@playwright/test`, TypeScript, Chromium) that
asserts exactly what the seeded fixtures render. Expected content strings are read from the seed files
themselves (`e2e/support/seed.ts`). Expected orders and counts are literals in the specs. The sites, their languages, themes and the
hosts that serve them are records in `e2e/support/sites.ts`: the site matrix, the isolation tests and the phone tests cover
a new site once it has one. `e2e/COVERAGE.md` says which spec tests which feature, and what isn't tested.

```bash
./scripts/StartIntegrationHost.sh          # from the CMS repo root; starts on a fresh DB
cd WebWayCMS.TestHost/e2e
npm ci
npm run install-browsers                   # once: downloads Chromium
npm test                                   # or: npm run test:ui, npm run report, npm run typecheck
```

Projects (`playwright.config.ts`):

- `setup` (`tests/auth.setup.ts`) logs the seeded admin in once per admin host name and saves the sessions to `e2e/.auth/`.
  The login is rate-limited, and the account locks after 5 failures.
- `chromium` runs every read-only spec, and `phone` the public pages at phone size (still in Chromium).
- `writes` runs the `*.write.spec.ts` specs only after those pass, because the read-only ones assert the seeded state exactly.
- `exclusive` runs the `*.exclusive.spec.ts` specs after the write specs, one at a time: they put the installation in a state the others
  assert never happens (a failing tenant, another default site), and put it back.
- `last` fails when an MCP tool the server offers was called by no test. It counts the calls of the whole run, so it says
  something only after a full `npm test`.

The admin pages load CKEditor from its CDN, so the suite needs the internet: without it, admin pages time out while loading.

To run one spec on its own: `npx playwright test --no-deps --project=writes media.write`. If a slow machine times out, use
fewer workers (`--workers=4`).

The write specs either sweep what they create (titled `E2E …`) or put it back, so the suite can be
re-run against the same stack. Specs that sweep by title run in parallel, so each uses its own prefix that no
other spec's sweep matches (`E2E Rel …` for relations, `E2E Zone …` for the zone editor). The exception is test users, which are left in the database. They are
named `e2e-…` / `a-e2e-<reverse timestamp>-…` so each run's users stay on the first list page.

| Variable | Default | Purpose |
|---|---|---|
| `BASE_URL` | `http://localhost:45847` | The stack under test |
| `RENDERING_URL` / `MINIMAL_URL` / `ISOLATED_URL` / `KERNEL_URL` | `http://localhost:45854` / `:45856` / `:45857` / `:45855` | The other hosts |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | the `docker-compose.yml` values | The seeded admin (`auth.setup.ts`, `users.write.spec.ts`, `mcp.spec.ts`) |
| `MCP_APIKEY` | the compose seed token | Bearer token for `mcp.spec.ts` |
| `SMTP4DEV_URL` | `http://localhost:45852` | The smtp4dev REST API the account and user specs read mail from |

`e2e/**` is excluded from the host's build and publish (`DefaultItemExcludes`). The Docker build context is
the CMS repo root, which has no `.dockerignore` (this folder's `.dockerignore` does not apply to a
repo-root context), so `e2e/node_modules` is sent in the build context. That is harmless, just slower.
