using WebWayCMS;
using WebWayCMS.Logging;

// A host on WebWayCMS.Kernel alone. On an empty database it creates its tables, seeds the Home page and serves it.
// Add a feature by referencing its package: modules register themselves.
var builder = WebApplication.CreateBuilder(args);

builder.Services.AddWebWayCmsRendering(builder.Configuration);
builder.Host.UseCmsSerilog();

var app = builder.Build();

app.UseWebWayCmsRendering();

app.Run();
