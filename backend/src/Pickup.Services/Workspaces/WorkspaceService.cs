using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

using Pickup.Core.Abstractions;
using Pickup.Core.Dtos;
using Pickup.Core.Entities;
using Pickup.Core.Enums;
using Pickup.Core.Exceptions;
using Pickup.Services.Organizations;

using Pickup.Services.League;

namespace Pickup.Services.Workspaces;

/// <summary>Reads and saves a team's data document (players, sessions, games, stats).</summary>
public interface IWorkspaceService
{
    /// <summary>The saved data. When the caller already has the saved version (<paramref name="since"/>), the data is left out.</summary>
    Task<WorkspaceDto> GetAsync(Guid userId, Guid organizationId, long? since, CancellationToken ct);

    /// <summary>Saves the data and returns the new version; the data is not echoed back.</summary>
    Task<WorkspaceDto> SaveAsync(Guid userId, Guid organizationId, SaveWorkspaceRequest request, CancellationToken ct);

    /// <summary>The earlier copies a team manager can put back, newest first.</summary>
    Task<IReadOnlyList<WorkspaceSnapshotDto>> ListSnapshotsAsync(Guid userId, Guid organizationId, CancellationToken ct);

    /// <summary>Puts an earlier copy back as a new version; the replaced data is kept as a copy, so it can be undone.</summary>
    Task<WorkspaceDto> RestoreAsync(Guid userId, Guid organizationId, Guid snapshotId, RestoreWorkspaceRequest request, CancellationToken ct);

    /// <summary>Sets (or, with null, removes) one player's photo, by the same rules as editing that player.</summary>
    Task SetPhotoAsync(Guid userId, Guid organizationId, string playerRef, string? dataUrl, CancellationToken ct);

    /// <summary>
    /// Moves the leagues still saved inside every team's data into the competition tables (stage 5, once at
    /// startup). A copy of each team's data is kept first, so it can be put back. Returns what could not move.
    /// </summary>
    /// <summary>The teams whose data still holds leagues (stage 5's move at startup).</summary>
    Task<IReadOnlyList<Guid>> ListTeamsWithLeaguesAsync(CancellationToken ct);

    /// <summary>Moves one team's leagues out of its data, all at once or not at all. The startup runs it per team, each in its own scope.</summary>
    Task<IReadOnlyList<string>> MoveLeaguesOutOfTeamDataAsync(Guid organizationId, CancellationToken ct);
}

