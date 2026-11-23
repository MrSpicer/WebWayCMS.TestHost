using WebWayCMS;
using WebWayCMS.Controllers.Admin.Handlers;
using WebWayCMS.Interfaces;
using WebWayCMS.Logging;

using WebWayCMS.TestHost.Data;
using WebWayCMS.TestHost.Diagnostics;
using WebWayCMS.TestHost.Models.Faq;
using WebWayCMS.TestHost.ViewComponents;

var builder = WebApplication.CreateBuilder(args);

// Split-host demo: WEBWAYCMS_DEPLOYMENT_MODE=rendering boots this host in rendering-only mode
// (AddWebWayCmsRendering/UseWebWayCmsRendering) against the same database — no admin surface, no
// content seeding, no MCP. It serves the public site the admin host publishes; its caches
// invalidate when the admin host's publishes bump the shared cache-generation stamp.
var renderingOnly = string.Equals(
    builder.Configuration["WEBWAYCMS_DEPLOYMENT_MODE"], "rendering", StringComparison.OrdinalIgnoreCase);

// Host extensibility: contribute host-owned EF content types (FaqDTO, FaqTopicDTO), their migrations
// context, mapping profile, and content stores — entirely from this project, no CMS source changes. The
// FAQ → topic link is one [ContentRelation] on FaqUpsertViewModel.FaqTopicId: no FK, nothing to register.
void ConfigureCms(IWebWayCmsBuilder cms)
{
    cms.AddApplicationAssembly(typeof(FaqDTO).Assembly);
    cms.AddMappingProfile(new FaqMappingProfile());
    cms.AddContentType<FaqDTO>("faqs");
    cms.AddContentType<FaqTopicDTO>("faqtopics");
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

// Routable widgets are collected through IEnumerable<IRoutableViewComponent>, so each one needs an
// explicit registration alongside its concrete ViewComponent registration (both modes render them).
builder.Services.AddScoped<FaqViewComponent>();
builder.Services.AddScoped<IRoutableViewComponent>(sp => sp.GetRequiredService<FaqViewComponent>());
builder.Services.AddScoped<FaqTopicViewComponent>();
builder.Services.AddScoped<IRoutableViewComponent>(sp => sp.GetRequiredService<FaqTopicViewComponent>());

if (!renderingOnly)
{
    builder.Services.AddScoped<FaqModel>();
    builder.Services.AddScoped<IAdminCrudHandler>(sp => sp.GetRequiredService<FaqModel>());
    builder.Services.AddScoped<FaqTopicModel>();
    builder.Services.AddScoped<IAdminCrudHandler>(sp => sp.GetRequiredService<FaqTopicModel>());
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
    // controllers, no role/admin-user or content seeding, and no MCP endpoint.
    app.UseWebWayCmsRendering();
}
else
{
    app.UseWebWayCms(); // applies migrations, seeds roles/admin + the default Home page,
                        // and configures the middleware pipeline + dynamic page routing
}
app.Run();
