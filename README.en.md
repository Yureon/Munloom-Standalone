# Munloom

**Read. Keep. Connect.** — Your personal reading space.

Munloom is a web reader for novels and comics you already own. Choose a server-free Standalone PWA or a self-hosted server installation.

[한국어](README.md) · [Installation](docs/INSTALL.md) · [Updates](docs/UPDATE.md) · [Configuration](docs/environment.md) · [User guide](docs/USER-GUIDE.md)

![Node.js 24](https://img.shields.io/badge/Node.js-24-339933) ![Docker Compose](https://img.shields.io/badge/Docker-Compose-2496ED) ![PWA](https://img.shields.io/badge/Web-PWA-5A0FC8) ![License 0BSD](https://img.shields.io/badge/License-0BSD-blue)

## Choose how to use Munloom

| Standalone PWA | Self-hosted |
| --- | --- |
| [Standalone guide](docs/STANDALONE.md) · HTTPS static hosting | [Installation guide](docs/INSTALL.md) · Linux/Docker server |
| Local, linked and supported remote libraries | Server folders, user accounts and server administration |
| No application server · back up browser data separately | Back up server data, configuration and originals separately |

Standalone supports file import, temporary reading, original references, device storage (OPFS), WebDAV, S3-compatible storage, Google Drive, OneDrive, Dropbox and Box (Beta). Features and limits depend on the provider and browser. Import or save a local copy and wait for offline preparation before reading offline; a remote reference is not a local copy.

For static deployment, see [hosting instructions](docs/STANDALONE.md#hosting-your-own-static-copy). The installation and update commands below apply only to self-hosting.

## Features

Features across both modes are listed below. Accounts, server administration and custom server providers are self-hosted features.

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

## Self-hosted quick start

Use a Linux host with Docker Engine, Compose v2 and Buildx. The installer can prepare required tools on Ubuntu/Debian. Provide an existing library directory, disk space for data and builds, and internet access for the initial source build.

Download the source ZIP and extract its `munloom/` directory to a location of your choice. For example, if extracted under `/opt`:

```bash
cd /opt/munloom
sudo bash install.sh --lang en
```

Choose the library, owner account, access address and image engine in the installer. The default access address is `http://localhost:3000`. For access from another device, configure the actual origin and bind address. Use an HTTPS reverse proxy and firewall for internet-facing deployments.

See [installation](docs/INSTALL.md) and [configuration](docs/environment.md) (detailed guides are in Korean).

## Self-hosted update

Preserve `.env`, `data/`, the original library and any custom Compose configuration. Extract the new source over the existing installation and run:

```bash
cd /opt/munloom
sudo bash update.sh
```

Do not rerun the installer. To move an existing TXT Reader installation, use the [migration guide](docs/MIGRATE-MUNLOOM.md).

Server backups do not include browser-local libraries or original books. Back these up separately.

## Documentation

- [Standalone user guide](docs/STANDALONE.md)
- [Installation and troubleshooting](docs/INSTALL.md) · [Updates and recovery](docs/UPDATE.md)
- [Configuration](docs/environment.md) · [User guide](docs/USER-GUIDE.md)
- [Architecture](docs/ARCHITECTURE.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md)

## License

Project-authored code is provided under [0BSD](LICENSE.md), allowing commercial and noncommercial use, modification and redistribution without warranty. Third-party components retain their respective licenses. See [NOTICE](NOTICE.md) and [third-party licenses](THIRD-PARTY-NOTICES.md).
