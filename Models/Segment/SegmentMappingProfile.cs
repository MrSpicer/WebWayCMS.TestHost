using WebWayCMS.Data.Models;
using WebWayCMS.Mapping;

using WebWayCMS.TestHost.Data;

namespace WebWayCMS.TestHost.Models.Segment;

/// <summary>Maps the host-owned segment content type to its admin view models.</summary>
public sealed class SegmentMappingProfile : Profile
{
    public SegmentMappingProfile()
    {
        CreateMap<SegmentDTO, SegmentUpsertViewModel>(s => new SegmentUpsertViewModel
        {
            NodeId = s.Version.Node.Id,
            ExpectedVersionNumber = s.Version.VersionNumber,
            Title = s.Version.Title ?? string.Empty,
            Slug = s.Version.Slug ?? string.Empty,
            Description = s.Description,
            IsHidden = s.Version.Node.IsHidden,
            IsPublished = s.Version.State == ContentVersionState.Published,
            CreationDate = s.Version.Node.CreatedUtc,
            ModificationDate = s.Version.CreatedUtc,
        });

        CreateMap<SegmentUpsertViewModel, SegmentDTO>(s => new SegmentDTO
        {
            Description = s.Description,
            Version = new ContentVersion
            {
                Node = new ContentNode { Id = s.NodeId ?? Guid.Empty, IsHidden = s.IsHidden },
                Title = s.Title ?? string.Empty,
                Slug = s.Slug ?? string.Empty,
            },
        });

        CreateMap<SegmentDTO, SegmentItemViewModel>(s => new SegmentItemViewModel
        {
            NodeId = s.Version.Node.Id,
            Title = s.Version.Title ?? string.Empty,
            Slug = s.Version.Slug ?? string.Empty,
            IsPublished = s.Version.State == ContentVersionState.Published,
            ModificationDate = s.Version.CreatedUtc,
        });
    }
}
