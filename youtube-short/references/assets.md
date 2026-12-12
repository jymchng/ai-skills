# Stock media and provenance

Satisfy the storyboard's external media needs with free stock sources, and record where every
asset came from.

## The manifest

`stock/asset-manifest.json`:

```json
{
  "assets": [
    {
      "platform": "mixkit",
      "asset_id": "mixkit-12345",
      "source_url": "https://mixkit.co/free-stock-video/…",
      "creator": "No author named",
      "retrieved_at": "2026-02-14",
      "local_path": "stock/videos/clip.mp4",
      "bytes": 1048576,
      "license": "Mixkit Free License",
      "license_url": "https://mixkit.co/license/",
      "attribution_required": false
    }
  ]
}
```

`local_path` resolves inside the run directory, and each file exists and is non-empty. The gate
checks that, and that each asset names a `platform` and a `source_url`.

## Provenance, not licence guessing

Record the terms the platform published, verbatim. A platform that published none simply leaves
those fields out — nothing requires them, and their absence must not stop you using an asset or
ending the phase. What you must never do is **fabricate** metadata: an invented licence name is
worse than a missing one.

## Blocked sites are reported, not circumvented

A refusal — HTTP 403, a security-filter page, a challenge or login interstitial, a host that
never answers — is recorded as unavailable, naming the site and the reason, and the asset becomes
**manual discovery** for this run. No phase solves a CAPTCHA, fills a login form, accepts a
paywall, presents a different identity, retries harder or reaches for a proxy. One site failing
cannot end the search; the failure is itemised beside the sites that did work.

## Music

Choose a music bed, or waive it explicitly. When there is one, mix it under the narration at a
level that never competes with speech (the composer normalises loudness to about −16 LUFS). When
there is none, do not add silence filler: a video with narration only is complete.

## The rule that outranks all of these

The video must never depend on stock footage. Every stock clip is a supplement to an original
schematic; remove all of them and the explanation still has to stand.

## Gate

```bash
python3 <skill>/scripts/ys.py gate source_assets
```

## Failure modes

- A manifest listing local paths that do not exist, or that resolve outside the run.
- Naming a file from memory instead of from the download.
- Continuing to hammer a blocked site, or treating one refused site as a failed run.
