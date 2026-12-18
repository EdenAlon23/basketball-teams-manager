using Pickup.Core.Abstractions;
using Pickup.Core.Entities;
using Pickup.Core.Enums;
using Pickup.Core.Exceptions;

namespace Pickup.Services.Organizations;

/// <summary>
/// Tenant isolation in one place: every organization-scoped service call goes through here first.
/// A non-member gets 404, not 403, so ids of other organizations cannot be probed.
/// </summary>
public interface IOrgAccess
{
    Task<Membership> RequireAsync(Guid organizationId, Guid userId, OrgRole atLeast, CancellationToken ct);
}

internal sealed class OrgAccess(IOrganizationRepository organizations) : IOrgAccess
{
    public async Task<Membership> RequireAsync(Guid organizationId, Guid userId, OrgRole atLeast, CancellationToken ct)
    {
        var membership = await organizations.GetMembershipAsync(organizationId, userId, ct)
            ?? throw new NotFoundException(nameof(Organization), organizationId);
        return membership.Role >= atLeast ? membership : throw new ForbiddenException();
    }
}
