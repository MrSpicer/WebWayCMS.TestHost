using Microsoft.AspNetCore.Http;

using WebWayCMS.Controllers.Admin.Handlers;
using WebWayCMS.Data.Models;
using WebWayCMS.Data.Services;
using WebWayCMS.Mapping;
using WebWayCMS.Models.Shared;
using WebWayCMS.Services.ContentWriting;
using WebWayCMS.Services.Relations;

using WebWayCMS.TestHost.Data;

namespace WebWayCMS.TestHost.Models.Faq;

/// <summary>
/// The FAQ admin screens, also what the MCP tools drive. Every write goes through <see cref="FaqModel"/>.
/// </summary>
public sealed class FaqAdminHandler : AdminCrudModel<FaqDTO>
{
    private readonly IContentStore<FaqTopicDTO> _topicStore;
    private readonly IMapper _mapper;

    public FaqAdminHandler(FaqModel writes, IContentStore<FaqDTO> store, IContentStore<FaqTopicDTO> topicStore, IMapper mapper)
        : base(writes, store)
    {
        _topicStore = topicStore ?? throw new ArgumentNullException(nameof(topicStore));
        _mapper = mapper ?? throw new ArgumentNullException(nameof(mapper));
    }

    public override string IndexViewPath => "~/Views/AdminFaq/Faqs.cshtml";

    public override string UpsertViewPath => "~/Views/AdminFaq/FaqUpsert.cshtml";

    public override async Task<object> GetIndexViewModelAsync(CancellationToken ct = default)
    {
        var dtos = await Store.GetAllCurrentDraftsAsync(ct);
        var topics = (await _topicStore.GetAllCurrentDraftsAsync(ct))
            .ToDictionary(t => t.Version.Node.Id, t => t.Version.Title ?? string.Empty);
        return new FaqIndexViewModel
        {
            Faqs = dtos.Select(d =>
            {
                var item = _mapper.Map<FaqItemViewModel>(d);
                var topicId = d.Version.TargetOf(FaqModel.TopicRelation);
                item.TopicTitle = topicId is { } id ? topics.GetValueOrDefault(id, string.Empty) : string.Empty;
                return item;
            }).ToList()
        };
    }
}