internal sealed class WorkspaceService(
    IWorkspaceRepository workspaces,
    IOrganizationRepository organizations,
    IUserRepository users,
    IPeopleRepository people,
    IOrgAccess access,
    IUnitOfWork unitOfWork,
    IClock clock,
    IAppLeagueService leagues) : IWorkspaceService
{
    /// <summary>Who the moving of leagues out of the team data is credited to in its copies.</summary>
    private const string LeagueMoveName = "העברת ליגות לשרת";

    /// <summary>Putting an earlier copy back overwrites everyone's latest work, so it is the team manager's call.</summary>
    public const OrgRole RestoreRole = OrgRole.TeamManager;

    /// <summary>
    /// Every member can see and save the team's data: any player may record a game. Who records which game at a
    /// time is settled by the recorder lock (GameRecorderService); finer rules (leagues, members) live in the app.
    /// </summary>
    public const OrgRole ReadRole = OrgRole.Player;
    public const OrgRole WriteRole = OrgRole.Player;

    public async Task<WorkspaceDto> GetAsync(Guid userId, Guid organizationId, long? since, CancellationToken ct)
    {
        await access.RequireAsync(organizationId, userId, ReadRole, ct);
        // Phones watching a live game ask every few seconds; most of the time nothing changed, and the data with all
        // the photos can be megabytes.
        if (since is > 0 && await workspaces.GetVersionAsync(organizationId, ct) == since)
        {
            return new WorkspaceDto(since.Value, null, null);
        }

        var workspace = await workspaces.GetAsync(organizationId, ct);
        return workspace is null ? new WorkspaceDto(0, null, null) : await ToDtoAsync(workspace, ct);
    }

    public async Task<WorkspaceDto> SaveAsync(Guid userId, Guid organizationId, SaveWorkspaceRequest request, CancellationToken ct)
    {
        var caller = await access.RequireAsync(organizationId, userId, WriteRole, ct);

        // The server does not know the app's inner shape, but it does insist on an object of bounded size:
        // that keeps one team from filling the database and keeps the column parseable as jsonb.
        if (request.Data.ValueKind != JsonValueKind.Object)
        {
            throw new RequestValidationException(new Dictionary<string, string[]> { ["data"] = ["Data must be a JSON object."] });
        }

        var json = request.Data.GetRawText();
        var size = Encoding.UTF8.GetByteCount(json);
        if (size > TeamWorkspace.MaxBytes)
        {
            throw new RequestValidationException(new Dictionary<string, string[]> { ["data"] = ["Data is too large."] });
        }

        EnsureCollectionsWellFormed(request.Data);

        // Photos travel apart (SetPhotoAsync). A save that still carries them (an app from before) is applied as
        // photo changes; one without them leaves the photos as they are.
        var sentPhotos = request.Data.TryGetProperty(PhotosProperty, out var photosElement) ? ReadPhotos(photosElement) : null;
        var document = WithoutPhotos(request.Data);
        EnsureMatchesAppSchema(document);

        var workspace = await workspaces.GetAsync(organizationId, ct);
        var currentVersion = workspace?.Version ?? 0;
        if (request.BaseVersion != currentVersion)
        {
            throw new ConflictException($"The team data changed on another device (version {currentVersion}). Load it first.");
        }

        // Loaded only for a save that carries photos: today's app never does, and it saves every few seconds.
        var photos = sentPhotos is null
            ? []
            : (await workspaces.ListPhotosAsync(organizationId, ct)).ToDictionary(p => p.PlayerRef, StringComparer.Ordinal);
        if (workspace is not null)
        {
            await EnsureOwnPlayersUntouchedAsync(caller, workspace.Data, request.Data, r => photos.GetValueOrDefault(r)?.DataUrl, r => sentPhotos?.GetValueOrDefault(r), ct);
            await EnsureNoRemovedPlayerBroughtBackAsync(caller, workspace.Data, request.Data, ct);
        }

        if (sentPhotos is not null)
        {
            ApplyPhotos(organizationId, photos, sentPhotos);
        }

        // Only a league manager adds leagues. Anyone else's new or changed league never reaches the stored data,
        // where a later move (at startup it may make leagues) would turn it into a competition.
        if (caller.Role < AppLeagueService.ManageRole)
        {
            using var storedDoc = workspace is null ? null : JsonDocument.Parse(workspace.Data);
            if (await leagues.WithoutLeaguesOnlyManagersAddAsync(organizationId, document, storedDoc?.RootElement, ct) is { } allowed)
            {
                document = allowed;
            }
        }

        var stored = document.GetRawText();
        var storedSize = Encoding.UTF8.GetByteCount(stored);
        var saverName = await NameOfAsync(userId, ct);
        if (workspace is null)
        {
            workspace = new TeamWorkspace { OrganizationId = organizationId };
            workspaces.Add(workspace);
        }
        else
        {
            await KeepCopyAsync(workspace, force: false, ct);
        }

        Write(workspace, stored, storedSize, currentVersion + 1, userId, saverName);
        await unitOfWork.InTransactionAsync(async () =>
        {
            await MirrorAsync(organizationId, document, ct);
            await unitOfWork.SaveChangesAsync(ct);
        }, ct);
        await MoveLeaguesAsync(workspace, document, caller.Role >= AppLeagueService.ManageRole, ct);
        return new WorkspaceDto(workspace.Version, null, workspace.UpdatedAt);
    }

    public Task<IReadOnlyList<Guid>> ListTeamsWithLeaguesAsync(CancellationToken ct) => workspaces.ListWithLeaguesAsync(ct);

    public async Task<IReadOnlyList<string>> MoveLeaguesOutOfTeamDataAsync(Guid organizationId, CancellationToken ct)
    {
        var workspace = await workspaces.GetAsync(organizationId, ct);
        if (workspace is null)
        {
            return [];
        }

        using var document = JsonDocument.Parse(workspace.Data);
        IReadOnlyList<string> problems = [];
        await unitOfWork.InTransactionAsync(async () =>
        {
            await KeepCopyAsync(workspace, force: true, ct);

            // A new version, so every phone loads the data without its leagues and takes them from the server.
            workspace.Version++;
            workspace.UpdatedAt = clock.UtcNow;
            workspace.UpdatedByUserId = null;
            workspace.UpdatedByName = LeagueMoveName;

            // Data last saved before players and saved teams had rows of their own gets them first, so the leagues
            // point at the real teams and their events at the real players.
            await MirrorAsync(organizationId, document.RootElement, ct);
            await unitOfWork.SaveChangesAsync(ct);
            problems = [.. (await MoveLeaguesAsync(workspace, document.RootElement, mayCreate: true, ct)).Select(p => $"Team {organizationId}: {p}")];
            await unitOfWork.SaveChangesAsync(ct);
        }, ct);
        return problems;
    }

    /// <summary>
    /// Leagues saved inside the team's data move to the competition tables (stage 5), and the data is saved without
    /// them in the same version: the phones that read it next get leagues from the server. The save before this is
    /// already committed, so a league that can't move only stays where it was.
    /// </summary>
    private async Task<IReadOnlyList<string>> MoveLeaguesAsync(TeamWorkspace workspace, JsonElement document, bool mayCreate, CancellationToken ct)
    {
        var result = await leagues.ImportFromTeamDataAsync(workspace.OrganizationId, document, mayCreate, ct);
        if (result.Document is { } without)
        {
            var json = without.GetRawText();
            workspace.Data = json;
            workspace.SizeBytes = Encoding.UTF8.GetByteCount(json);
            await unitOfWork.SaveChangesAsync(ct);
        }

        return result.Problems;
    }

    public async Task SetPhotoAsync(Guid userId, Guid organizationId, string playerRef, string? dataUrl, CancellationToken ct)
    {
        var caller = await access.RequireAsync(organizationId, userId, WriteRole, ct);
        if (playerRef.Length is 0 or > MaxIdLength)
        {
            throw Invalid("playerRef", "Unknown player.");
        }

        if (dataUrl is not null && !IsPhoto(dataUrl))
        {
            throw Invalid("dataUrl", $"A photo is a JPEG data URL of at most {TeamPlayerPhoto.MaxLength} characters.");
        }

        // The same rules as changing the player in a save: someone's own player is theirs, and below team manager a
        // member with an approved player of their own changes only that one. A player not saved yet is free.
        var workspace = await workspaces.GetAsync(organizationId, ct);
        if (workspace is not null)
        {
            using var doc = JsonDocument.Parse(workspace.Data);
            if (PlayersById(doc.RootElement).ContainsKey(playerRef))
            {
                var owner = (await organizations.ListMembersWithPlayerAsync(organizationId, ct))
                    .FirstOrDefault(m => m.PlayerApproved && m.PlayerRef == playerRef && m.UserId != userId);
                if (owner is not null)
                {
                    throw new ForbiddenException($"Only {owner.FullName} can edit their own player.");
                }

                if (caller.PlayerApproved && caller.PlayerRef is not null && caller.PlayerRef != playerRef && caller.Role < EditUnclaimedPlayersWithOwnRole)
                {
                    throw new ForbiddenException("You can edit only your own player.");
                }
            }
        }

        var photo = await workspaces.GetPhotoAsync(organizationId, playerRef, ct);
        if (dataUrl is not null)
        {
            await EnsurePhotoRoomAsync(organizationId, workspace, playerRef, photo is null ? 0 : photo.DataUrl.Length, dataUrl.Length, ct);
        }

        if (dataUrl is null)
        {
            if (photo is not null)
            {
                workspaces.RemovePhoto(photo);
            }
        }
        else if (photo is null)
        {
            workspaces.AddPhoto(new TeamPlayerPhoto { OrganizationId = organizationId, PlayerRef = playerRef, DataUrl = dataUrl, UpdatedAt = clock.UtcNow });
        }
        else if (photo.DataUrl != dataUrl)
        {
            photo.DataUrl = dataUrl;
            photo.UpdatedAt = clock.UtcNow;
        }

        await unitOfWork.SaveChangesAsync(ct);
    }

    private const string PhotosProperty = "photos";

    /// <summary>
    /// A team's photos are bounded in number and total size, so loading them with the team's data stays cheap. Photos
    /// of players no longer in the saved data (a player removed, or a photo sent for a player never saved) give way
    /// first; a photo for a player not saved yet still counts, so it cannot grow the set past the limit either.
    /// </summary>
    private async Task EnsurePhotoRoomAsync(Guid organizationId, TeamWorkspace? workspace, string playerRef, int replacedLength, int newLength, CancellationToken ct)
    {
        var (count, length) = await workspaces.PhotoUsageAsync(organizationId, ct);
        bool Fits() => (replacedLength > 0 || count < TeamPlayerPhoto.MaxPerTeam) && length - replacedLength + newLength <= TeamPlayerPhoto.MaxTotalLength;
        if (Fits())
        {
            return;
        }

        var saved = new HashSet<string>(StringComparer.Ordinal);
        if (workspace is not null)
        {
            using var doc = JsonDocument.Parse(workspace.Data);
            saved.UnionWith(PlayersById(doc.RootElement).Keys);
        }

        var orphans = (await workspaces.ListPhotoRefsAsync(organizationId, ct)).Where(r => r != playerRef && !saved.Contains(r)).ToList();
        if (orphans.Count > 0)
        {
            await workspaces.DeletePhotosAsync(organizationId, orphans, ct);
            (count, length) = await workspaces.PhotoUsageAsync(organizationId, ct);
        }

        if (!Fits())
        {
            throw Invalid("dataUrl", $"A team keeps at most {TeamPlayerPhoto.MaxPerTeam} photos of {TeamPlayerPhoto.MaxTotalLength / 1_000_000} MB in all.");
        }
    }

    private static bool IsPhoto(string value) =>
        value.Length <= TeamPlayerPhoto.MaxLength && value.StartsWith(TeamPlayerPhoto.Prefix, StringComparison.Ordinal);

    private static Dictionary<string, string> ReadPhotos(JsonElement photos)
    {
        var map = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var p in photos.EnumerateObject())
        {
            if (p.Name.Length is 0 or > MaxIdLength || p.Value.ValueKind != JsonValueKind.String || !IsPhoto(p.Value.GetString()!))
            {
                throw Invalid("photos", $"/photos/{p.Name}: a photo is a JPEG data URL of at most {TeamPlayerPhoto.MaxLength} characters.");
            }

            map[p.Name] = p.Value.GetString()!;
        }

        if (map.Count > TeamPlayerPhoto.MaxPerTeam || map.Values.Sum(v => (long)v.Length) > TeamPlayerPhoto.MaxTotalLength)
        {
            throw Invalid("photos", $"A team keeps at most {TeamPlayerPhoto.MaxPerTeam} photos of {TeamPlayerPhoto.MaxTotalLength / 1_000_000} MB in all.");
        }

        return map;
    }

    /// <summary>The photos a save from an older app carries: the full set, so a missing one was removed.</summary>
    private void ApplyPhotos(Guid organizationId, Dictionary<string, TeamPlayerPhoto> current, Dictionary<string, string> sent)
    {
        foreach (var (playerRef, photo) in current)
        {
            if (!sent.ContainsKey(playerRef))
            {
                workspaces.RemovePhoto(photo);
            }
        }

        foreach (var (playerRef, dataUrl) in sent)
        {
            if (current.TryGetValue(playerRef, out var photo))
            {
                if (photo.DataUrl != dataUrl)
                {
                    photo.DataUrl = dataUrl;
                    photo.UpdatedAt = clock.UtcNow;
                }
            }
            else
            {
                workspaces.AddPhoto(new TeamPlayerPhoto { OrganizationId = organizationId, PlayerRef = playerRef, DataUrl = dataUrl, UpdatedAt = clock.UtcNow });
            }
        }
    }

    /// <summary>The document as stored: everything but the photos, which live in their own table.</summary>
    private static JsonElement WithoutPhotos(JsonElement data)
    {
        if (!data.TryGetProperty(PhotosProperty, out _))
        {
            return data;
        }

        var node = JsonNode.Parse(data.GetRawText())!.AsObject();
        node.Remove(PhotosProperty);
        return JsonElement.Parse(node.ToJsonString());
    }

    public async Task<IReadOnlyList<WorkspaceSnapshotDto>> ListSnapshotsAsync(Guid userId, Guid organizationId, CancellationToken ct)
    {
        await access.RequireAsync(organizationId, userId, RestoreRole, ct);
        return [.. (await workspaces.ListSnapshotsAsync(organizationId, ct)).Select(s => new WorkspaceSnapshotDto(s.Id, s.Version, s.SavedAt, s.SavedByName, s.SizeBytes))];
    }

    public async Task<WorkspaceDto> RestoreAsync(Guid userId, Guid organizationId, Guid snapshotId, RestoreWorkspaceRequest request, CancellationToken ct)
    {
        var caller = await access.RequireAsync(organizationId, userId, RestoreRole, ct);
        var snapshot = await workspaces.GetSnapshotAsync(organizationId, snapshotId, ct)
            ?? throw new NotFoundException(nameof(TeamWorkspaceSnapshot), snapshotId);
        var workspace = await workspaces.GetAsync(organizationId, ct)
            ?? throw new NotFoundException(nameof(TeamWorkspace), organizationId);
        if (request.BaseVersion != workspace.Version)
        {
            throw new ConflictException($"The team data changed on another device (version {workspace.Version}). Load it first.");
        }

        var json = await KeepOwnedPlayersAsync(caller, workspace.Data, snapshot.Data, ct);
        using (var restored = JsonDocument.Parse(json))
        {
            // A copy passed the checks when it was saved, but the app's format may have moved on since.
            // Photos are not part of the copies: they stay as they are now.
            var document = WithoutPhotos(restored.RootElement);
            EnsureCollectionsWellFormed(document);
            EnsureMatchesAppSchema(document);
            json = document.GetRawText();
        }

        var size = Encoding.UTF8.GetByteCount(json);
        if (size > TeamWorkspace.MaxBytes)
        {
            throw new RequestValidationException(new Dictionary<string, string[]> { ["data"] = ["Data is too large."] });
        }

        var name = await NameOfAsync(userId, ct);
        await KeepCopyAsync(workspace, force: true, ct);
        Write(workspace, json, size, workspace.Version + 1, userId, name);
        await unitOfWork.InTransactionAsync(async () =>
        {
            using var restoredDoc = JsonDocument.Parse(json);
            await MirrorAsync(organizationId, restoredDoc.RootElement, ct);
            await unitOfWork.SaveChangesAsync(ct);
        }, ct);

        // A copy from before the move holds leagues: the server's competitions are newer, so they only leave the data.
        using (var restoredDoc = JsonDocument.Parse(json))
        {
            await MoveLeaguesAsync(workspace, restoredDoc.RootElement, mayCreate: false, ct);
        }

        return await ToDtoAsync(workspace, ct);
    }

    /// <summary>
    /// Mirrors the document's players and saved teams as rows, in the same transaction as the save (the caller's).
    /// Club names are unique among clubs in use, and the database checks that row by row, so when a club leaves,
    /// comes back or is renamed, the names are first freed in one step (the clubs that leave are marked removed,
    /// the ones that are renamed get a placeholder) and the final names are written by the caller's save.
    /// </summary>
    private async Task MirrorAsync(Guid organizationId, JsonElement document, CancellationToken ct)
    {
        var players = await people.ListMirroredPlayersAsync(organizationId, ct);
        var clubs = await people.ListAllClubsTrackedAsync(organizationId, ct);
        var before = clubs.ToDictionary(c => c.Id, c => (c.Name, c.RemovedAt));
        var (newPlayers, newClubs) = WorkspaceMirror.Apply(organizationId, document, players, clubs, clock.UtcNow);
        newPlayers.ForEach(people.Add);

        // A record that left the document is kept only while league history refers to it; the rest are deleted, so
        // saves that keep replacing ids cannot pile up rows (and every later save would load them again).
        var goneClubs = clubs.Where(c => c.AppRef is not null && c.RemovedAt is not null).ToList();
        var keptClubs = (await people.ReferencedClubIdsAsync([.. goneClubs.Select(c => c.Id)], ct)).ToHashSet();
        foreach (var club in goneClubs.Where(c => !keptClubs.Contains(c.Id)))
        {
            people.Remove(club);
        }

        var gonePlayers = players.Where(p => p.RemovedAt is not null).ToList();
        var keptPlayers = (await people.ReferencedPlayerIdsAsync([.. gonePlayers.Select(p => p.Id)], ct)).ToHashSet();
        foreach (var player in gonePlayers.Where(p => !keptPlayers.Contains(p.Id)))
        {
            people.Remove(player);
        }

        var taking = clubs.Where(c => c.RemovedAt is null && (before[c.Id].RemovedAt is not null || before[c.Id].Name != c.Name)).ToList();
        var leaving = clubs.Any(c => c.RemovedAt is not null && before[c.Id].RemovedAt is null);
        if (taking.Count > 0 || (leaving && newClubs.Count > 0))
        {
            var final = taking.ToDictionary(c => c, c => c.Name);
            foreach (var club in taking)
            {
                if (before[club.Id].RemovedAt is { } removedAt)
                {
                    club.RemovedAt = removedAt;
                    club.Name = before[club.Id].Name;
                }
                else
                {
                    club.Name = WorkspaceMirror.Placeholder(club);
                }
            }

            await unitOfWork.SaveChangesAsync(ct);
            foreach (var (club, name) in final)
            {
                club.RemovedAt = null;
                club.Name = name;
            }
        }

        newClubs.ForEach(people.Add);
    }

    private void Write(TeamWorkspace workspace, string json, int size, long version, Guid userId, string name)
    {
        // Version is also the EF concurrency token, so a save racing this one between the read and the write
        // fails with a concurrency error (409) instead of overwriting.
        workspace.Data = json;
        workspace.SizeBytes = size;
        workspace.Version = version;
        workspace.UpdatedAt = clock.UtcNow;
        workspace.UpdatedByUserId = userId;
        workspace.UpdatedByName = name;
    }

    private async Task<string> NameOfAsync(Guid userId, CancellationToken ct) =>
        (await users.GetByIdAsync(userId, ct))?.FullName ?? string.Empty;

    /// <summary>
    /// Keeps the version about to be replaced as a copy. The app saves every few seconds during a game, so a copy is
    /// taken only when the newest one is at least <see cref="TeamWorkspaceSnapshot.Every"/> old (always before a
    /// restore, so a restore can itself be undone); only the newest <see cref="TeamWorkspaceSnapshot.Keep"/> stay.
    /// </summary>
    private async Task KeepCopyAsync(TeamWorkspace current, bool force, CancellationToken ct)
    {
        var now = clock.UtcNow;
        var copies = await workspaces.ListSnapshotsAsync(current.OrganizationId, ct);
        if (copies.Any(c => c.Version == current.Version) || (!force && copies.Count > 0 && now - copies[0].TakenAt < TeamWorkspaceSnapshot.Every))
        {
            return;
        }

        workspaces.AddSnapshot(new TeamWorkspaceSnapshot
        {
            Id = Guid.NewGuid(),
            OrganizationId = current.OrganizationId,
            Version = current.Version,
            Data = current.Data,
            SizeBytes = current.SizeBytes,
            SavedAt = current.UpdatedAt,
            SavedByName = current.UpdatedByName,
            SavedByUserId = current.UpdatedByUserId,
            TakenAt = now,
        });
        foreach (var old in copies.Skip(TeamWorkspaceSnapshot.Keep - 1))
        {
            workspaces.RemoveSnapshot(old.Id);
        }
    }

    /// <summary>
    /// A restore must not undo what only a player's owner may change: every approved player of another member keeps
    /// its current record (and comes back if the copy predates it). The rest of the copy is put back as is.
    /// </summary>
    private async Task<string> KeepOwnedPlayersAsync(Membership caller, string currentJson, string copyJson, CancellationToken ct)
    {
        var owned = (await organizations.ListMembersWithPlayerAsync(caller.OrganizationId, ct))
            .Where(m => m.PlayerApproved && m.PlayerRef is not null && m.UserId != caller.UserId)
            .Select(m => m.PlayerRef!)
            .ToHashSet(StringComparer.Ordinal);
        if (owned.Count == 0)
        {
            return copyJson;
        }

        var current = JsonNode.Parse(currentJson)!.AsObject();
        var copy = JsonNode.Parse(copyJson)!.AsObject();
        var nowPlayers = current["players"] as JsonArray ?? [];
        if (copy["players"] is not JsonArray players)
        {
            players = [];
            copy["players"] = players;
        }

        foreach (var playerRef in owned)
        {
            var now = nowPlayers.OfType<JsonObject>().FirstOrDefault(p => IdOf(p) == playerRef);
            if (now is null)
            {
                continue;
            }

            var index = players.Select((p, i) => (p, i)).FirstOrDefault(x => x.p is JsonObject o && IdOf(o) == playerRef, (null, -1)).i;
            if (index >= 0)
            {
                players[index] = now.DeepClone();
            }
            else
            {
                players.Add(now.DeepClone());
            }
        }

        return copy.ToJsonString();
    }

    private static string? IdOf(JsonObject player) =>
        player["id"] is JsonValue id && id.TryGetValue<string>(out var value) ? value : null;

    /// <summary>The whole document, every field, by the rules the app loads it with (see <see cref="TeamDataSchema"/>).</summary>
    private static void EnsureMatchesAppSchema(JsonElement data)
    {
        // The stored document leaves the photos out (they are checked one by one); the app's schema expects the key.
        if (!data.TryGetProperty(PhotosProperty, out _))
        {
            var node = JsonNode.Parse(data.GetRawText())!.AsObject();
            node[PhotosProperty] = new JsonObject();
            data = JsonElement.Parse(node.ToJsonString());
        }

        var problems = TeamDataSchema.Check(data);
        if (problems.Count > 0)
        {
            throw new RequestValidationException(new Dictionary<string, string[]> { ["data"] = [.. problems] });
        }
    }

    /// <summary>A team manager may remove a member's player from the team, but not change it.</summary>
    public const OrgRole RemoveLinkedPlayerRole = OrgRole.TeamManager;

    /// <summary>
    /// A player's level ("skill") steers the balanced split, so coaches set it, for every player: an owner rating
    /// themselves would tilt the teams.
    /// </summary>
    public const OrgRole SetSkillRole = OrgRole.Coach;

    /// <summary>
    /// Someone whose own player is approved edits only that player, unless they manage the team: a team manager
    /// keeps editing the players nobody owns (Eden, 2026-12-20).
    /// </summary>
    public const OrgRole EditUnclaimedPlayersWithOwnRole = OrgRole.TeamManager;

    private const string SkillProperty = "skill";

    /// <summary>
    /// A player whose profile a manager approved belongs to that person: nobody else may change it or its photo,
    /// except its level, which is the coaches'. Below team manager, someone whose own player is approved edits only
    /// that player, and removing anyone else's player takes a team manager. The rest of the document stays free for every member.
    /// </summary>
    private async Task EnsureOwnPlayersUntouchedAsync(
        Membership caller, string oldJson, JsonElement next, Func<string, string?> photoBefore, Func<string, string?> photoAfter, CancellationToken ct)
    {
        var owned = (await organizations.ListMembersWithPlayerAsync(caller.OrganizationId, ct))
            .Where(m => m.PlayerApproved && m.PlayerRef is not null && m.UserId != caller.UserId)
            .ToDictionary(m => m.PlayerRef!, m => m.FullName, StringComparer.Ordinal);
        var ownOnly = caller.PlayerApproved && caller.PlayerRef is not null && caller.Role < EditUnclaimedPlayersWithOwnRole;
        var canSetSkill = caller.Role >= SetSkillRole;
        if (owned.Count == 0 && !ownOnly && canSetSkill)
        {
            return;
        }

        using var old = JsonDocument.Parse(oldJson);
        var before = PlayersById(old.RootElement);
        var after = PlayersById(next);
        foreach (var (playerRef, was) in before)
        {
            var ownerName = owned.GetValueOrDefault(playerRef);
            var guarded = ownerName is not null || (ownOnly && playerRef != caller.PlayerRef);
            if (!after.TryGetValue(playerRef, out var now))
            {
                if (guarded && caller.Role < RemoveLinkedPlayerRole)
                {
                    throw new ForbiddenException(ownerName is not null ? $"Only a team manager can remove {ownerName}'s player." : "Only a team manager can remove other players.");
                }

                continue;
            }

            var detailsChanged = !EqualIgnoring(was, now, SkillProperty)
                || !string.Equals(photoBefore(playerRef), photoAfter(playerRef), StringComparison.Ordinal);
            if (guarded && detailsChanged)
            {
                throw new ForbiddenException(ownerName is not null ? $"Only {ownerName} can edit their own player." : "You can edit only your own player.");
            }

            if (!canSetSkill && !SameProperty(was, now, SkillProperty))
            {
                throw new ForbiddenException("Only a coach can change a player's level.");
            }
        }
    }

    /// <summary>
    /// A player that left the document can come back under its old id only through a team manager when it is
    /// someone's approved player, or when league history still keeps its row (the row would take the new details,
    /// and every roster and game that shows it would show them). Below that, a member adds players under new ids.
    /// </summary>
    private async Task EnsureNoRemovedPlayerBroughtBackAsync(Membership caller, string oldJson, JsonElement next, CancellationToken ct)
    {
        if (caller.Role >= RemoveLinkedPlayerRole)
        {
            return;
        }

        using var old = JsonDocument.Parse(oldJson);
        var before = PlayersById(old.RootElement);
        var added = PlayersById(next).Keys.Where(id => !before.ContainsKey(id)).ToHashSet(StringComparer.Ordinal);
        if (added.Count == 0)
        {
            return;
        }

        var owner = (await organizations.ListMembersWithPlayerAsync(caller.OrganizationId, ct))
            .FirstOrDefault(m => m.PlayerApproved && m.PlayerRef is not null && m.UserId != caller.UserId && added.Contains(m.PlayerRef));
        if (owner is not null)
        {
            throw new ForbiddenException($"Only a team manager can bring back {owner.FullName}'s player.");
        }

        if ((await people.ListMirroredPlayersAsync(caller.OrganizationId, ct)).Any(p => p.RemovedAt is not null && added.Contains(p.AppRef!)))
        {
            throw new ForbiddenException("Only a team manager can bring back a removed player. Add them as a new player instead.");
        }
    }

    /// <summary>The app's record lists; each record carries a string id.</summary>
    private static readonly string[] Collections = ["players", "teams", "nights", "games", "leagues"];

    private const int MaxIdLength = 64;

    /// <summary>
    /// The lists the app keeps must be lists of records with distinct ids. Every phone of the team loads this
    /// document, so a malformed one would stop all of them; and a player listed twice under one id would slip an
    /// edit to someone's own player past the owner check, which compares one copy (QA 2026-12-20).
    /// </summary>
    private static void EnsureCollectionsWellFormed(JsonElement data)
    {
        foreach (var name in Collections)
        {
            if (!data.TryGetProperty(name, out var list))
            {
                continue;
            }

            if (list.ValueKind != JsonValueKind.Array)
            {
                throw Invalid(name, $"{name} must be a list.");
            }

            var ids = new HashSet<string>(StringComparer.Ordinal);
            foreach (var item in list.EnumerateArray())
            {
                if (item.ValueKind != JsonValueKind.Object || !item.TryGetProperty("id", out var id) || id.ValueKind != JsonValueKind.String
                    || id.GetString() is not { Length: > 0 and <= MaxIdLength } value)
                {
                    throw Invalid(name, $"Every item in {name} needs an id.");
                }

                if (!ids.Add(value))
                {
                    throw Invalid(name, $"{name} lists the id {value} twice.");
                }
            }
        }

        if (data.TryGetProperty("photos", out var photos) && photos.ValueKind != JsonValueKind.Object)
        {
            throw Invalid("photos", "photos must be an object.");
        }
    }

    private static RequestValidationException Invalid(string field, string message) =>
        new(new Dictionary<string, string[]> { [field] = [message] });

    private static bool SameProperty(JsonElement a, JsonElement b, string name)
    {
        var hasA = a.TryGetProperty(name, out var va);
        var hasB = b.TryGetProperty(name, out var vb);
        return hasA == hasB && (!hasA || JsonElement.DeepEquals(va, vb));
    }

    /// <summary>Deep equality of two player objects, leaving one property out.</summary>
    private static bool EqualIgnoring(JsonElement a, JsonElement b, string ignored)
    {
        var left = a.EnumerateObject().Where(p => p.Name != ignored).ToList();
        var right = b.EnumerateObject().Where(p => p.Name != ignored).ToList();
        if (left.Count != right.Count)
        {
            return false;
        }

        var byName = new Dictionary<string, JsonElement>(StringComparer.Ordinal);
        foreach (var p in right)
        {
            byName[p.Name] = p.Value;
        }

        return left.All(p => byName.TryGetValue(p.Name, out var other) && JsonElement.DeepEquals(p.Value, other));
    }

    private static Dictionary<string, JsonElement> PlayersById(JsonElement root)
    {
        var map = new Dictionary<string, JsonElement>(StringComparer.Ordinal);
        if (root.ValueKind == JsonValueKind.Object && root.TryGetProperty("players", out var players) && players.ValueKind == JsonValueKind.Array)
        {
            foreach (var p in players.EnumerateArray())
            {
                if (p.ValueKind == JsonValueKind.Object && p.TryGetProperty("id", out var id) && id.ValueKind == JsonValueKind.String)
                {
                    map[id.GetString()!] = p;
                }
            }
        }

        return map;
    }

    /// <summary>The document with the team's photos put back in, the shape every app version loads.</summary>
    private async Task<WorkspaceDto> ToDtoAsync(TeamWorkspace workspace, CancellationToken ct)
    {
        var node = JsonNode.Parse(workspace.Data)!.AsObject();
        var photos = new JsonObject();
        foreach (var photo in (await workspaces.ListPhotosAsync(workspace.OrganizationId, ct)).OrderBy(p => p.PlayerRef, StringComparer.Ordinal))
        {
            photos[photo.PlayerRef] = photo.DataUrl;
        }

        node[PhotosProperty] = photos;
        return new WorkspaceDto(workspace.Version, JsonElement.Parse(node.ToJsonString()), workspace.UpdatedAt);
    }
}
