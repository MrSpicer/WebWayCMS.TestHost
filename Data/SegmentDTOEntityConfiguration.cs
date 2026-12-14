using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

using WebWayCMS.Data.DbContexts;

namespace WebWayCMS.TestHost.Data;

public sealed class SegmentDTOEntityConfiguration : IEntityTypeConfiguration<SegmentDTO>
{
    public void Configure(EntityTypeBuilder<SegmentDTO> entity)
    {
        entity.ConfigureContentLink();
        entity.Property(e => e.Description).HasMaxLength(500);
        entity.ToTable("Segments");
    }
}
