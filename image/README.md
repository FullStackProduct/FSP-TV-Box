# SD card image

This folder builds an image you write to an SD card. A Raspberry Pi started from
it shows a logo, then the TV box, with no desktop and no setup on the Pi itself.
The phone does the rest: it joins the box's setup network, gives it your Wi-Fi
and pairs.

It is Raspberry Pi OS Lite (64-bit, Debian 13) with one extra stage on top,
built with [pi-gen](https://github.com/RPi-Distro/pi-gen), the tool Raspberry Pi
OS itself is built with.

## What the stage adds

| Folder | What it does |
| --- | --- |
| `stage-tvbox/00-desktop` | A bare Wayland desktop (labwc) that starts on its own in place of a login prompt, sound, fonts, and USB sticks opening by themselves |
| `stage-tvbox/01-browser` | Brave, from Brave's own package source |
| `stage-tvbox/02-software` | Node.js and the software in this repository, in `~/tvbox`, started by `box/linux/tvbox.service` |
| `stage-tvbox/03-splash` | The logo while the box starts, and no boot messages or rainbow square |

The box runs as the user `tvbox`. Its password is locked and SSH is off, so a
finished box cannot be logged in to. The service is allowed four things without
a password: managing the network, restarting or switching off, opening USB
sticks and setting the time zone (`00-desktop/files/50-tvbox.rules`). The Wi-Fi
country is set for it by a small helper that runs as root and accepts nothing
but a country code (`00-desktop/files/tvbox-country`).

## Building

On a Raspberry Pi 4 or 5, or another Debian or Ubuntu machine:

    sudo apt install quilt parted qemu-user-binfmt debootstrap zerofree zip dosfstools \
      e2fsprogs libcap2-bin rsync xz-utils curl xxd file git kmod bc gpg pigz arch-test
    ./image/build.sh

Anywhere else, with Docker:

    ./image/build.sh --docker

A build takes from half an hour on a Pi 5 to a couple of hours where the ARM
programs have to be emulated, and needs about 12 GB of free space. The image
ends up in `image/work/pi-gen/deploy`.

## Settings

`config` holds the country for Wi-Fi, the time zone and the keyboard. The
country and time zone are only what the box starts with: during setup the phone
tells the box which country and time zone it is in, and the box changes to
those. Wi-Fi stays off until a country is set, so one has to be there for the
setup network. A new country is in full use after the next restart; until then
the box keeps to the channels both countries allow.

Settings of your own go in `image/config.local`, which is not kept in the
repository. For a box you want to log in to while working on it:

    ENABLE_SSH=1
    PUBKEY_ONLY_SSH=1
    PASSWORDLESS_SUDO=1
    PUBKEY_SSH_FIRST_USER="ssh-ed25519 AAAA... you@example"

## Writing it to a card

Use Raspberry Pi Imager: choose "Use custom" under operating system and pick
the `.img.xz` file. Skip the customisation questions, the image does not read
them. Any card of 8 GB or more will do.

## Not in the image yet

- Updates. The box does not update the system, the browser or its own software.
- WireGuard. The setup menu's WireGuard option needs `wg-quick` to run as root,
  and the image does not allow that.
