using WebWayCMS.Attributes;
using WebWayCMS.Models;

namespace WebWayCMS.TestHost.Models.Segment;

public sealed class SegmentUpsertViewModel : BaseContentViewModel
{
    [FormProperty(Label = "Description", EditorType = EditorType.TextArea, Order = 3, FormComponent = "TextArea")]
    public string Description { get; init; } = string.Empty;
}
