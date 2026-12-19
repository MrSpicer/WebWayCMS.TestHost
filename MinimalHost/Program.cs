using WebWayCMS;
using WebWayCMS.Logging;
using WebWayCMS.TestHost;

// The TestHost's public site on the kernel and the modules its pages use (see MinimalHost.csproj). It renders what the
// admin host publishes to their shared database; that host migrates and seeds it, so run this one with the
// WEBWAYCMS_SKIP_* variables set (see docker-compose.yml).
var builder = WebApplication.CreateBuilder(args);

builder.Services.AddWebWayCmsRendering(builder.Configuration, SiteHostSetup.AddSiteContent);
builder.Services.AddSiteServices();
builder.Host.UseCmsSerilog();

var app = builder.Build();

app.UseExceptionHandler("/Error");
app.UseStatusCodePagesWithReExecute("/Error/{0}");
app.UseWebWayCmsRendering();

app.Run();
