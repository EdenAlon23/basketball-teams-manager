using System.Net;
using System.Net.Http.Json;

using Pickup.Api.Controllers;
using Pickup.Core.Dtos;

namespace Pickup.Api.IntegrationTests;

/// <summary>The app's crash reports (error monitoring without a third party).</summary>
public sealed class ClientErrorTests(PickupApiFactory factory) : IClassFixture<PickupApiFactory>
{
    [Fact]
    public async Task ACrashIsTakenFromASignedOutPage()
    {
        var client = factory.CreateClient();
        var response = await client.PostAsJsonAsync("/api/v1/client-errors", new ClientErrorReport("render", "x is undefined", "at Page (app.js:1:2)", "/leagues", 2), PickupApiFactory.Json);
        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
    }

    [Fact]
    public async Task AnOversizedOrEmptyReportIsRefused()
    {
        var client = factory.CreateClient();
        var huge = await client.PostAsJsonAsync("/api/v1/client-errors", new ClientErrorReport("error", new string('x', 501), null, null, null), PickupApiFactory.Json);
        var empty = await client.PostAsJsonAsync("/api/v1/client-errors", new ClientErrorReport("error", "", null, null, null), PickupApiFactory.Json);
        Assert.Equal((HttpStatusCode.BadRequest, HttpStatusCode.BadRequest), (huge.StatusCode, empty.StatusCode));
    }

    [Theory]
    [InlineData("/join/Zq3-secret-token", "/join/:id")]
    [InlineData("/rsvp/another-secret?x=1", "/rsvp/:id")]
    [InlineData("/nights/n1/summary", "/nights/:id/summary")]
    [InlineData("/Secret-Token-At-Root", "/*")]
    [InlineData(null, "/")]
    public void TheLogGetsTheRouteTemplateNeverALinksToken(string? path, string logged) =>
        Assert.Equal(logged, ClientErrorsController.Template(path));

    [Fact]
    public void AReportStaysOnOneLogLine()
    {
        Assert.Equal("boom  INFO: forged", ClientErrorsController.OneLine("boom\r\nINFO: forged"));
        Assert.Equal("abc", ClientErrorsController.OneLine("abcdef", 3));
    }
}
