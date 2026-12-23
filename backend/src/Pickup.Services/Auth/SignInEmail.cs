namespace Pickup.Services.Auth;

/// <summary>The sign-in code message. No link in it: a code can't be opened in the wrong browser or phished by a lookalike link.</summary>
internal static class SignInEmail
{
    public static (string Subject, string Text, string Html) Compose(string code, int minutes)
    {
        var subject = $"{code} הוא קוד הכניסה שלך לפיקאפ כדורסל";
        var text = $"קוד הכניסה שלך לפיקאפ כדורסל: {code}\nהקוד תקף ל-{minutes} דקות. אל תמסרו אותו לאף אחד.\nלא ביקשת קוד? אפשר להתעלם מההודעה.";
        var html = $"""
            <div dir="rtl" style="font-family:Arial,sans-serif;font-size:16px;line-height:1.6;color:#1a1a1a">
              <p>קוד הכניסה שלך לפיקאפ כדורסל:</p>
              <p dir="ltr" style="font-size:32px;font-weight:bold;letter-spacing:6px;text-align:right">{code}</p>
              <p>הקוד תקף ל-{minutes} דקות. אל תמסרו אותו לאף אחד.</p>
              <p style="color:#666;font-size:14px">לא ביקשת קוד? אפשר להתעלם מההודעה.</p>
            </div>
            """;
        return (subject, text, html);
    }
}
