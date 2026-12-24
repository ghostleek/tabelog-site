# Plan

Use Cloudflare Pages Functions on the existing Tabelog project. Keep the Astro pages static. Limit runtime identity to /auth and its sign-in, callback and sign-out actions. The existing pilot's confidential-client flow uses jose and oauth4webapi with Web Crypto. No server store is needed.

The proposed exception to principles I and III is confined to these routes. Keep all vault and search gates, public URLs, and device-only saves. Check the build, the Pages bundle, anonymous browsing and the two browser widths. The owner controls production bindings, registration and release.
