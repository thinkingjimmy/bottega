# [INPUT]: Ubuntu 24.04, and the Node, pnpm, and Playwright versions pinned by the repository.
# [OUTPUT]: The bottega-ci image: the toolchain and system libraries the checks and acceptance tests need.
# [POS]: Stands in for a GitHub-hosted Linux runner on a machine reached over SSH.
# [PROTOCOL]: Update this header when making changes.
FROM ubuntu:24.04
ARG NODE_VERSION=26.13.1
ARG PLAYWRIGHT_VERSION=1.64.1
ARG PNPM_VERSION=12.14.0
ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl git xz-utils unzip sudo \
     build-essential python3 pkg-config libsecret-1-dev openssh-client \
     libgtk-3-0t64 libnotify4 libxss1 libxtst6 \
  && rm -rf /var/lib/apt/lists/*
RUN curl -fsSL "https://nodejs.org/dist/v${NODE_VERSION}/node-v${NODE_VERSION}-linux-x64.tar.xz" \
    | tar -xJ -C /usr/local --strip-components=1 \
  && npm install --global "pnpm@${PNPM_VERSION}"
RUN npx --yes "playwright@${PLAYWRIGHT_VERSION}" install-deps chromium \
  && rm -rf /var/lib/apt/lists/* /root/.npm
RUN echo "ubuntu ALL=(ALL) NOPASSWD:ALL" > /etc/sudoers.d/ubuntu \
  && mkdir -p /pnpm-store /home/ubuntu/.cache/electron \
  && chown -R ubuntu:ubuntu /pnpm-store /home/ubuntu/.cache
USER ubuntu
ENV CI=1 npm_config_store_dir=/pnpm-store
RUN npx --yes "playwright@${PLAYWRIGHT_VERSION}" install chromium && rm -rf /home/ubuntu/.npm
WORKDIR /work
