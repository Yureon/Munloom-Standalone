# Munloom

**Read. Keep. Connect.** — Your personal reading space.

Munloom is a self-hosted web reader for novels and comics you already own. Connect an existing folder to a server library, or keep books on your device for offline reading.

[한국어](README.md) · [Installation](docs/INSTALL.md) · [Updates](docs/UPDATE.md) · [Configuration](docs/environment.md) · [User guide](docs/USER-GUIDE.md)

![Node.js 24](https://img.shields.io/badge/Node.js-24-339933) ![Docker Compose](https://img.shields.io/badge/Docker-Compose-2496ED) ![PWA](https://img.shields.io/badge/Web-PWA-5A0FC8) ![License 0BSD](https://img.shields.io/badge/License-0BSD-blue)

Standalone PWA development preview: [static hosting and local-only usage](docs/STANDALONE.md).

## Features

| Area | Features |
| --- | --- |
| Library | Cards, folder tree, explorer, search, filters, tags, favorites and recent reading |
| Text | TXT and EPUB, single-page, spread and scroll views, chapters, search, bookmarks, typography |
| Images | CBZ and image ZIP, reading direction, brightness, contrast, gamma, inversion and crop |
| Illustrated novels | TXT with image ZIPs, source-position mapping and configurable import presets |
| Offline | PWA, device-local library, import, export and backup |
| Accounts | Multiple users, folder permissions, reading position and preference sync |
| Personalization | Light and dark themes, touch, keyboard, gamepad and languages |
| Administration | Cover, synopsis and tag editing, custom metadata providers, login notices and background images |

## Quick start

Use a Linux host with Docker Engine, Compose v2 and Buildx. The installer can prepare required tools on Ubuntu/Debian. Provide an existing library directory, disk space for data and builds, and internet access for the initial source build.

Download the source ZIP and extract its `munloom/` directory to a location of your choice. For example, if extracted under `/opt`:

```bash
cd /opt/munloom
sudo bash install.sh --lang en
```

Choose the library, owner account, access address and image engine in the installer. The default access address is `http://localhost:3000`. For access from another device, configure the actual origin and bind address. Use an HTTPS reverse proxy and firewall for internet-facing deployments.

See [installation](docs/INSTALL.md) and [configuration](docs/environment.md) (detailed guides are in Korean).

## Update

Preserve `.env`, `data/`, the original library and any custom Compose configuration. Extract the new source over the existing installation and run:

```bash
cd /opt/munloom
sudo bash update.sh
```

Do not rerun the installer. To move an existing TXT Reader installation, use the [migration guide](docs/MIGRATE-MUNLOOM.md).

Server backups do not include browser-local libraries or original books. Back these up separately.

## Documentation

- [Installation and troubleshooting](docs/INSTALL.md) · [Updates and recovery](docs/UPDATE.md)
- [Configuration](docs/environment.md) · [User guide](docs/USER-GUIDE.md)
- [Architecture](docs/ARCHITECTURE.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md)

## License

Project-authored code is provided under [0BSD](LICENSE.md), allowing commercial and noncommercial use, modification and redistribution without warranty. Third-party components retain their respective licenses. See [NOTICE](NOTICE.md) and [third-party licenses](THIRD-PARTY-NOTICES.md).
