# Third-party licenses / 제3자 라이선스

The [project license](LICENSE.md) does not replace the licenses of third-party components. Preserve applicable copyright, license and attribution notices when redistributing them.

## Bundled browser code

| Component | Version | License |
| --- | --- | --- |
| parse5 | 8.1.1 | MIT |
| entities | 9.0.0 | BSD-2-Clause |
| marked | 18.1.3 | MIT; retained Markdown BSD-style notice |

The complete embedded notice is in [third-party/book-markup-embedded-notice.txt](third-party/book-markup-embedded-notice.txt) and the vendor module `public/scripts/rebuild/vendor/book-markup.mjs`. Retain it in redistributed source and bundles. The exact vendor build recipe has not been independently reproduced.

## npm dependencies

See [inventory.json](third-party/inventory.json) for exact package names, versions, license expressions and lockfile integrity values, and [npm-notice-evidence](third-party/npm-notice-evidence/) for collected upstream notices and package manifests. The main and optional native locks reference MIT, Apache-2.0, ISC, 0BSD, BSD-3-Clause and LGPL-containing packages. The source archive does not include installed npm packages or esbuild platform executables.

Sharp is Apache-2.0. The optional `@img/sharp-libvips-*` 1.3.5 packages declare LGPL-3.0-or-later; native Sharp package license expressions also include LGPL. A distributor of those binaries must comply with applicable notices, corresponding-source and library replacement/relinking requirements. See [Sharp](https://github.com/lovell/sharp), [sharp-libvips notices](https://github.com/lovell/sharp-libvips/blob/main/THIRD-PARTY-NOTICES.md) and [LGPL-3.0](https://www.gnu.org/licenses/lgpl-3.0.html).

## Rust/WASM

The three project Cargo locks contain no external crate dependencies. The compiled WASM artifacts may include Rust standard library and compiler runtime code. Rust is generally MIT or Apache-2.0, with component-specific exceptions. Preserve the [Rust/WASM notices](third-party/rust-wasm/README.md) and their linked upstream notices; the retained reference texts are not a complete version-specific copyright bundle.

## Icons and translations

Project icons and translations were generated with ChatGPT according to the maintainer's declaration. This does not certify independent originality or confer rights over third-party material.

## Runtime image

A locally built image additionally contains Node.js, Debian system packages, Playwright browser binaries, ImageMagick and optionally Sharp/libvips. Those components have their own licensing terms. Distributors of a built image must preserve its exact applicable notices and comply with corresponding-source obligations where required. See [Debian license guidance](https://www.debian.org/CD/vendors/legal) and [Playwright browser documentation](https://playwright.dev/docs/browsers). A source archive with dependency references is not a copy of the installed runtime image.
