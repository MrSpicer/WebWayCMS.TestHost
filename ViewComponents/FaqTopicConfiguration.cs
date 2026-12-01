using WebWayCMS.Attributes;
using WebWayCMS.ContentZones;

namespace WebWayCMS.TestHost.ViewComponents;

/// <summary>
/// Configuration for the routable, list-capable <c>FaqTopic</c> widget: Single lists one topic's FAQs, List lists
/// topics. The view pickers come from
/// <see cref="WidgetConfiguration"/>.
/// </summary>
public class FaqTopicConfiguration : WidgetConfiguration
{
    // Plain relation pickers. In a parent's drop zone either can be bound to "inherit from parent" (e.g. FAQ ›
    // Topics under a single-FAQ widget) with no code here: List shows all the FAQ's topics, Single the first.
    [FormProperty(
        Label = "Topic",
        HelpText = "The topic whose FAQs to list when the URL has no topic segment.",
        DisplayModes = WidgetDisplayMode.Single,
        Order = 0
    )]
    [ContentRelation("faqtopics", OnTargetDelete = RelationDeletePolicy.Detach)]
    public Guid? TopicId { get; set; }

    [FormProperty(
        Label = "Topics",
        HelpText = "The topics to list.",
        DisplayModes = WidgetDisplayMode.List,
        Order = 0
    )]
    [ContentRelation("faqtopics", OnTargetDelete = RelationDeletePolicy.Detach)]
    public List<Guid> TopicIds { get; set; } = [];

    [FormProperty(
        Label = "Page Size",
        EditorType = EditorType.Number,
        Min = 1,
        Max = 50,
        Order = 1,
        FormComponent = "Number"
    )]
    // Nullable deliberately — see the note on FaqConfiguration.MaxItems: a null from an empty
    // number field would otherwise fail deserialization and drop the whole configuration.
    public int? PageSize { get; set; } = 10;

    [FormProperty(
        Label = "Empty Message",
        EditorType = EditorType.Text,
        Order = 3,
        FormComponent = "Text"
    )]
    public string? EmptyMessage { get; set; }
}
