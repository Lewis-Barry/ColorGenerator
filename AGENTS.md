## App map

- Before editing a feature, search [APP_MAP.md](APP_MAP.md) for its label, URL fragment or symbol. Read the relevant rows and verify them against the source.
- Before finishing, compare your changes with the map. Update affected rows in the same change when adding, moving, renaming or removing entry points, components, data sources, state owners, behaviour branches or conventions.
- Check direct callers and re-exports when a shared dependency changes. When a caller changes, update the dependency’s Used by list too. Remove stale references and verify linked files and symbols. Skip edits for line shifts alone or when the map remains accurate.
