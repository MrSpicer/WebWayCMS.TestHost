using WebWayCMS.Data.Models;

namespace WebWayCMS.TestHost.Data;

/// <summary>
/// A host-owned content type used as a segment axis: an A/B or personalization bucket whose node id is stored in a
/// content version's <c>Segment</c> column. It proves a paid segment module can be built outside the core with no
/// core changes (the core never interprets the segment; it only stores and chains it).
/// </summary>
public record SegmentDTO : IVersionedContent
{
    public Guid VersionId { get; set; }
    public ContentVersion Version { get; set; } = new();

    public string Description { get; set; } = string.Empty;
}
