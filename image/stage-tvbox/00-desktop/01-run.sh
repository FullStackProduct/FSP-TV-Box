#!/bin/bash -e

home="${ROOTFS_DIR}/home/${FIRST_USER_NAME}"

install -m 644 files/tvbox-screen.service "${ROOTFS_DIR}/etc/systemd/system/"
install -m 644 files/50-tvbox.rules "${ROOTFS_DIR}/etc/polkit-1/rules.d/"
install -d "${home}/.config/labwc"
install -m 644 files/autostart files/rc.xml "${home}/.config/labwc/"

on_chroot << EOF
systemctl set-default graphical.target
systemctl enable tvbox-screen.service
systemctl disable getty@tty1.service
adduser ${FIRST_USER_NAME} bluetooth
EOF
