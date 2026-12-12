# Data layer — application and production only

Where the reference uses dynamic data, reproduce the behaviour without inventing it. Skipped
in the `static` profile.

## Implement

- A data-access boundary separate from presentation: UI → queries → API abstraction.
- Query functions and keys, mutations, cache behaviour and invalidation.
- Loading, error and empty states for every query the UI can show.
- Pagination or infinite queries where the reference pages results.
- A clean mock or fixture layer when the real backend is unavailable — not hard-coded records
  inside components.
- Server/client boundaries: secrets and server-only clients never reach the browser bundle.

## Output

`14-data-layer/data-layer.md`: the queries, their keys, their states, and where mocks end and
real calls begin. Then `rw.py gate data_layer`.

## Failure modes

- Hard-coding reference content into components and calling it a data layer.
- Reproducing a live API's exact payload shape from a single observed response and treating it
  as the contract.
