using System.Text.Json;

namespace Pickup.Core.Dtos;

/// <summary>Version 0 with no data means the account has never saved anything.</summary>
public sealed record WorkspaceDto(long Version, JsonElement? Data, DateTimeOffset? UpdatedAt);

/// <summary>BaseVersion is the version the client last read; the save is refused (409) if someone saved since.</summary>
public sealed record SaveWorkspaceRequest(long BaseVersion, JsonElement Data);
