using Microsoft.AspNetCore.Http;

using WebWayCMS.Controllers.Admin.Handlers;
using WebWayCMS.Data.Services;
using WebWayCMS.Mapping;
using WebWayCMS.Models.Shared;
using WebWayCMS.Services.ContentWriting;

using WebWayCMS.TestHost.Data;

namespace WebWayCMS.TestHost.Models.Segment;

/// <summary>
/// Write handler for the host-owned segment content type. The paid module's segment axis lists these items and
/// stores their node id in a content version's <c>Segment</c>.
/// </summary>
public sealed class SegmentModel : ContentWriteHandler<SegmentDTO>
{
    private readonly IContentStore<SegmentDTO> _store;

    private readonly IMapper _mapper;

    protected override IContentStore<SegmentDTO> Store => _store;

    public override string ContentType => "segments";

    public override string DisplayName => "Segment";

    public SegmentModel(IContentStore<SegmentDTO> store, IMapper mapper, ContentWriteServices services)
        : base(services)
    {
        _store = store ?? throw new ArgumentNullException(nameof(store));
        _mapper = mapper ?? throw new ArgumentNullException(nameof(mapper));
    }

    public override async Task<object?> GetUpsertViewModelAsync(Guid? id, IQueryCollection query, CancellationToken ct = default)
    {
        if (id == null || id == Guid.Empty)
            return new SegmentUpsertViewModel();

        var dto = await _store.GetCurrentDraftAsync(id.Value, ct);
        return dto == null ? null : _mapper.Map<SegmentUpsertViewModel>(dto);
    }

    public override object CreateEmptyUpsertViewModel() => new SegmentUpsertViewModel();

    protected override async Task<AdminSaveResult> SaveUpsertCoreAsync(object model, CancellationToken ct = default)
    {
        var vm = (SegmentUpsertViewModel)model;
        var result = await _store.SaveDraftAsync(_mapper.Map<SegmentDTO>(vm), vm.ExpectedVersionNumber, ct);
        return result.Success
            ? new AdminSaveResult(true, NodeId: result.NodeId)
            : new AdminSaveResult(false, result.ErrorMessage ?? "Save failed.");
    }
}
