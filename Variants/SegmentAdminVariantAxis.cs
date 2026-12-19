using WebWayCMS.Data.Services;
using WebWayCMS.Services.Variants;

using WebWayCMS.TestHost.Data;

namespace WebWayCMS.TestHost.Variants;

/// <summary>
/// The worked-example segment module's admin axis: the segment content type's published-ish current drafts, each
/// selected by its node id (which the core stores opaquely in <c>ContentVersion.Segment</c>). It appears in the admin
/// variant switcher beside the free language axis with no core UI change.
/// </summary>
public sealed class SegmentAdminVariantAxis : IContentVariantAxis
{
    private readonly IContentStore<SegmentDTO> _store;

    public SegmentAdminVariantAxis(IContentStore<SegmentDTO> store)
    {
        _store = store ?? throw new ArgumentNullException(nameof(store));
    }

    public string Name => "segment";

    public string Label => "Segment";

    public IReadOnlyList<ContentVariantAxisOption> GetOptions()
    {
        var options = new List<ContentVariantAxisOption> { new() { Value = string.Empty, Label = "Default segment" } };
        var segments = _store.GetAllCurrentDraftsAsync().GetAwaiter().GetResult();
        options.AddRange(segments
            .OrderBy(s => s.Version.Title, StringComparer.OrdinalIgnoreCase)
            .Select(s => new ContentVariantAxisOption
            {
                Value = s.Version.Node.Id.ToString(),
                Label = string.IsNullOrWhiteSpace(s.Version.Title) ? s.Version.Node.Id.ToString() : s.Version.Title!,
            }));
        return options;
    }
}
