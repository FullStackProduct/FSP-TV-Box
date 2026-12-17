#!/bin/bash -e

# The box software goes where the README puts it by hand: ~/tvbox, with Node.js
# in ~/node, started by the service file from box/linux.
user="${FIRST_USER_NAME}"
home="${ROOTFS_DIR}/home/${user}"
node="node-v${TVBOX_NODE}-linux-arm64.tar.xz"

install -d "${home}/tvbox" "${home}/node" "${home}/.config/systemd/user/default.target.wants"
cp -r files/tvbox/. "${home}/tvbox/"
install -m 644 files/tvbox/box/linux/tvbox.service "${home}/.config/systemd/user/"
ln -sf ../tvbox.service "${home}/.config/systemd/user/default.target.wants/tvbox.service"

curl -fsSL -o "${STAGE_WORK_DIR}/${node}" "https://nodejs.org/dist/v${TVBOX_NODE}/${node}"
curl -fsSL "https://nodejs.org/dist/v${TVBOX_NODE}/SHASUMS256.txt" | grep " ${node}\$" > "${STAGE_WORK_DIR}/node.sum"
(cd "${STAGE_WORK_DIR}" && sha256sum -c node.sum)
tar -xJf "${STAGE_WORK_DIR}/${node}" -C "${home}/node" --strip-components=1

on_chroot << EOF
chown -R ${user}:${user} /home/${user}
su - ${user} -c 'cd ~/tvbox && PATH=~/node/bin:\$PATH npm ci --omit=dev --no-audit --no-fund && sh box/linux/hide-cursor.sh'
passwd -l ${user}
EOF
