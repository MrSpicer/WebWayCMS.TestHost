using WebWayCMS;
using WebWayCMS.Controllers.Admin.Handlers;
using WebWayCMS.Logging;

using WebWayCMS.Services.ContentWriting;
using WebWayCMS.Services.Variants;
using WebWayCMS.TestHost;
using WebWayCMS.TestHost.Data;
using WebWayCMS.TestHost.Diagnostics;
using WebWayCMS.TestHost.Models.Faq;
using WebWayCMS.TestHost.Models.Segment;
using WebWayCMS.TestHost.Variants;

var builder = WebApplication.CreateBuilder(args);

// Split-host demo: WEBWAYCMS_DEPLOYMENT_MODE=rendering boots this host in rendering-only mode
// (AddWebWayCmsRendering/UseWebWayCmsRendering) against the same database — no admin surface, no MCP. It serves
// the public site the admin host publishes; its caches invalidate when the admin host's publishes bump the shared
// cache-generation stamp. (A host that leaves the admin out of its build altogether: MinimalHost/.)
var renderingOnly = string.Equals(
    builder.Configuration["WEBWAYCMS_DEPLOYMENT_MODE"], "rendering", StringComparison.OrdinalIgnoreCase);

// The site's content types (SiteHostSetup), plus the migrations context that owns their tables.
void ConfigureCms(IWebWayCmsBuilder cms)
{
    SiteHostSetup.AddSiteContent(cms);
    cms.AddMigrationsContext<MySiteMigrationsDbContext>("__EFMigrationsHistory_MySite");
    cms.AddCookie(new WebWayCMS.Cookies.CookieDeclaration(
        SegmentVariantResolver.CookieName, "Selects a content segment for previewing.", null, WebWayCMS.Cookies.CookieCategory.Preferences));
    cms.AddCookie(new WebWayCMS.Cookies.CookieDeclaration(
        "ww_test_statistics", "Records a test statistics cookie.", null, WebWayCMS.Cookies.CookieCategory.Statistics));
}

if (renderingOnly)
{
    builder.Services.AddWebWayCmsRendering(builder.Configuration, ConfigureCms);
}
else
{
    builder.Services.AddWebWayCms(builder.Configuration, ConfigureCms);
}

builder.Services.AddSiteServices();

// The host content types' admin screens and MCP tools (admin mode only).
if (!renderingOnly)
{
    builder.Services.AddAdminCrudHandler<FaqAdminHandler>();
    builder.Services.AddAdminCrudHandler<FaqTopicAdminHandler>();
    builder.Services.AddAdminCrudHandler<SegmentAdminHandler>();
    // The segment axis beside the free language axis in the admin variant switcher.
    builder.Services.AddScoped<IContentVariantAxis, SegmentAdminVariantAxis>();
}

builder.Host.UseCmsSerilog();

var mvc = builder.Services.AddControllersWithViews();
if (builder.Environment.IsDevelopment())
{
    mvc.AddRazorRuntimeCompilation();
}

var app = builder.Build();

app.MapGet("/_diag/extensibility", (IServiceProvider services, CancellationToken ct) =>
    ExtensibilityDiagnostics.RunAsync(services, ct));

// The worked-example segment module's entry point: pick a segment (a segments node id, or empty to clear) for this
// browser. The read chain then prefers that segment's versions, falling back to the unsegmented content.
app.MapGet("/_diag/consent-statistics.js", () => Results.Text("window.__consentStatisticsLoaded = true;", "text/javascript"));
app.MapGet("/_diag/consent-marketing.js", () => Results.Text("window.__consentMarketingLoaded = true;", "text/javascript"));
app.MapGet("/_diag/consent-frame", () => Results.Content("<!doctype html><title>Consent frame</title><p>Consent frame</p>", "text/html"));

// Logs one warning, so a test can follow an entry of a chosen site to the database it is stored in.
app.MapGet("/_diag/log", (Guid id, ILoggerFactory loggers) =>
{
    loggers.CreateLogger("WebWayCMS.TestHost.Diagnostics").LogWarning("Diagnostic entry {DiagnosticId}", id);
    return Results.Text("logged");
});

app.MapGet("/_diag/segment", (string? value, HttpContext http) =>
{
    if (string.IsNullOrWhiteSpace(value))
        http.Response.Cookies.Delete(SegmentVariantResolver.CookieName);
    else
        http.Response.Cookies.Append(SegmentVariantResolver.CookieName, value, new CookieOptions { HttpOnly = true, SameSite = SameSiteMode.Lax });
    return Results.Text(string.IsNullOrWhiteSpace(value) ? "segment cleared" : $"segment = {value}");
});



if (app.Environment.IsDevelopment())
{
    app.UseDeveloperExceptionPage();
}
else
{
    app.UseExceptionHandler("/Error");
    app.UseStatusCodePagesWithReExecute("/Error/{0}");
}

if (renderingOnly)
{
    // Applies migrations and configures the middleware pipeline + dynamic page routing, but no admin
    // controllers and no MCP endpoint.
    app.UseWebWayCmsRendering();
}
else
{
    app.UseWebWayCms(); // applies migrations, seeds roles/admin + the default Home page,
                        // and configures the middleware pipeline + dynamic page routing
}
app.Run();
