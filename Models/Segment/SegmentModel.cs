using Microsoft.AspNetCore.Http;

using WebWayCMS.Controllers.Admin.Handlers;
using WebWayCMS.Data.Services;
using WebWayCMS.Mapping;
using WebWayCMS.Models.Shared;

using WebWayCMS.TestHost.Data;

namespace WebWayCMS.TestHost.Models.Segment;

/// <summary>
/// Admin/MCP handler for the host-owned segment content type. The paid module's segment axis lists these items and
/// stores their node id in a content version's <c>Segment</c>.
/// </summary>
public sealed class SegmentModel : AdminCrudModel<SegmentDTO>
{
    private readonly IContentStore<SegmentDTO> _store;
    private readonly IMapper _mapper;

    protected override IContentStore<SegmentDTO> Store => _store;
    protected override string VersionHistoryContentType => "segments";
    protected override string GetVersionHistoryBackUrl(string? parentKey = null) => "/wadmin/segments";
    protected override Task<List<SegmentDTO>> GetAllVersionsAsync(Guid nodeId, CancellationToken ct) => _store.GetAllVersionsAsync(nodeId, ct);
    protected override Task<bool> DeleteVersionCoreAsync(Guid id, CancellationToken ct) => _store.DeleteVersionAsync(id, ct);

    public override string ContentType => "segments";
    public override string DisplayName => "Segment";
    public override string IndexViewPath => "~/Views/AdminSegment/Segments.cshtml";
    public override string UpsertViewPath => "~/Views/AdminSegment/SegmentUpsert.cshtml";

    public SegmentModel(IContentStore<SegmentDTO> store, IMapper mapper, AdminCrudServices services)
        : base(services)
    {
        _store = store ?? throw new ArgumentNullException(nameof(store));
        _mapper = mapper ?? throw new ArgumentNullException(nameof(mapper));
    }

    public override async Task<object> GetIndexViewModelAsync(CancellationToken ct = default)
    {
        var dtos = await _store.GetAllCurrentDraftsAsync(ct);
        return new SegmentIndexViewModel { Segments = dtos.Select(_mapper.Map<SegmentItemViewModel>).ToList() };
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

    public override async Task<IEnumerable<object>> GetApiListAsync(CancellationToken ct = default)
    {
        var dtos = await _store.GetAllCurrentDraftsAsync(ct);
        return dtos.Select(d => (object)new { id = d.Version.Node.Id, title = d.Version.Title });
    }
}
