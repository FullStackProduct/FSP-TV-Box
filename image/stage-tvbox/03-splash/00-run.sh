#!/bin/bash -e

# A logo while the box starts, instead of the rainbow square and boot messages.
theme="${ROOTFS_DIR}/usr/share/plymouth/themes/tvbox"
boot="${ROOTFS_DIR}/boot/firmware"

install -d "${theme}"
install -m 644 files/* "${theme}/"

on_chroot << EOF
plymouth-set-default-theme tvbox
EOF

sed -i -e 's/console=tty1/console=tty3/' \
  -e 's/$/ quiet splash plymouth.ignore-serial-consoles loglevel=3 logo.nologo vt.global_cursor_default=0/' "${boot}/cmdline.txt"
printf '\n# no rainbow square at power-on\ndisable_splash=1\n' >> "${boot}/config.txt"
