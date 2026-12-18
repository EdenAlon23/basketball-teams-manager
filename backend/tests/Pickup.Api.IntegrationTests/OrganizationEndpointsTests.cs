using System.Net;
using System.Net.Http.Json;

using Pickup.Core.Dtos;
using Pickup.Core.Enums;

namespace Pickup.Api.IntegrationTests;

public sealed class OrganizationEndpointsTests(PickupApiFactory factory) : IClassFixture<PickupApiFactory>
{
    private static readonly System.Text.Json.JsonSerializerOptions Json = PickupApiFactory.Json;

    private static string Slug() => $"league-{Guid.NewGuid():N}"[..20];

    private static async Task<OrganizationDto> CreateOrgAsync(HttpClient client)
    {
        var response = await client.PostAsJsonAsync("/api/v1/organizations", new CreateOrganizationRequest("Tel Aviv Masters", Slug()), Json);
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<OrganizationDto>(Json))!;
    }

    [Fact]
    public async Task CreatorBecomesOwnerAndSeesTheOrganization()
    {
        var (owner, _) = await factory.SignUpAsync();
        var org = await CreateOrgAsync(owner);
        Assert.Equal(OrgRole.Owner, org.MyRole);

        var mine = await owner.GetFromJsonAsync<List<MyOrganizationDto>>("/api/v1/organizations/mine", Json);
        Assert.Contains(mine!, o => o.Id == org.Id && o.Role == OrgRole.Owner);
    }

    [Fact]
    public async Task SlugsAreValidatedAndUnique()
    {
        var (owner, _) = await factory.SignUpAsync();
        var bad = await owner.PostAsJsonAsync("/api/v1/organizations", new CreateOrganizationRequest("X", "Not A Slug!"), Json);
        Assert.Equal(HttpStatusCode.BadRequest, bad.StatusCode);

        var slug = Slug();
        (await owner.PostAsJsonAsync("/api/v1/organizations", new CreateOrganizationRequest("One", slug), Json)).EnsureSuccessStatusCode();
        var taken = await owner.PostAsJsonAsync("/api/v1/organizations", new CreateOrganizationRequest("Two", slug), Json);
        Assert.Equal(HttpStatusCode.Conflict, taken.StatusCode);
    }

    [Fact]
    public async Task OutsidersCannotSeeOrProbeAnOrganization()
    {
        var (owner, _) = await factory.SignUpAsync();
        var org = await CreateOrgAsync(owner);
        var (stranger, _) = await factory.SignUpAsync();

        // 404 rather than 403: a stranger cannot even learn that the id exists.
        Assert.Equal(HttpStatusCode.NotFound, (await stranger.GetAsync($"/api/v1/organizations/{org.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await stranger.GetAsync($"/api/v1/organizations/{org.Id}/members")).StatusCode);
    }

    [Fact]
    public async Task InviteFlowJoinsWithTheInvitedRoleOnlyForTheInvitedEmail()
    {
        var (owner, _) = await factory.SignUpAsync();
        var org = await CreateOrgAsync(owner);
        var email = $"scorer-{Guid.NewGuid():N}@example.com";

        var created = await owner.PostAsJsonAsync($"/api/v1/organizations/{org.Id}/invitations", new CreateInvitationRequest(email, OrgRole.Scorekeeper), Json);
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var invite = (await created.Content.ReadFromJsonAsync<InvitationCreatedDto>(Json))!;

        // Someone else holding the link cannot use it.
        var (other, _) = await factory.SignUpAsync();
        var stolen = await other.PostAsJsonAsync("/api/v1/organizations/invitations/accept", new AcceptInvitationRequest(invite.Token), Json);
        Assert.Equal(HttpStatusCode.Forbidden, stolen.StatusCode);

        var (invited, _) = await factory.SignUpAsync(email);
        var joined = await invited.PostAsJsonAsync("/api/v1/organizations/invitations/accept", new AcceptInvitationRequest(invite.Token), Json);
        joined.EnsureSuccessStatusCode();
        Assert.Equal(OrgRole.Scorekeeper, (await joined.Content.ReadFromJsonAsync<MyOrganizationDto>(Json))!.Role);

        // Single use.
        var reuse = await invited.PostAsJsonAsync("/api/v1/organizations/invitations/accept", new AcceptInvitationRequest(invite.Token), Json);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, reuse.StatusCode);

        // A scorekeeper is a member but cannot manage members.
        Assert.Equal(HttpStatusCode.OK, (await invited.GetAsync($"/api/v1/organizations/{org.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await invited.GetAsync($"/api/v1/organizations/{org.Id}/members")).StatusCode);
    }

    [Fact]
    public async Task AdminsCannotEscalateAndTheLastOwnerStays()
    {
        var (owner, ownerAuth) = await factory.SignUpAsync();
        var org = await CreateOrgAsync(owner);
        var adminEmail = $"admin-{Guid.NewGuid():N}@example.com";
        var invite = (await (await owner.PostAsJsonAsync($"/api/v1/organizations/{org.Id}/invitations", new CreateInvitationRequest(adminEmail, OrgRole.Admin), Json))
            .Content.ReadFromJsonAsync<InvitationCreatedDto>(Json))!;
        var (admin, adminAuth) = await factory.SignUpAsync(adminEmail);
        (await admin.PostAsJsonAsync("/api/v1/organizations/invitations/accept", new AcceptInvitationRequest(invite.Token), Json)).EnsureSuccessStatusCode();

        // An admin cannot invite an owner, promote themselves, or touch the owner.
        Assert.Equal(HttpStatusCode.Forbidden, (await admin.PostAsJsonAsync($"/api/v1/organizations/{org.Id}/invitations", new CreateInvitationRequest("x@example.com", OrgRole.Owner), Json)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await admin.PutAsJsonAsync($"/api/v1/organizations/{org.Id}/members/{adminAuth.User.Id}/role", new ChangeMemberRoleRequest(OrgRole.Owner), Json)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await admin.DeleteAsync($"/api/v1/organizations/{org.Id}/members/{ownerAuth.User.Id}")).StatusCode);

        // The only owner cannot leave or step down.
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await owner.DeleteAsync($"/api/v1/organizations/{org.Id}/members/{ownerAuth.User.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await owner.PutAsJsonAsync($"/api/v1/organizations/{org.Id}/members/{ownerAuth.User.Id}/role", new ChangeMemberRoleRequest(OrgRole.Admin), Json)).StatusCode);

        // A removed member loses access at once (roles are read per request, not from the token).
        Assert.Equal(HttpStatusCode.NoContent, (await owner.DeleteAsync($"/api/v1/organizations/{org.Id}/members/{adminAuth.User.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await admin.GetAsync($"/api/v1/organizations/{org.Id}")).StatusCode);
    }
}
