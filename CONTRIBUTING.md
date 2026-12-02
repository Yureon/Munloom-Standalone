# Contributing / 기여 안내

- Use a clean checkout, never live `.env`, user data or a real novel library. Follow [AGENTS.md](AGENTS.md).
- Report reproducible steps, version, expected behavior, and sanitized evidence. Security reports follow [SECURITY.md](SECURITY.md).
- For code changes, retain existing data contracts and run targeted tests plus actual frontend/WASM release qualification. Use the GitHub qualification workflow on a disposable runner. Do not treat source-only or mocked tests as production qualification.
- Provide synthetic fixture data; avoid including copyrighted books, personal data or credentials. Do not alter version numbers or weaken regression assertions to pass CI.
- The project uses [BSD Zero Clause License (0BSD)](LICENSE.md) for material the maintainer has the right to license. Submit only contributions you are entitled to share under those terms; preserve third-party notices and identify any external material. See [NOTICE.md](NOTICE.md).
