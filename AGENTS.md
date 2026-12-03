# AGENTS.md

## Scope

These guidelines apply to the entire **ThreeStage** repository (standalone 3D scene editor).

## Architecture & Conventions

- **Technology Stack**: Symfony 8.1 (`PHP >= 8.5`), Twig, Webpack Encore, Stimulus, Bootstrap, Font Awesome, Three.js (`^0.187.0`), and SCSS.
- **Local Docker Stack**: `compose.yaml` starts PHP-FPM and Nginx at `http://localhost:5547/` (avoiding port conflicts with `5546`).
- **JavaScript Style (`app/assets/Controller/Editor/`)**:
  - Every module file exports a single named ES6 class matching its filename (`export class <FileName>`).
  - The sole exception is `app/assets/Controller/Editor/Data/Constants.js`, which centralizes project-wide constants and paths.
  - Use 4-space indentation in PHP and JavaScript, and document classes and methods with JSDoc comments.
- **Global Asset Library (`app/assets/models/`)**:
  - Shared web-optimized `.webp.glb` models live in category subdirectories (e.g. `nature/`, `props/`) and are registered in `app/assets/models/catalog.json` for the Modeling Asset Browser and on-demand lazy loading.
  - Uncompressed HQ `.glb` source models are archived under `app/assets/models/hq/`, excluded from the Encore web build, and streamed on demand via `GET /editor/models/hq/{filename}` (`editor_hq_model`) for HQ archive exports.
  - Webpack Encore copies `*.webp.glb` and `catalog.json` from `app/assets/models/` to `/build/models/`.
  - Preserve 3D model license attributions in `README.md` when adding, moving, or replacing third-party models.
- **Templates (`app/assets/Controller/Editor/Templates/`)**:
  - Each template provides a `template.json` manifest along with optional subdirectories (`Scenes/`, `Models/`, `Terrain/`, `Filter/`).
  - Templates may reference shared models from `/build/models/` or include template-specific `.glb` files in their own `Models/` folder.
  - Webpack Encore copies `.json` and `.glb` assets from `Templates/` to `/build/editor-templates/`.
- **Generated Directories**: Do not manually edit `app/public/build/`, `app/node_modules/`, `app/vendor/`, or `app/var/`.
- **Routes & Encore Entries**:
  - Keep `app/src/Controller/EditorController.php` and `app/config/routes.yaml` synchronized when modifying routes.
  - Keep `app/webpack.config.mjs` and `app/templates/base.html.twig` (`encore_entry_*`) synchronized when modifying Encore entries.
- **Git & Working Tree**: Check `git status --short` before making edits so unrelated local changes are not overwritten.

## Common Commands (from `app/`)

```bash
composer install
php -l src/Controller/EditorController.php
php bin/console cache:clear
npm run dev
npm run build
```

Local Docker stack (from the repository root):

```bash
docker compose --env-file ./app/.env up -d --build
```
