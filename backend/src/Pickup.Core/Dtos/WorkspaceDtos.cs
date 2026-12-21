using System.Text.Json;

namespace Pickup.Core.Dtos;

/// <summary>Version 0 with no data means the account has never saved anything.</summary>
public sealed record WorkspaceDto(long Version, JsonElement? Data, DateTimeOffset? UpdatedAt);

/// <summary>BaseVersion is the version the client last read; the save is refused (409) if someone saved since.</summary>
public sealed record SaveWorkspaceRequest(long BaseVersion, JsonElement Data);

/// <summary>An earlier copy of the team's data, listed without its content.</summary>
public sealed record WorkspaceSnapshotDto(Guid Id, long Version, DateTimeOffset SavedAt, string SavedByName, int SizeBytes);

/// <summary>Puts an earlier copy back as a new version. BaseVersion guards against a save in between, as in a save.</summary>
public sealed record RestoreWorkspaceRequest(long BaseVersion);

/// <summary>Sets a player's photo: a JPEG data URL (data:image/jpeg;base64,...), as the app makes it.</summary>
public sealed record SetPlayerPhotoRequest(string DataUrl);

/// <summary>Who records a game. Active is false once the holder stopped sending heartbeats.</summary>
public sealed record GameRecorderDto(string GameId, Guid UserId, string DisplayName, DateTimeOffset HeartbeatAt, bool Active);

/// <summary>Takes (or keeps) the recorder role for a game. Force takes it from an active holder (coach and above).</summary>
public sealed record ClaimRecorderRequest(bool Force = false);
