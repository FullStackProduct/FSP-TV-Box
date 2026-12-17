#!/bin/bash -e

# Brave from its own package source, so the box gets browser updates.
source="https://brave-browser-apt-release.s3.brave.com"
key="/usr/share/keyrings/brave-browser-archive-keyring.gpg"

curl -fsSL -o "${ROOTFS_DIR}${key}" "${source}/brave-browser-archive-keyring.gpg"
echo "deb [signed-by=${key}] ${source}/ stable main" > "${ROOTFS_DIR}/etc/apt/sources.list.d/brave-browser-release.list"

on_chroot << EOF
apt-get update
apt-get install -y brave-browser
EOF
