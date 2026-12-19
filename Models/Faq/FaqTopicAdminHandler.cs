using Microsoft.AspNetCore.Http;

using WebWayCMS.Controllers.Admin.Handlers;
using WebWayCMS.Data.Services;
using WebWayCMS.Mapping;
using WebWayCMS.Models.Shared;
using WebWayCMS.Services.ContentWriting;
using WebWayCMS.Services.Relations;

using WebWayCMS.TestHost.Data;

namespace WebWayCMS.TestHost.Models.Faq;

/// <summary>
/// The FAQ topic admin screens, also what the MCP tools drive. Every write goes through <see cref="FaqTopicModel"/>.
/// </summary>
public sealed class FaqTopicAdminHandler : AdminCrudModel<FaqTopicDTO>
{
    private readonly IContentStore<FaqDTO> _faqStore;
    private readonly IMapper _mapper;

    public FaqTopicAdminHandler(FaqTopicModel writes, IContentStore<FaqTopicDTO> store, IContentStore<FaqDTO> faqStore, IMapper mapper)
        : base(writes, store)
    {
        _faqStore = faqStore ?? throw new ArgumentNullException(nameof(faqStore));
        _mapper = mapper ?? throw new ArgumentNullException(nameof(mapper));
    }

    public override string IndexViewPath => "~/Views/AdminFaq/FaqTopics.cshtml";

    public override string UpsertViewPath => "~/Views/AdminFaq/FaqTopicUpsert.cshtml";

    public override async Task<object> GetIndexViewModelAsync(CancellationToken ct = default)
    {
        var topics = await Store.GetAllCurrentDraftsAsync(ct);
        var counts = await _faqStore.CountCurrentDraftsByRelationAsync(FaqModel.TopicRelation, ct);
        return new FaqTopicIndexViewModel
        {
            Topics = topics.Select(t =>
            {
                var item = _mapper.Map<FaqTopicItemViewModel>(t);
                item.FaqCount = counts.GetValueOrDefault(t.Version.Node.Id);
                return item;
            }).ToList()
        };
    }
}
