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
/// Host-owned <see cref="ContentWriteHandler{TDto}"/> for FAQ topics. Nothing here knows about FAQs: the FAQ → topic link is one <c>[ContentRelation]</c> on
/// <see cref="FaqUpsertViewModel.FaqTopicId"/>, and the relation engine supplies the rest — the children
/// panel on this type's edit screen, the MCP child tools, containment visibility and the delete cascade.
/// </summary>
public sealed class FaqTopicModel : ContentWriteHandler<FaqTopicDTO>
{
    private readonly IContentStore<FaqTopicDTO> _store;

    private readonly IMapper _mapper;

    protected override IContentStore<FaqTopicDTO> Store => _store;

    public override string ContentType => "faqtopics";

    public override string DisplayName => "FAQ Topic";

    public FaqTopicModel(IContentStore<FaqTopicDTO> store, IMapper mapper,
        ContentWriteServices services)
        : base(services)
    {
        _store = store ?? throw new ArgumentNullException(nameof(store));
        _mapper = mapper ?? throw new ArgumentNullException(nameof(mapper));
    }

    public override async Task<object?> GetUpsertViewModelAsync(Guid? id, IQueryCollection query, CancellationToken ct = default)
    {
        if (id == null || id == Guid.Empty)
            return new FaqTopicUpsertViewModel();

        var dto = await _store.GetCurrentDraftAsync(id.Value, ct);
        return dto == null ? null : _mapper.Map<FaqTopicUpsertViewModel>(dto);
    }

    public override object CreateEmptyUpsertViewModel() => new FaqTopicUpsertViewModel();

    protected override async Task<AdminSaveResult> SaveUpsertCoreAsync(object model, CancellationToken ct = default)
    {
        var vm = (FaqTopicUpsertViewModel)model;
        var dto = _mapper.Map<FaqTopicDTO>(vm);
        var result = await _store.SaveDraftAsync(dto, vm.ExpectedVersionNumber, ct);
        return result.Success
            ? new AdminSaveResult(true, NodeId: result.NodeId)
            : new AdminSaveResult(false, result.ErrorMessage ?? "Save failed.");
    }

    /// <summary>The topic alone; its FAQs are deleted first by the containment cascade.</summary>
    protected override async Task<bool> DeleteSelfAsync(Guid id, CancellationToken ct = default)
        => await _store.DeleteAsync(id, softDelete: false, ct);
}
