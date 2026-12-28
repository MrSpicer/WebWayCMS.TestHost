using WebWayCMS.Data.Services.Variants;
using WebWayCMS.Interfaces;
using WebWayCMS.Services.ContentWriting;

using WebWayCMS.TestHost.Data;
using WebWayCMS.TestHost.Models.Faq;
using WebWayCMS.TestHost.Models.Segment;
using WebWayCMS.TestHost.Variants;
using WebWayCMS.TestHost.ViewComponents;

namespace WebWayCMS.TestHost;

/// <summary>What every host that renders this site registers: this project's Program.cs and MinimalHost/.</summary>
public static class SiteHostSetup
{
    /// <summary>
    /// Host extensibility: contributes the host-owned EF content types (FaqDTO, FaqTopicDTO, SegmentDTO), their mapping
    /// profiles and content stores, with no CMS source changes. The FAQ → topic link is one [ContentRelation] on
    /// FaqUpsertViewModel.FaqTopicId: no FK, nothing to register.
    /// </summary>
    public static void AddSiteContent(IWebWayCmsBuilder cms)
    {
        cms.AddApplicationAssembly(typeof(FaqDTO).Assembly);
        cms.AddTheme(typeof(WebWayCMS.TestHost.Theme.Magazine.ThemeMarker).Assembly);
        cms.AddTheme(typeof(WebWayCMS.TestHost.Theme.Shop.ThemeMarker).Assembly);
        cms.AddTheme(typeof(WebWayCMS.TestHost.Theme.Corporate.ThemeMarker).Assembly);
        cms.AddMappingProfile(new FaqMappingProfile());
        cms.AddMappingProfile(new SegmentMappingProfile());
        cms.AddContentType<FaqDTO>("faqs");
        cms.AddContentType<FaqTopicDTO>("faqtopics");
        // How the site groups its visitors is nobody else's business: the delivery API leaves the type out.
        cms.AddContentType<SegmentDTO>("segments", delivered: false);
    }

    /// <summary>Adds the site's own services. Call it after the CMS's, so that its variant resolver wins.</summary>
    public static IServiceCollection AddSiteServices(this IServiceCollection services)
    {
        // Worked-example segment module (the paid feature's seam): a host-owned content type as a segment axis and a
        // resolver keyed on the ww_segment cookie. Registered after the CMS, so the resolver replaces the free
        // culture-only one; with no cookie it behaves exactly like it.
        services.AddScoped<IContentVariantResolver, SegmentVariantResolver>();

        // Routable widgets are collected through IEnumerable<IRoutableViewComponent>, so each one needs an
        // explicit registration alongside its concrete ViewComponent registration (both modes render them).
        services.AddScoped<FaqViewComponent>();
        services.AddScoped<IRoutableViewComponent>(sp => sp.GetRequiredService<FaqViewComponent>());
        services.AddScoped<FaqTopicViewComponent>();
        services.AddScoped<IRoutableViewComponent>(sp => sp.GetRequiredService<FaqTopicViewComponent>());

        // How each host content type is written (both modes).
        services.AddContentWriteHandler<FaqModel>();
        services.AddContentWriteHandler<FaqTopicModel>();
        services.AddContentWriteHandler<SegmentModel>();
        return services;
    }
}
