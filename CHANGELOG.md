# Changelog

## [1.0.11]

- Watchlist shows **In Library** only when Radarr/Sonarr has the file; Titles still waiting to download show **On the list**

## [1.0.10]

- Watchlist shows **In Library** after Acquire; Titles already on Radarr/Sonarr that were stuck on **To queue** refresh on the list

## [1.0.9]

- Fix Jellyfin 12 authentication: settings probes and watched sync send a MediaBrowser token (Jellyfin 12 rejects the legacy header)

## [1.0.8]

- New movie Acquires can choose Radarr minimum availability; a Household default in Settings pre-fills each add (until one is saved, Acquire still sends Released)
- Season Remove unmonitors chosen TV seasons and can delete only those episode files; the series and Watchlist Item stay
- TV Add can pick seasons before the series is In Library

## [1.0.7]

- Opaque toast fills so page text no longer shows through the message

## [1.0.6]

- Fix toasts on HTTP homelab hosts (not localhost): ids no longer use `crypto.randomUUID`, which throws outside a Secure Context and showed a generic error page after login, Settings Save, and Import

## [1.0.5]

- Fix Settings **Save** and Library Import in production: do not refresh the Watchlist on the same POST (that Flight stream died with a generic error page after the write already succeeded)
- Import writes the Watchlist first and fills posters after the response
- Cap Watchlist Public Ratings lookups per page load so a large library cannot stall the router

## [1.0.4]

- Fix Settings **Import to Watchlist** / **Import Watched** in production: after a successful import, stay on Settings with a toast instead of a generic error page (Watchlist is not re-rendered on the same request)

## [1.0.3]

- Library Import: one-shot Admin **Import to Watchlist** from Radarr and Sonarr (Settings), skipping coverage/Acquire and entries without a TMDB id
- Watched Import: one-shot Admin **Import Watched** from Jellyfin progress, with marked / already watched / no-match counts
- Fill Library Import posters from TMDB when *arr does not provide a poster path
- Shared viewport-fixed toasts for action outcomes (success / info auto-dismiss; warning / error stay until dismissed)
- Settings import, save, and probe results surface as toasts instead of scroll-tied flashes
- Search add failures, Watchlist remove/acquire errors, and login/setup submit errors use the same toast host

## [1.0.2]

- Fix confirmation dialogs (remove / acquire / mark watched) so the panel is opaque and readable over posters

## [1.0.1]

- Fix GHCR Docker image build on Next.js 16 (empty `turbopack` config so production build can run alongside the Docker-dev webpack poll hook)

## [1.0.0]

- Shared household Watchlist with Streaming Coverage gate (subscription / flatrate only)
- Discover rails: Trending, Popular, Just released, Upcoming
- Search with Public Ratings (IMDb + Tomatometer) on the selected Title
- Acquire to Radarr/Sonarr (selected seasons for TV); Admin Remove deletes local files
- Jellyfin watched sync (any playback progress) and mark-watched by hand
- Self-host via Docker: SQLite by default, optional Postgres; locales en-US and pt-BR
