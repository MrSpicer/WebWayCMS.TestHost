using Microsoft.AspNetCore.Http;

using WebWayCMS.Controllers.Admin.Handlers;
using WebWayCMS.Data.Services;
using WebWayCMS.Mapping;
using WebWayCMS.Models.Shared;
using WebWayCMS.Services.ContentWriting;

using WebWayCMS.TestHost.Data;

namespace WebWayCMS.TestHost.Models.Segment;

/// <summary>
/// The segment admin screens, also what the MCP tools drive. Every write goes through <see cref="SegmentModel"/>.
/// </summary>
public sealed class SegmentAdminHandler : AdminCrudModel<SegmentDTO>
{
    private readonly IMapper _mapper;

    public SegmentAdminHandler(SegmentModel writes, IContentStore<SegmentDTO> store, IMapper mapper)
        : base(writes, store)
    {
        _mapper = mapper ?? throw new ArgumentNullException(nameof(mapper));
    }

    public override string IndexViewPath => "~/Views/AdminSegment/Segments.cshtml";

    public override string UpsertViewPath => "~/Views/AdminSegment/SegmentUpsert.cshtml";

    public override async Task<object> GetIndexViewModelAsync(CancellationToken ct = default)
    {
        var dtos = await Store.GetAllCurrentDraftsAsync(ct);
        return new SegmentIndexViewModel { Segments = dtos.Select(_mapper.Map<SegmentItemViewModel>).ToList() };
    }
}
