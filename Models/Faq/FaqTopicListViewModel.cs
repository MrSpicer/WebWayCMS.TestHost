using WebWayCMS.TestHost.Data;
using WebWayCMS.TestHost.ViewComponents;

namespace WebWayCMS.TestHost.Models.Faq;

/// <summary>Render model for the <c>FaqTopic</c> widget in List mode: the topics to list, in order.</summary>
public sealed class FaqTopicListViewModel
{
    public FaqTopicConfiguration Configuration { get; init; } = new();

    public IReadOnlyList<FaqTopicDTO> Topics { get; init; } = [];
}
