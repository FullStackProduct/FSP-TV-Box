# TV box

Software for an open source TV box built around a Raspberry Pi Compute Module 5.

The box runs Linux with no desktop. A browser fills the screen and shows a home
screen with a few apps. A small service on the box controls that browser, and a
phone is the remote: arrows and OK, a scroll strip, a keyboard that comes up when
a text field is selected on the TV, and a pointer you aim by moving the phone.

This is an early version. It runs as a simulation on a PC, with a browser window
standing in for the TV. It has not run on the real hardware yet.

## The video series

The box is being designed and built in a series on the
[Full Stack Products](https://www.youtube.com/@FullStackProducts) YouTube channel,
from the requirements through the electronics, the enclosure and this software.

- [Part 1: The idea](https://www.youtube.com/watch?v=FhcbAUTghHQ)

More parts are added here as they come out.

## What is here

| Folder | What it is |
| --- | --- |
| `box/` | The service that runs on the box, the home screen and the app list |
| `remote/` | A remote that runs in the phone's browser, no install needed |
| `app/` | The Android remote app |
| `image/` | Builds an SD card image that starts straight into the TV box |
| `docs/` | The messages the phone and the box send each other |
| `tools/` | Helpers for testing |

## Try it on a PC

You need [Node.js](https://nodejs.org) 22 or newer and Brave (Chromium or Chrome
also work).

```
npm install
npm run sim
```

A window opens with the home screen. It uses its own browser profile, kept in
`.local/`, so your normal browser is left alone. `npm test` runs a short check
against the running simulation.

To use a phone on the same Wi-Fi:

```
npm run sim:lan
```

Until a phone is paired the screen shows a code. Scan it with the
Android app, or open the address written next to it in the phone's browser and
type the four digits. This needs `openssl` on the PC, to make the certificate
the phone connection is encrypted with. Your firewall may ask whether to allow
Node.js on the local network.

`npm start` runs the browser full screen, the way the box will. Close it with
Alt+F4.

## On a Raspberry Pi

The short way is the SD card image: see [image/README.md](image/README.md). The
rest of this section sets the box up by hand on a Pi that already runs
Raspberry Pi OS.

Tried on a Raspberry Pi 5 with Raspberry Pi OS (64-bit, desktop). It needs
Node.js 22 or newer and a browser; `v4l-utils`, for TV power, is already there.
Install Brave the way [Brave describes for Debian](https://brave.com/linux/) if
you want adverts blocked. Chromium (`sudo apt install chromium`) works too, but
blocks nothing. The box uses Brave when both are there.

```
git clone https://github.com/FullStackProduct/FSP-TV-Box.git ~/tvbox
cd ~/tvbox && npm install
node box/server.js --kiosk --lan
```

To have it start with the desktop, and come back if it stops:

```
mkdir -p ~/.config/systemd/user
cp box/linux/tvbox.service ~/.config/systemd/user/
systemctl --user enable --now tvbox
```

The desktop's mouse cursor sits on top of the picture. To hide it, run
`sh box/linux/hide-cursor.sh` once and log in again.

The browser's own pop-ups, such as the offer to save a password, are switched
off when the box starts it, because the phone's pointer cannot reach them.

The service file expects the software in `~/tvbox` and the Pi set to log in to
the desktop by itself, which is how Raspberry Pi OS comes.

## The Android app, FSP TV Box

Open `app/` in Android Studio and run it, or from a terminal:

```
cd app
./gradlew installDebug
```

Start the app and scan the code on the TV. After that it reconnects by itself.

The remote is one big square pad, made to be used without looking down:

- Tap near an edge to move that way. Tap the middle for OK.
- Swipe to scroll. On the home screen and in apps steered with arrows, a swipe
  moves the selection instead.
- Hold a finger still for back.
- While a film or a song is on, circle a finger around OK and the pad turns
  into a dial that winds it forward or back. Slow circles move a second or so
  at each click, fast ones move minutes.
- **Pointer** turns the phone into a pointer you aim by moving it. While it is
  on, OK clicks where the pointer is. Its speed, and how much hand shake
  is ignored, are set under the three dots.
- The pad can sit higher or lower: drag the dots in its top right corner.
  Dragged past the middle, the row of apps and the keys move above it, so the
  pad can sit at the very bottom. The app remembers where you put it, and
  whether the pointer was on.
- The bar along the top sets the sound of the box, and the speaker next to it
  mutes it. The phone's own volume keys do the same while the remote is showing.
- **Apps and games** opens a pane with everything on the box. Tap one to start
  it on the TV. The list comes from the box each time, so a game added to the
  box appears here without an update to the app.
- **Your shortcuts**, at the foot of that pane, are web addresses of your own.
  **Add** saves one on the box, so it shows on every phone and as a button
  under the apps on the TV. They can also be added and removed on the TV,
  under Setup, Shortcuts.
- Hold a tile in the pane and drag it onto another to move it there. The new
  order is kept on the box, so the TV and every phone show it.
- The eye at the top of the pane turns the tiles into switches. Tap an app or a
  game to hide it from the TV and the phones, tap it again to bring it back,
  or tap one of your shortcuts to remove it.
- **TV screen**, under the three dots, changes how the home screen looks: its
  layout and background, and whether the branding, clock and weather show.
- **Performance**, under the three dots, shows how long the box takes to answer
  the phone, with a graph of the last minute.
- The power button is green while the TV is on.
- The controls only show while the app is connected. Until then it says so, and
  offers to scan the code again.
- **Type** brings up the keyboard. It also comes up by itself when a text field
  is selected on the TV.

## Turning the TV on and off

The power button at the top of the app turns the TV on and off over the HDMI
cable (HDMI-CEC). On the box this uses `cec-ctl` from the `v4l-utils` package,
on whichever of `/dev/cec0` and `/dev/cec1` has a TV plugged in, unless `TVBOX_CEC` names a device. The TV has to have CEC
switched on in its settings; makers give it their own names, such as Anynet+,
Bravia Sync or Simplink. Not tried on a real TV yet.

In the simulation there is no TV to switch, so the home screen goes dark instead.

## Sleep

The power button in the app turns the TV off and puts the box to sleep. The app
then shows one button, **Turn on**, which wakes both.

A Raspberry Pi cannot be suspended and still hear the phone, so sleep here
means: the TV in standby, the display output in power saving (`wlopm`), and an
empty page in the browser so nothing is drawn or played. The service keeps
listening on the network. That is what makes waking from the phone possible.

## Wi-Fi

The home screen and the waiting screen show what the box is connected to in a
corner: the network name with signal bars, or an orange mark when there is no
network.

**Changing Wi-Fi.** In the app, menu, Wi-Fi: the networks the box can see are
listed, strongest first. Choose one and type its password. If it does not work,
the box goes back to the network it had.

**A box with no Wi-Fi.** A box that remembers no network goes into setup as
soon as it has started; one that does gives its network 25 seconds first. The TV
shows a code. Scanning it with the app does the rest:

- On Android 12 and newer the app finds the box over Bluetooth and shows the
  networks the box can see. Choose one, type its password, and the box joins it
  and tells the app where to find it. The phone stays on its own Wi-Fi the whole
  time. Nothing is paired in the phone's Bluetooth settings: the code on the TV
  carries a key, and what is sent is encrypted with it.
- If Bluetooth is off, not allowed, or the box does not turn up, the app uses
  the box's setup network instead. The box puts up a small Wi-Fi network of its
  own, named `FSP-TV-Box-` and four digits. The phone joins it for a moment (it
  asks first), pairs, and shows the same list. Once a network is chosen the box
  takes its own network down, and the app finds the box again on the home Wi-Fi.

- Only the app's own connection goes over the setup network. The rest of the
  phone stays on the network it had.
- If nobody comes for four minutes, the box steps aside for a moment so that a
  network it already knows can be joined again. A router that was only slow to
  start is picked up this way.
- The same setup can be started by hand from the setup menu, Network, **Set up
  Wi-Fi again**. **Forget Wi-Fi**, next to it, also makes the box forget the
  networks it remembers, so it stays in setup after a restart.
- This uses NetworkManager (`nmcli`) and, for Bluetooth, BlueZ with
  `python3-dbus` and `python3-gi` (`box/linux/bluetooth.py`). Raspberry Pi OS
  has them. On a PC the
  simulation only pretends: `node box/server.js --window 1920x1080 --lan
  --wifi-setup` shows the setup screen without touching the network.

**When no phone is connected.** A phone that has gone quiet for half a minute
is taken as gone. After a minute with no phone the box goes back to the home
screen, which then shows the code to pair with; a film or music that is playing
is left alone, since a phone drops its connection when its own screen goes dark.
When the network itself goes, the box returns there straight away. The setup
menu has a switch for this under Phones, **Back to pairing**.

**When the address changes.** Routers hand out new addresses now and then. When
the app cannot reach the box where it was, it looks through the addresses next
to its own and recognises the box by its certificate.

## Games

The **Games** tile opens a small collection, each in one HTML file and one
script under `box/apps/games/`:

| Game | How it is played |
| --- | --- |
| Snake | Tap an edge or swipe to turn |
| Tennis | You against the box. Aim the phone, or tap up and down |
| Bricks | Aim the phone, or tap left and right. Some bricks drop a wider bat, extra balls, a slower ball or a life |
| Blocks | Falling shapes. Left and right move, up or OK turns, down drops. With the pointer on, the shape follows where you aim and OK turns it |
| Pairs | Tap an edge to move, OK to turn a card |
| Targets | Thirty seconds of hitting circles with the pointer |

Back on the phone leaves a game. Best scores are kept on the box. `game.js` has
what the games share, so a new one is mostly its own rules.

While a round is on, the pointer dot is hidden where the phone steers something
in the game (a bat, a shape). It stays in Pairs and Targets, where you pick
things with it.

### Two players

Pair a second phone and Tennis, Snake and Pairs become two-player: the first
phone is player 1 and the second is player 2, shown at the top of the app. In
Tennis each has a bat, in Snake each has a snake, and in Pairs you take turns.
Player 1 still does everything outside the round (starting, leaving, Home).

## Send to TV

Use "Share" in any app on the phone and pick **Send to TV**. A link in what was
shared opens on the TV, steered with the pointer. Only web addresses are opened.

## Films, music and photos from USB

The **Media** tile lists what is on the sticks and drives plugged into the box
and plays it. Up and down move, OK opens, back goes up a folder. While something
plays, OK pauses and left and right skip ten seconds.

The box looks where Linux mounts drives (`/media`, `/run/media`, `/mnt`). Other
folders can be named with `--media` or `TVBOX_MEDIA`. In the simulation, put
files in `.local/media/` to try it. What plays is what the browser can play:
MP4 and WebM are safe, MKV and AVI depend on what is inside them.

## Screensaver

When nothing has been touched for a while on the home screen, the screen goes
dark and shows the time and the weather, which move now and then. If a drive has
a folder called `Photos` or `Pictures` at its top, those are shown instead, one
after the other. Any touch on the phone ends it. How long it waits is set in the
app under **TV screen**.

## Weather

The home screen shows the weather in the bottom left corner. The app asks once
for the phone's rough location and passes it to the box, which keeps it to two
decimals (about a kilometre) and asks [Open-Meteo](https://open-meteo.com) for
the forecast. Say no to the question and there is simply no weather.

## Setup menu

The gear in the corner of the home screen opens the setup menu. Up and down
move, OK changes a row, Back comes out again.

| Part | What is in it |
| --- | --- |
| Box | Name, board, system, temperature, memory, restart and shut down |
| Storage | How full the box and each plugged-in drive is |
| Network | Address, whether phones can connect, VPN state |
| VPN | Service, country or file, on and off |
| Phones | How many are paired, the pairing code, forget every phone |
| Screen | Layout, background, screensaver, branding, clock, weather, TV power |
| About | Version and licence |

Restart, shut down and forget ask for a second OK. On a PC running the
simulation, restart and shut down only pretend.

### VPN

Two ways are supported, and the menu offers whichever is installed on the box:

- **NordVPN**, through its own Linux program. Install it the way NordVPN
  describes, make an access token in your Nord account, and enter it once in the
  menu from the phone's keyboard. The box passes the token to NordVPN's program
  and does not store it.
- **WireGuard**, with a `.conf` file from any provider. Put the file in
  `.local/vpn/` (a short name, like `home.conf`) and let the box's user run
  `wg-quick` with `sudo` without a password.

The home network is left open so the phone keeps working, and a small shield on
the home screen shows when the VPN is on. If it was on, it comes back on after
a restart. Where neither is installed the menu only pretends, so it can be
tried on a PC. This part has not been run on a real box yet.

A VPN is for privacy. Streaming services may block it, and using one to get
round where a service is offered can be against that service's terms.

## Adding an app

Apps are web pages, listed in `box/apps.json`:

```json
{ "id": "search", "name": "Web", "note": "Search and browse", "url": "https://search.brave.com/", "input": "pointer", "colour": "#2F80FF", "icon": "brave.svg" }
```

`input` says how the app is best steered, `pointer` or `arrows`. Apps next to
each other with the same `name` share one tile on the home screen, with a
button for each (the two YouTube entries do this; `note` is the button's text). `icon` is a
file in `box/home/icons/`. A `userAgent`
can be added for sites that have a TV layout. With `"video": "full"` a film
that starts playing is made to cover the whole screen, so the site's menus are
not left around it.

Tubi is in the list as an example of a free streaming site. It pays for itself
with adverts, so leave Brave's ad blocking off for it. Paid services that need
Widevine are a separate job on a Raspberry Pi and are not set up here.

## How pairing works

The service only listens on the box itself unless it is started with `--lan`.
Then it opens a second, encrypted port for phones. A phone has to give the code
shown on the TV once, and gets a token it uses from then on. The code on the TV
also carries the fingerprint of the box's certificate, so the app can tell it is
talking to the same box later.

Anyone on your network who can see the TV can pair with it. Do not open the port
to the internet.

### What the code on the TV is

The code is a web link, so that any phone's camera can do something with it:

```
https://www.fullstackproducts.com.au/tv#h=192.168.1.20&p=4501&c=1234&f=<fingerprint>&n=TV%20box
```

- With the app installed, Android opens the app and it pairs.
- Without the app, the page opens and offers the app, or the remote in the
  phone's browser, which works on any phone. The browser warns about the box's
  certificate the first time, because the box makes its own.
- The details come after the `#`. A browser does not send that part to the
  website, and the page has no analytics.

The page is a single static file; the one used here is `src/pages/tv.astro` in
the website's repository. To use your own, set `TVBOX_PAIR_PAGE` to its address
before starting the box, change the host in the app's `AndroidManifest.xml` and
`PAIR_HOST` in `MainActivity.kt`, and publish a `/.well-known/assetlinks.json`
there with the fingerprint of the key your app is signed with. Set
`TVBOX_PAIR_PAGE` to nothing and the code goes back to `tvbox://pair?...`,
which only the app understands and needs no website.

## Licence

MIT, see `LICENSE`.
