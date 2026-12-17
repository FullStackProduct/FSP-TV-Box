#!/bin/bash
# Builds the SD card image for the TV box.
#
#   ./image/build.sh            on a Raspberry Pi or another Debian machine
#   ./image/build.sh --docker   anywhere Docker runs
#
# It fetches pi-gen (the tool Raspberry Pi OS itself is built with), adds the
# stage in stage-tvbox and the software from this repository, and leaves the
# image in image/work/pi-gen/deploy. See README.md in this folder.

set -e

here=$(cd "$(dirname "$0")" && pwd)
repo=$(dirname "$here")
work=${TVBOX_IMAGE_WORK:-$here/work}

# pi-gen, arm64 branch, at a commit this stage has been built against
PIGEN=https://github.com/RPi-Distro/pi-gen
PIGEN_COMMIT=ac7da68984dee90bee0e581a3dd2af067ec824bd

gen="$work/pi-gen"
if [ ! -d "$gen/.git" ]; then
  mkdir -p "$gen"
  git -C "$gen" init -q
  git -C "$gen" remote add origin "$PIGEN"
fi
if [ "$(git -C "$gen" rev-parse -q --verify HEAD 2>/dev/null)" != "$PIGEN_COMMIT" ]; then
  git -C "$gen" fetch -q --depth 1 origin "$PIGEN_COMMIT"
  git -C "$gen" checkout -q FETCH_HEAD
fi

# our stage, with the software it installs
stage="$gen/stage-tvbox"
rm -rf "$stage"
cp -r "$here/stage-tvbox" "$stage"
mkdir -p "$stage/02-software/files/tvbox"
cp -r "$repo/box" "$repo/remote" "$repo/package.json" "$repo/package-lock.json" "$repo/LICENSE" \
  "$stage/02-software/files/tvbox/"
find "$stage" -name '*.sh' -exec chmod +x {} +

# only the last stage becomes an image
touch "$gen/stage2/SKIP_IMAGES"

# pi-gen wants a password before it lets the user keep its name. This one is
# thrown away: the stage locks the account.
cp "$here/config" "$gen/config"
# settings of your own (an SSH key for a box to work on, another country) go in
# config.local, which is not kept in the repository
if [ -f "$here/config.local" ]; then cat "$here/config.local" >> "$gen/config"; fi
echo "FIRST_USER_PASS=$(head -c 24 /dev/urandom | base64 | tr -d '/+=')" >> "$gen/config"

cd "$gen"
if [ "$1" = "--docker" ]; then
  ./build-docker.sh
elif [ "$(id -u)" = 0 ]; then
  ./build.sh
else
  sudo ./build.sh
fi

echo
echo "Image:"
ls -lh "$gen"/deploy/*.img* 2>/dev/null || true
