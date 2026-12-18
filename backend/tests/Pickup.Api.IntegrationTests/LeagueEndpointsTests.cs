using System.Net;
using System.Net.Http.Json;

using Pickup.Core.Dtos;
using Pickup.Core.Enums;

namespace Pickup.Api.IntegrationTests;

public sealed class LeagueEndpointsTests(PickupApiFactory factory) : IClassFixture<PickupApiFactory>
{
    private static readonly System.Text.Json.JsonSerializerOptions Json = PickupApiFactory.Json;

    private static async Task<T> ReadAsync<T>(HttpResponseMessage response)
    {
        Assert.True(response.IsSuccessStatusCode, $"{(int)response.StatusCode}: {await response.Content.ReadAsStringAsync()}");
        return (await response.Content.ReadFromJsonAsync<T>(Json))!;
    }

    private async Task<(HttpClient Admin, Guid OrgId)> NewOrgAsync()
    {
        var (admin, _) = await factory.SignUpAsync();
        var org = await ReadAsync<OrganizationDto>(await admin.PostAsJsonAsync("/api/v1/organizations",
            new CreateOrganizationRequest("League", $"lg-{Guid.NewGuid():N}"[..20]), Json));
        return (admin, org.Id);
    }

    private static async Task<(SeasonDto Season, List<SeasonTeamDto> Teams)> SeasonWithTeamsAsync(HttpClient admin, Guid orgId, int teams)
    {
        var season = await ReadAsync<SeasonDto>(await admin.PostAsJsonAsync($"/api/v1/organizations/{orgId}/seasons",
            new CreateSeasonRequest("Winter 2027", new DateOnly(2027, 1, 1), null), Json));
        var added = new List<SeasonTeamDto>();
        for (var i = 0; i < teams; i++)
        {
            var club = await ReadAsync<ClubDto>(await admin.PostAsJsonAsync($"/api/v1/organizations/{orgId}/clubs", new UpsertClubRequest($"Team {i}", "blue"), Json));
            added.Add(await ReadAsync<SeasonTeamDto>(await admin.PostAsJsonAsync($"/api/v1/organizations/{orgId}/seasons/{season.Id}/teams", new AddSeasonTeamRequest(club.Id), Json)));
        }

        return (season, added);
    }

