using Pickup.Core.Dtos;
using Pickup.Core.Entities;

namespace Pickup.Api.IntegrationTests;

/// <summary>The consent a sign-up form sends: the current policy, by an adult or by a minor with a guardian's OK.</summary>
internal static class TestConsent
{
    public static readonly PrivacyConsent Adult = new(PrivacyPolicy.CurrentVersion, IsAdult: true, GuardianConsent: false);

    public static readonly PrivacyConsent MinorWithGuardian = new(PrivacyPolicy.CurrentVersion, IsAdult: false, GuardianConsent: true);
}
