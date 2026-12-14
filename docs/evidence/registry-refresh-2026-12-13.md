# Registry refresh: 2026-12-13

Blake asked for the 8 stale registry entries to be re-checked so `test:products` passes again. They had gone past their freshness window after the WO-0288 refresh on 2026-11-12. The freshness test and stage budgets are unchanged. Every date below was moved only after a fresh check.

## Public App Store lookups

Each request returned HTTP 200 and exactly one matching app ID. Trimmed responses are in `registry-refresh-2026-12-13/lookup-<id>.json`. These are current public lookup values, not an App Store Connect check or a device test.

| Product | Apple name | Version (was) | Current version release (UTC) | Lookup |
|---|---|---|---|---|
| career-forge (Way In) | Way In: Resume & Job Search | 2.6.1 (2.4) | 2026-11-28T22:49:56Z | https://itunes.apple.com/lookup?id=6807942376&country=us |
| trendi | Trendi: Content Coach | 2.8 (2.5) | 2026-11-18T20:31:22Z | https://itunes.apple.com/lookup?id=6776299336&country=us |
| forget-about-it | ForgetAboutIt | 2.9.1 (2.4.2) | 2026-12-01T15:04:24Z | https://itunes.apple.com/lookup?id=6804360983&country=us |
| old-dog | Old Dog | 2.3 (2.1) | 2026-11-18T18:28:19Z | https://itunes.apple.com/lookup?id=6813966822&country=us |
| preaching-to-the-choir | Preaching to the Choir | 2.3.1 (2.2) | 2026-11-18T20:19:55Z | https://itunes.apple.com/lookup?id=6808442357&country=us |
| teachers-pet | Teacher's Pet Personal School | 1.2.1 (1.0) | 2026-11-19T17:32:54Z | https://itunes.apple.com/lookup?id=6808981717&country=us |

All six are Free, with minimum OS 17.0. The Teacher's Pet listing page (HTTP 200) shows "Requires macOS 15.0 or later", so the Mac compatibility claim still holds. The older 1.1-vs-1.0 discrepancy note is kept as November 2026 history. The lookup now reports 1.2.1.

`lib/releases.ts` carries the new versions and dates, so the pages that read them (app cards, product pages, case studies) show the current versions.

## Labs Concierge

On 2026-12-13, `https://koinophobialabs.com/concierge` returns 308 to `https://koinophobialabs.com/work-with-me` (HTTP 200). `https://koinophobia.dev` returns 308 to the studio homepage (HTTP 200). This is the same public surface the status describes. The interactive concierge behavior was not reverified, and the status still says so. No inquiry was submitted.

## Koi Cave

On 2026-12-13, `https://koinophobia.dev/products/koi-cave` returns 308 to `https://koinophobialabs.com/log` (HTTP 200). The log mentions Koi Cave and offers no Koi Cave download.

The repository README was read at `director-mirror/03_Apps/koi-cave` HEAD `cace618dacc78c9a3fc19068c89ef572978bf99c`. It is unchanged from the 2026-11-12 check: same SHA-256, `2b63f6ea31cd338a6afd81829719b259b3bc3a6553afbcc29c2bf76e2e777207`. It still describes supervised local work, with launch, send, upload and live actions blocked.

This verifies the development posture and the public surface only. Nothing was launched or rebuilt.