    [Fact]
    public async Task LeagueFlowFromScheduleToStandings()
    {
        var (admin, orgId) = await NewOrgAsync();
        var (season, teams) = await SeasonWithTeamsAsync(admin, orgId, 4);
        var league = await ReadAsync<CompetitionDto>(await admin.PostAsJsonAsync($"/api/v1/organizations/{orgId}/seasons/{season.Id}/leagues",
            new CreateLeagueRequest("Premier", GameFormat.FiveOnFive, ScoringSystem.Classic, 40, 1, null), Json));

        var fixtures = await ReadAsync<List<FixtureDto>>(await admin.PostAsync($"/api/v1/organizations/{orgId}/competitions/{league.Id}/schedule", null));
        Assert.Equal(6, fixtures.Count);
        Assert.Equal(3, fixtures.Max(f => f.Round));

        // Generating twice is refused, and the season became active.
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await admin.PostAsync($"/api/v1/organizations/{orgId}/competitions/{league.Id}/schedule", null)).StatusCode);
        var seasons = await admin.GetFromJsonAsync<List<SeasonDto>>($"/api/v1/organizations/{orgId}/seasons", Json);
        Assert.Equal(SeasonStatus.Active, seasons!.Single().Status);

        // Team 0 wins every game; one game is a forfeit.
        var t0 = teams[0].Id;
        foreach (var f in fixtures)
        {
            var t0Home = f.HomeTeamId == t0;
            var t0Away = f.AwayTeamId == t0;
            var result = new RecordResultRequest(t0Away ? 50 : 60, t0Away ? 60 : 50);
            if (!t0Home && !t0Away && f == fixtures.Last(x => x.HomeTeamId != t0 && x.AwayTeamId != t0))
            {
                var forfeit = await ReadAsync<FixtureDto>(await admin.PostAsJsonAsync($"/api/v1/organizations/{orgId}/fixtures/{f.Id}/forfeit", new ForfeitRequest(f.AwayTeamId!.Value), Json));
                Assert.Equal(FixtureStatus.Forfeit, forfeit.Status);
                Assert.Equal(20, forfeit.AwayScore);
                continue;
            }

            await ReadAsync<FixtureDto>(await admin.PutAsJsonAsync($"/api/v1/organizations/{orgId}/fixtures/{f.Id}/result", result, Json));
        }

        var table = await admin.GetFromJsonAsync<List<StandingRowDto>>($"/api/v1/organizations/{orgId}/competitions/{league.Id}/standings", Json);
        Assert.Equal(4, table!.Count);
        Assert.Equal(t0, table[0].TeamId);
        Assert.Equal(3, table[0].Wins);
        Assert.Equal(6, table.Sum(r => r.Wins));
        Assert.Equal([1, 2, 3, 4], table.Select(r => r.Rank));
    }

    [Fact]
    public async Task TiesAndOutOfRangeScoresAreRejected()
    {
        var (admin, orgId) = await NewOrgAsync();
        var (season, _) = await SeasonWithTeamsAsync(admin, orgId, 2);
        var league = await ReadAsync<CompetitionDto>(await admin.PostAsJsonAsync($"/api/v1/organizations/{orgId}/seasons/{season.Id}/leagues",
            new CreateLeagueRequest("L", GameFormat.ThreeOnThree, ScoringSystem.Street, 10, 2, null), Json));
        var fixtures = await ReadAsync<List<FixtureDto>>(await admin.PostAsync($"/api/v1/organizations/{orgId}/competitions/{league.Id}/schedule", null));
        Assert.Equal(2, fixtures.Count); // two legs, home and away swapped
        Assert.Equal(fixtures[0].HomeTeamId, fixtures[1].AwayTeamId);

        var url = $"/api/v1/organizations/{orgId}/fixtures/{fixtures[0].Id}/result";
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PutAsJsonAsync(url, new RecordResultRequest(21, 21), Json)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PutAsJsonAsync(url, new RecordResultRequest(-1, 5), Json)).StatusCode);
    }

    [Fact]
    public async Task ClosedSeasonIsReadOnlyAndCannotReopen()
    {
        var (admin, orgId) = await NewOrgAsync();
        var (season, teams) = await SeasonWithTeamsAsync(admin, orgId, 2);
        await ReadAsync<SeasonDto>(await admin.PutAsJsonAsync($"/api/v1/organizations/{orgId}/seasons/{season.Id}/status", new ChangeSeasonStatusRequest(SeasonStatus.Closed), Json));

        var reopen = await admin.PutAsJsonAsync($"/api/v1/organizations/{orgId}/seasons/{season.Id}/status", new ChangeSeasonStatusRequest(SeasonStatus.Active), Json);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, reopen.StatusCode);
        var roster = await admin.PutAsJsonAsync($"/api/v1/organizations/{orgId}/seasons/{season.Id}/teams/{teams[0].Id}/roster", new SetRosterRequest([]), Json);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, roster.StatusCode);
    }

    [Fact]
    public async Task RostersValidatePlayersAndKeepOneTeamPerPlayer()
    {
        var (admin, orgId) = await NewOrgAsync();
        var (season, teams) = await SeasonWithTeamsAsync(admin, orgId, 2);
        var p1 = await ReadAsync<PlayerDto>(await admin.PostAsJsonAsync($"/api/v1/organizations/{orgId}/players", new UpsertPlayerRequest("Dana", null, Position.PG, 175), Json));
        var p2 = await ReadAsync<PlayerDto>(await admin.PostAsJsonAsync($"/api/v1/organizations/{orgId}/players", new UpsertPlayerRequest("Noa", "Nono", Position.C, 190), Json));
        var url0 = $"/api/v1/organizations/{orgId}/seasons/{season.Id}/teams/{teams[0].Id}/roster";
        var url1 = $"/api/v1/organizations/{orgId}/seasons/{season.Id}/teams/{teams[1].Id}/roster";

        var team = await ReadAsync<SeasonTeamDto>(await admin.PutAsJsonAsync(url0, new SetRosterRequest([new(p1.Id, 7), new(p2.Id, 12)]), Json));
        Assert.Equal(2, team.Roster.Count);
        // Saving again with a change keeps the same entries (no duplicate-key error).
        team = await ReadAsync<SeasonTeamDto>(await admin.PutAsJsonAsync(url0, new SetRosterRequest([new(p1.Id, 8)]), Json));
        Assert.Equal(8, Assert.Single(team.Roster).JerseyNumber);

        Assert.Equal(HttpStatusCode.Conflict, (await admin.PutAsJsonAsync(url1, new SetRosterRequest([new(p1.Id, 1)]), Json)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PutAsJsonAsync(url1, new SetRosterRequest([new(p2.Id, 5), new(p2.Id, 6)]), Json)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await admin.PutAsJsonAsync(url1, new SetRosterRequest([new(Guid.NewGuid(), 5)]), Json)).StatusCode);
    }

    [Fact]
    public async Task AnotherOrganizationCannotTouchThisLeague()
    {
        var (admin, orgId) = await NewOrgAsync();
        var (season, _) = await SeasonWithTeamsAsync(admin, orgId, 2);
        var league = await ReadAsync<CompetitionDto>(await admin.PostAsJsonAsync($"/api/v1/organizations/{orgId}/seasons/{season.Id}/leagues",
            new CreateLeagueRequest("L", GameFormat.FiveOnFive, ScoringSystem.Classic, 40, 1, null), Json));
        var fixture = (await ReadAsync<List<FixtureDto>>(await admin.PostAsync($"/api/v1/organizations/{orgId}/competitions/{league.Id}/schedule", null)))[0];

        // An admin of a different organization, using their own org id with this fixture's id.
        var (other, otherOrg) = await NewOrgAsync();
        var hijack = await other.PutAsJsonAsync($"/api/v1/organizations/{otherOrg}/fixtures/{fixture.Id}/result", new RecordResultRequest(99, 0), Json);
        Assert.Equal(HttpStatusCode.NotFound, hijack.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await other.GetAsync($"/api/v1/organizations/{otherOrg}/competitions/{league.Id}/standings")).StatusCode);
    }
}
