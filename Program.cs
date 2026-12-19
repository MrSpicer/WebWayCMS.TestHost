using WebWayCMS;
using WebWayCMS.Controllers.Admin.Handlers;
using WebWayCMS.Interfaces;
using WebWayCMS.Logging;

using WebWayCMS.Data.Services.Variants;
using WebWayCMS.Services.ContentWriting;
using WebWayCMS.Services.Variants;
using WebWayCMS.TestHost.Data;
using WebWayCMS.TestHost.Diagnostics;
using WebWayCMS.TestHost.Models.Faq;
using WebWayCMS.TestHost.Models.Segment;
using WebWayCMS.TestHost.Variants;
using WebWayCMS.TestHost.ViewComponents;

var builder = WebApplication.CreateBuilder(args);

// Split-host demo: WEBWAYCMS_DEPLOYMENT_MODE=rendering boots this host in rendering-only mode
// (AddWebWayCmsRendering/UseWebWayCmsRendering) against the same database — no admin surface, no MCP. It serves
// the public site the admin host publishes; its caches invalidate when the admin host's publishes bump the shared
// cache-generation stamp. (A host that leaves the admin out of its build altogether: KernelHost/.)
var renderingOnly = string.Equals(
    builder.Configuration["WEBWAYCMS_DEPLOYMENT_MODE"], "rendering", StringComparison.OrdinalIgnoreCase);

// Host extensibility: contribute host-owned EF content types (FaqDTO, FaqTopicDTO), their migrations
// context, mapping profile, and content stores — entirely from this project, no CMS source changes. The
// FAQ → topic link is one [ContentRelation] on FaqUpsertViewModel.FaqTopicId: no FK, nothing to register.
void ConfigureCms(IWebWayCmsBuilder cms)
{
    cms.AddApplicationAssembly(typeof(FaqDTO).Assembly);
    cms.AddMappingProfile(new FaqMappingProfile());
    cms.AddMappingProfile(new SegmentMappingProfile());
    cms.AddContentType<FaqDTO>("faqs");
    cms.AddContentType<FaqTopicDTO>("faqtopics");
    cms.AddContentType<SegmentDTO>("segments");
    cms.AddMigrationsContext<MySiteMigrationsDbContext>("__EFMigrationsHistory_MySite");
}

if (renderingOnly)
{
    builder.Services.AddWebWayCmsRendering(builder.Configuration, ConfigureCms);
}
else
{
    builder.Services.AddWebWayCms(builder.Configuration, ConfigureCms);
}

// Worked-example segment module (the paid feature's seam): a host-owned content type as a segment axis, a resolver
// keyed on the ww_segment cookie and an admin axis. Registered after the CMS, so the resolver replaces the free
// culture-only one; with no cookie it behaves exactly like it.
builder.Services.AddScoped<IContentVariantResolver, SegmentVariantResolver>();

// Routable widgets are collected through IEnumerable<IRoutableViewComponent>, so each one needs an
// explicit registration alongside its concrete ViewComponent registration (both modes render them).
builder.Services.AddScoped<FaqViewComponent>();
builder.Services.AddScoped<IRoutableViewComponent>(sp => sp.GetRequiredService<FaqViewComponent>());
builder.Services.AddScoped<FaqTopicViewComponent>();
builder.Services.AddScoped<IRoutableViewComponent>(sp => sp.GetRequiredService<FaqTopicViewComponent>());

// How each host content type is written (both modes), and its admin screens and MCP tools (admin mode only).
builder.Services.AddContentWriteHandler<FaqModel>();
builder.Services.AddContentWriteHandler<FaqTopicModel>();
builder.Services.AddContentWriteHandler<SegmentModel>();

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
