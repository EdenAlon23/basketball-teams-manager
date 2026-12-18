using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Design;

namespace Pickup.Data.Persistence;

/// <summary>Used only by `dotnet ef` to create migrations; never at runtime.</summary>
internal sealed class DesignTimeDbContextFactory : IDesignTimeDbContextFactory<PickupDbContext>
{
    public PickupDbContext CreateDbContext(string[] args)
    {
        var connectionString = Environment.GetEnvironmentVariable("PICKUP_DESIGN_DB")
            ?? "Host=localhost;Port=5432;Database=pickup;Username=pickup;Password=pickup_dev";
        return new PickupDbContext(new DbContextOptionsBuilder<PickupDbContext>().UseNpgsql(connectionString).Options);
    }
}
