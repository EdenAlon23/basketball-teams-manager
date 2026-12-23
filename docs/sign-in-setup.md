# Sign-in with Google, Apple and an e-mail code

Each way in works once its keys are on the API host (Render > pickup-api > Environment). Until then the server reports it
as off (`GET /api/v1/auth/providers`) and the app doesn't show it. Never put a key in this repo or in a chat.

## Google (free)
1. [Google Cloud console](https://console.cloud.google.com/auth/clients) > create a project > fill in the app's name and contact e-mail.
2. Clients > Create client > type **Web application**. Authorized redirect URI, exactly:
   `https://basketball-teams-manager.vercel.app/api/v1/auth/identity/google/callback`
3. Copy the client id and the secret (it is shown once) to `SignIn__Google__ClientId` and `SignIn__Google__ClientSecret`.
4. The app asks only for name, e-mail and profile, so [anyone can sign in even while the status is "Testing"](https://support.google.com/cloud/answer/15549945).

## E-mail code (Brevo)
Render's free plan blocks SMTP ports, so mail goes through Brevo's HTTPS API.
1. [Brevo](https://www.brevo.com) > create an account > add and verify a sender.
2. SMTP & API > API keys > create a key.
3. Set `SignIn__Email__BrevoApiKey` and `SignIn__Email__SenderEmail` (optional: `SignIn__Email__SenderName`).

A sender on your own authenticated domain arrives most reliably. A gmail.com sender is replaced by a Brevo address.

## Apple (developer account, 99 USD a year)
1. Join the [Apple Developer Program](https://developer.apple.com/programs/).
2. Identifiers > an App ID with "Sign in with Apple", then a **Services ID** connected to it. Domain:
   `basketball-teams-manager.vercel.app`. Return URL:
   `https://basketball-teams-manager.vercel.app/api/v1/auth/identity/apple/callback`
3. Keys > a new key with "Sign in with Apple" > download the `.p8` file (possible once).
4. Set `SignIn__Apple__ClientId` (the Services ID), `SignIn__Apple__TeamId`, `SignIn__Apple__KeyId` and
   `SignIn__Apple__PrivateKey` (the whole text of the `.p8` file).

[Apple's guide](https://developer.apple.com/documentation/signinwithapple/configuring-your-environment-for-sign-in-with-apple)
says web sign-in goes with an app in the App Store that uses it, so check that this applies before paying.

## If the site's address changes
Update `SignIn__PublicBaseUrl` on Render and the callback addresses at Google and Apple.

## Local development
`appsettings.Development.json` writes the e-mail code to the API's log instead of sending it. `SignIn__Google__Authority`
and `SignIn__Apple__Authority` can point at a local OpenID Connect server.
