using Microsoft.AspNetCore.Http;

using WebWayCMS.Data.Services.Sites;
using WebWayCMS.Data.Services.Variants;

namespace WebWayCMS.TestHost.Variants;

/// <summary>
/// The worked-example segment module's resolver: the free culture chain (requested culture, its enabled parents, the
/// default) crossed with a segment chosen by the <c>ww_segment</c> cookie (a segment item's node id). With no cookie it
/// is exactly the free culture resolver. A cookie-selected segment makes the response non-cacheable (per-visitor
/// personalization). Registered after the CMS, so it replaces the free resolver.
/// </summary>
public sealed class SegmentVariantResolver : IContentVariantResolver
{
    /// <summary>The cookie that selects a segment.</summary>
    public const string CookieName = "ww_segment";

    private readonly ISiteContext _site;
    private readonly IHttpContextAccessor _http;

    public SegmentVariantResolver(ISiteContext site, IHttpContextAccessor http)
    {
        _site = site ?? throw new ArgumentNullException(nameof(site));
        _http = http ?? throw new ArgumentNullException(nameof(http));
    }

    public bool IsCacheable => Segment.Length == 0;

    private string Segment => _http.HttpContext?.Request.Cookies[CookieName]?.Trim() ?? string.Empty;

    public ContentVariantChain Resolve()
    {
        var culture = SiteCultures.Normalize(_http.HttpContext?.Items[CmsRequestCulture.ItemKey] as string);
        var cultures = _site.Cultures;
        var cultureEntries = BuildCultureChain(culture, cultures);
        var segment = Segment;
        if (segment.Length == 0)
            return new ContentVariantChain(cultureEntries);

        // Try the segment in the requested culture (and its parents), then the untranslated content, then the
        // default culture's segment, then the default: a missing segment personalization falls back to plain content.
        var entries = new List<ContentVariant>();
        foreach (var entry in cultureEntries)
        {
            entries.Add(new ContentVariant(entry.Culture, segment));
            entries.Add(entry);
        }
        return new ContentVariantChain(entries);
    }

    private static List<ContentVariant> BuildCultureChain(string? requested, IReadOnlyList<SiteCultureInfo> cultures)
    {
        if (requested == null || cultures.Count == 0
            || cultures.FirstOrDefault(c => c.IsDefault)?.Culture == requested
            || !cultures.Any(c => !c.IsDefault && c.Culture == requested))
            return [ContentVariant.Default];

        var entries = new List<ContentVariant> { new(requested, string.Empty) };
        var parts = requested.Split('-');
        for (var length = parts.Length - 1; length >= 1; length--)
        {
            var parent = string.Join('-', parts.Take(length));
            if (cultures.Any(c => !c.IsDefault && c.Culture == parent)
                && !entries.Exists(e => e.Culture == parent))
                entries.Add(new ContentVariant(parent, string.Empty));
        }
        return entries;
    }
}
