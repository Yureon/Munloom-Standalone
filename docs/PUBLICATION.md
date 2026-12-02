# Release maintenance

For maintainers and distributors, not required for ordinary installation.

- Run the current release and browser workflows on a disposable runner; never use live user data or credentials. Use the exact commit and image digest when recording results.
- Preserve the [project license](../LICENSE.md), [notices](../THIRD-PARTY-NOTICES.md), dependency inventory and original evidence. Verify with `python3 tools/audit-third-party.py --output third-party --check`.
- Before distributing compiled WASM, retain the relevant Rust compiler/standard-library component notices. See [Rust/WASM notices](../third-party/rust-wasm/README.md).
- Before distributing a runtime image, review the actual installed browser, system packages, native libraries, applicable notices and corresponding-source/relinking requirements. Use `tools/collect-image-license-evidence.sh` for inventory collection. Keep registry publishing disabled until the exact image meets these requirements.
- Check the source archive and reachable Git history for credentials, personal data and unauthorized assets. Reports belong outside the published tree. `tools/scan-publication.py` and `tools/scan-git-history.py` are heuristic aids; review findings in context.
- Do not weaken build, regression, dependency refresh or publishing gates to make a release pass. See [quality validation](QUALITY-VALIDATION.md).
