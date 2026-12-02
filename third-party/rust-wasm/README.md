# Rust/WASM third-party notice and provenance

Project Rust source remains under 0BSD. Generated WASM may include material from the Rust Project Contributors and other upstream contributors; the upstream terms are not replaced by 0BSD. Rust's compiler and standard library generally use MIT or Apache-2.0, unless otherwise specified. `compiler-builtins` and associated components can carry additional terms including the LLVM exception. See [Rust compiler licensing](https://rustc-dev-guide.rust-lang.org/licenses.html), [Rust COPYRIGHT](https://github.com/rust-lang/rust/blob/main/COPYRIGHT), [compiler-builtins](https://github.com/rust-lang/compiler-builtins).

## Current artifact identity

| Checked-in WASM | SHA-256 |
|---|---|
| `server/native/content-block-ranges/content-block-ranges.wasm` | `452492e07dc78985ade2a41c3fc27591d8655a29b35c8fe9dc5b13f0ddfcc253` |
| `server/native/library-fingerprint/library-fingerprint.wasm` | `1a8cd21b5325320dfa8de40c3a063534b0dcd5da9feffae941d78f452b6c222d` |
| `server/native/shelf-bitmap/shelf-bitmap.wasm` | `821dcc5d239bfcfc15421dbc1bc79cdb104ad84fb7786b9ad20e52623819372b` |

Two binaries (content-block-ranges and library-fingerprint) contain Rust source paths with compiler revision `0ef1bc386059596dada8fb65b50425aab2ea637a`. No matching revision string was found in shelf-bitmap. The Dockerfile separately pins `rust:1.100.0-slim-bookworm` and builds all three from source. Do not assume the checked-in revision and the Docker build toolchain are identical without checking `rustc -Vv` or the release metadata. The three project Cargo.lock files have no external crate dependencies; this does not exclude toolchain runtime material.

## Supplemental reference texts

- [MIT standard text with Rust project attribution](LICENSE-MIT-reference.txt): standard MIT language and the project attribution identified in the upstream current COPYRIGHT page. Not a byte-identical copy of the exact revision's license file.
- [Apache License 2.0 reference](LICENSE-APACHE-reference.txt): standard local license text, not an exact toolchain copyright report.

These references supplement existing notices but are **not** the complete version-specific license evidence. The [exact revision COPYRIGHT](https://github.com/rust-lang/rust/blob/0ef1bc386059596dada8fb65b50425aab2ea637a/COPYRIGHT) and [1.100.0 license metadata](https://github.com/rust-lang/rust/blob/1.100.0/license-metadata.json) were reviewed on 2026-12-01. The revision matches the [1.100.0 release tag](https://chromium.googlesource.com/external/github.com/rust-lang/rust/+/refs/tags/1.100.0). The metadata identifies component-specific terms including Unicode-3.0 for Unicode material in core. The raw upstream files and generated sysroot copyright reports could not be downloaded into the working container. No claim is made that all relevant exceptions, third-party notices or generated copyright reports have been obtained.

## Complete the source-release notice check

On a network-enabled build host, obtain the exact upstream revision and pinned toolchain license/copyright reports. Use the Rust sysroot documentation (when present), including `COPYRIGHT.html`, `COPYRIGHT-library.html`, `LICENSE-MIT`, and `LICENSE-APACHE`; retain component-specific notices for linked code, including applicable compiler-builtins/LLVM notices. Check the commit and toolchain version and retain original bytes, origin and hashes. For the checked-in artifacts use the matching build evidence or rebuild all three with a documented pinned toolchain and refresh their inventory. Do not delete the old notices or label a generic license reference as an exact upstream report.

```bash
rustc -Vv
rustc --print sysroot
find "$(rustc --print sysroot)" -type f \
  \( -iname 'COPYRIGHT*' -o -iname 'LICENSE*' -o -iname 'NOTICE*' \) -print
```

Exact-revision source references: [Rust LICENSE-MIT](https://github.com/rust-lang/rust/blob/0ef1bc386059596dada8fb65b50425aab2ea637a/LICENSE-MIT), [LICENSE-APACHE](https://github.com/rust-lang/rust/blob/0ef1bc386059596dada8fb65b50425aab2ea637a/LICENSE-APACHE), [COPYRIGHT](https://github.com/rust-lang/rust/blob/0ef1bc386059596dada8fb65b50425aab2ea637a/COPYRIGHT).

The new `Third-party provenance evidence (not approval)` workflow collects compiler identity and revision-specific files. Review its artifacts; successful collection does not automatically approve publication. See [quality validation](../../docs/QUALITY-VALIDATION.md).
