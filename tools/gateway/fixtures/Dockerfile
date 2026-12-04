FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends samba python3-pyftpdlib python3-openssl && rm -rf /var/lib/apt/lists/* \
    && useradd --no-create-home --shell /usr/sbin/nologin fixture
COPY serve.sh ftp.py smb.conf /fixture-service/
ENTRYPOINT ["/bin/sh", "/fixture-service/serve.sh"]
