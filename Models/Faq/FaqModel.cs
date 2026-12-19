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
/// Host-owned <see cref="ContentWriteHandler{TDto}"/> for FAQs: how a FAQ is loaded, saved and deleted. The seeder
/// writes through it, and so do the admin and MCP (<see cref="FaqAdminHandler"/>).
/// </summary>
public sealed class FaqModel : ContentWriteHandler<FaqDTO>
{
    /// <summary>The FAQ → topic containment: the name of the declaring property.</summary>
    public const string TopicRelation = nameof(FaqUpsertViewModel.FaqTopicId);

    private readonly IContentStore<FaqDTO> _store;

    private readonly IMapper _mapper;

    protected override IContentStore<FaqDTO> Store => _store;

    public override string ContentType => "faqs";

    public override string DisplayName => "FAQ";

    public FaqModel(IContentStore<FaqDTO> store, IMapper mapper,
        ContentWriteServices services)
        : base(services)
    {
        _store = store ?? throw new ArgumentNullException(nameof(store));
        _mapper = mapper ?? throw new ArgumentNullException(nameof(mapper));
    }

    public override async Task<object?> GetUpsertViewModelAsync(Guid? id, IQueryCollection query, CancellationToken ct = default)
    {
        if (id == null || id == Guid.Empty)
            return new FaqUpsertViewModel();

        var dto = await _store.GetCurrentDraftAsync(id.Value, ct);
        return dto == null ? null : _mapper.Map<FaqUpsertViewModel>(dto);
    }

    public override object CreateEmptyUpsertViewModel() => new FaqUpsertViewModel();

    protected override async Task<AdminSaveResult> SaveUpsertCoreAsync(object model, CancellationToken ct = default)
    {
        var vm = (FaqUpsertViewModel)model;
        var dto = _mapper.Map<FaqDTO>(vm);
        var result = await _store.SaveDraftAsync(dto, vm.ExpectedVersionNumber, ct);
        return result.Success
            ? new AdminSaveResult(true, NodeId: result.NodeId)
            : new AdminSaveResult(false, result.ErrorMessage ?? "Save failed.");
    }

    protected override async Task<bool> DeleteSelfAsync(Guid id, CancellationToken ct = default)
        => await _store.DeleteAsync(id, softDelete: false, ct);
}
