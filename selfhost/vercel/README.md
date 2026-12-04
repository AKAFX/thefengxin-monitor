# thefengxin.com WorldMonitor deployment

This is the complete native WorldMonitor dashboard, deployed independently at
`https://monitor.thefengxin.com`. The personal website links to it after News.
Upstream: <https://github.com/koala73/worldmonitor>, revision
`a1dde4f5ecbc82a03587cc39e0217d0f7fd510c0`, version 2.11.9.
Modified source: <https://github.com/AKAFX/thefengxin-monitor>, AGPL-3.0-only.

Vercel imports this repository with Root Directory `selfhost/vercel` and
“Include source files outside of the Root Directory” enabled. The build generates
Vercel Build Output API v3: all native static assets and one Node.js 24 function.
The function runs the upstream self-hosted API server in its `docker` mode;
Docker itself is not required. It retains the public-source data readers,
authentication, desktop-key forwarding and disabled native administration.

Runtime environment: `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`,
`WM_SESSION_SECRET` (at least 32 characters), `WORLDMONITOR_PUBLIC_HTTPS=1`.
The equivalent Vercel Upstash integration `KV_REST_API_URL` and
`KV_REST_API_TOKEN` are accepted. All credentials stay outside Git. The
WorldMonitor database is separate from the personal site's CMS database.

The private Redis credentials are also configured as this fork's GitHub Actions
Secrets. Only this fork's `main` may run the self-hosted refresh workflow.
The workflow uses upstream public-source seeders; the native bootstrap API reads
their canonical Redis publications directly.
Each feed retains the upstream data limits, source dates and degradation states.
GitHub scheduled execution may be delayed; a successful schedule must be
verified separately from a manual first run.

API-provider keys are optional and are not transferred from other applications.
Without their corresponding keys, restricted sources (for example ACLED,
AISStream and NASA FIRMS) remain unavailable. Premium access retains upstream
subscriber checks and requires each visitor's own valid desktop key. No operator
key is bundled into the browser or used to grant every visitor Pro access.

The deployment modifies only hosting adapters, exact loopback CORS for the
internal transport hop, source links and refresh orchestration. Maps, panels,
language choices, search, settings, responsive layout and PWA use upstream code.
The personal site and CMS remain in their original private repository.
