using System.Text.Json;

using Pickup.Core.Entities;
using Pickup.Core.Enums;
using Pickup.Services.Workspaces;

namespace Pickup.Services.Tests;

/// <summary>Players and saved teams of the team's data are mirrored as rows, matched by the app's id.</summary>
public sealed class WorkspaceMirrorTests
{
    private static readonly Guid Org = Guid.NewGuid();
    private static readonly DateTimeOffset Now = new(2026, 12, 21, 18, 0, 0, TimeSpan.Zero);

    private static JsonElement Doc(string json) => JsonDocument.Parse(json).RootElement;

    [Fact]
    public void NewPlayersAndSavedTeamsBecomeRowsWithTheirFields()
    {
        var (players, clubs) = WorkspaceMirror.Apply(Org, Doc("""
            {"players":[{"id":"p1","name":"רוי","nickname":"הטיל","position":"PG","heightCm":182.6},{"id":"p2","name":"דני","position":"C","heightCm":null}],
             "teams":[{"id":"t1","name":"הכתומים","color":"orange","saved":true},{"id":"t2","name":"ערב","color":"blue","saved":false}]}
            """), [], [], Now);

        Assert.Equal(2, players.Count);
        var roy = players.Single(p => p.AppRef == "p1");
        Assert.Equal(("רוי", "הטיל", Position.PG, 183), (roy.FullName, roy.Nickname, roy.Position, roy.HeightCm));
        Assert.Null(players.Single(p => p.AppRef == "p2").HeightCm);
        var club = Assert.Single(clubs); // a session's shuffled team is not a club
        Assert.Equal(("t1", "הכתומים", "orange"), (club.AppRef, club.Name, club.Color));
    }

    [Fact]
    public void ExistingRowsFollowTheDocumentAndLeaversAreMarkedNotDeleted()
    {
        var roy = new Player { Id = Guid.NewGuid(), OrganizationId = Org, AppRef = "p1", FullName = "רוי" };
        var gone = new Player { Id = Guid.NewGuid(), OrganizationId = Org, AppRef = "p2", FullName = "דני" };
        var oldTeam = new Club { Id = Guid.NewGuid(), OrganizationId = Org, AppRef = "t1", Name = "הכתומים" };

        var (players, clubs) = WorkspaceMirror.Apply(Org, Doc("""{"players":[{"id":"p1","name":"רועי"}],"teams":[]}"""), [roy, gone], [oldTeam], Now);

        Assert.Empty(players);
        Assert.Empty(clubs);
        Assert.Equal("רועי", roy.FullName);
        Assert.Null(roy.RemovedAt);
        Assert.Equal(Now, gone.RemovedAt);
        Assert.Equal(Now, oldTeam.RemovedAt);

        // Coming back clears the mark and keeps the same row (league games may refer to it).
        WorkspaceMirror.Apply(Org, Doc("""{"players":[{"id":"p2","name":"דני"}]}"""), [roy, gone], [], Now.AddHours(1));
        Assert.Null(gone.RemovedAt);
        Assert.Equal(Now.AddHours(1), roy.RemovedAt);
    }

    [Fact]
    public void ClubNamesStayUniqueAmongClubsInUse()
    {
        var other = new Club { Id = Guid.NewGuid(), OrganizationId = Org, Name = "הכחולים" }; // made through the API
        var (_, clubs) = WorkspaceMirror.Apply(Org, Doc("""
            {"teams":[{"id":"t1","name":"הכחולים","color":"blue","saved":true},{"id":"t2","name":"הכחולים","color":"blue","saved":true}]}
            """), [], [other], Now);
        Assert.Equal(["הכחולים (2)", "הכחולים (3)"], clubs.Select(c => c.Name));

        // Once the name is free again the team gets it back.
        other.RemovedAt = Now;
        var t1 = clubs[0];
        WorkspaceMirror.Apply(Org, Doc("""{"teams":[{"id":"t1","name":"הכחולים","color":"blue","saved":true}]}"""), [], [other, .. clubs], Now);
        Assert.Equal("הכחולים", t1.Name);
        Assert.Equal(Now, clubs[1].RemovedAt);
    }
}
