# Verdant

The health and wellness **module for K.O.R.A.** (github.com/ipkobler/KORA). Verdant is a separate project with its
own repo, container and versions. It does nothing on its own: it pairs with KORA using a module key, sits behind
KORA's login and proxy, and serves only the person KORA says is signed in.

- Versions are named alphabetically after fruit and vegetables: 1.0 Apple, 2.0 Beet, 3.0 Cherry, 4.0 Daikon,
  5.0 Elderberry. Point releases keep the name.
- Needs KORA 8.0 "Istanbul" (module registry, keys, signed assertions, module mode).
- Node with SQLite on its own volume, in its own container on the internal network. Never exposed directly.
- Privacy rules: owner-only records, no admin access to anyone's health data, audit with ids and counts only,
  wellness support and not medicine, estimates labelled as estimates.

Current work: [docs/release-1.0-apple.md](docs/release-1.0-apple.md).
