# HamGames development notes

- Keep the project free, static, and usable on phones and PCs. Do not add ads, trackers, accounts, external APIs, or runtime dependencies.
- Keep each game self-contained under `games/<game>/` with its own HTML, CSS, JavaScript, and assets. Put shared files in `shared/` only when a real reuse need appears.
- List only playable games on the portal. Game names and ideas for unbuilt games are provisional; do not define their rules or create placeholder games without a request.
- Preserve HamDoku's rules, generated stages, controls, effects, sounds, settings, and the `hamdoku-save-v1` localStorage key and data format when changing its presentation or location.
- Keep personal reference photos and source materials, APKs, videos, and audio out of published files. Use only assets cleared for the public game.
- Prefer small, direct changes and vanilla HTML, CSS, and JavaScript. Avoid frameworks, speculative shared abstractions, and unnecessary documentation.
- Use relative paths so the site works from a GitHub Pages project subpath. Keep the README focused on running the games and current contents.
