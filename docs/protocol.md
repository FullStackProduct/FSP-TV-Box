# Messages between the phone and the box

The phone opens one WebSocket to the box at `/ws` and both sides send small JSON
messages. Every message has a type in `t`. The web remote in `remote/` and the
Android app use the same messages.

Two ways in:

- `ws://localhost:4500/ws`: from the box itself, or from a phone on a USB cable. No pairing.
- `wss://<box address>:4501/ws`: from the local network. The first message must be a
  `hello` with the code shown on the TV, or a token from an earlier pairing.

## Finding a box

A phone that is not paired yet asks every address on its Wi-Fi `GET https://<address>:4501/who`. A box answers
`{"tvbox":1,"name":"TV box"}` and nothing else. The app lists the boxes that answer, remembers the certificate each
one showed, and pairs with the one that is picked using the code on its TV.

## Phone to box

| Message | Meaning |
| --- | --- |
| `{"t":"hello","code":"1234"}` | Pair with the code on the TV. |
| `{"t":"hello","token":"..."}` | Come back with the token from an earlier pairing. Either `hello` may carry `"zone":"Australia/Brisbane"`, the time zone the phone is in. A box sets its clock to it. |
| `{"t":"move","dx":12.5,"dy":-3}` | Move the pointer. Distances are in pixels of a screen 1920 wide; the box scales them. |
| `{"t":"click"}` | Click where the pointer is. |
| `{"t":"scroll","dx":0,"dy":120}` | A swipe. Scrolls under the pointer; positive `dy` scrolls down. On the home screen and in apps steered with arrows it moves the selection instead, the way the finger went. |
| `{"t":"key","key":"ArrowLeft"}` | Press a key: the arrows, `Enter`, `Escape`, `Backspace`, `Tab`, a space, a letter or a digit. |
| `{"t":"text","text":"hello"}` | Type text into the selected field. |
| `{"t":"home"}` | Go to the home screen. |
| `{"t":"back"}` | Go back one step. |
| `{"t":"open","app":"youtube-tv"}` | Open an app from the list. |
| `{"t":"open","app":"games","page":"snake.html"}` | Open one game directly. `page` must be one the box listed in `shortcuts`, anything else opens the games menu. |
| `{"t":"shortcuts"}` | Ask for everything the box can open. Answered with `shortcuts`. |
| `{"t":"open","app":"link","page":"94466a7d"}` | Open one of the saved web addresses. `page` is its `id` from `shortcuts`. |
| `{"t":"link-add","name":"News","url":"abc.net.au/news"}` | Save a web address on the box. `https://` is assumed when it is left out, and the name may be empty. Only web pages are taken, twelve at most. Every phone then gets a new `shortcuts`; an address that is refused is answered with `link-refused`. |
| `{"t":"link-remove","id":"94466a7d"}` | Remove a saved web address. |
| `{"t":"order","what":"apps","ids":["search","youtube-tv","youtube"]}` | Put the apps in this order on the home screen and on every phone. `what` is `apps` (ids), `games` (pages) or `links` (ids). Anything left out keeps its place after the ones named. Every phone then gets a new `shortcuts`. |
| `{"t":"hide","app":"tubi","hidden":true}` | Hide an app from the home screen and from every phone, or show it again. With `"app":"games","page":"snake.html"` it hides one game. |
| `{"t":"seek","by":12.5}` | Move the film or song that is on by this many seconds, back with a negative number. Steps sent quickly one after another are added up. Answered with `seek`; nothing happens when there is nothing to wind. |
| `{"t":"volume","by":4}` | Turn the sound up or down by this many steps out of 100. Also `{"t":"volume","level":60}` to set it and `{"t":"volume","mute":"toggle"}` (or `true` / `false`). |
| `{"t":"pointer","on":false}` | The pointer was switched off on the phone. The box puts it away, so nothing stays picked out under it. It comes back with the next `move`. |
| `{"t":"show","url":"https://..."}` | Open a web address on the TV. Only `http` and `https`. |
| `{"t":"tv","power":"toggle"}` | `on`, `off` or `toggle`. Off puts the TV in standby over HDMI and the box to sleep; on wakes both. Asleep, the box only answers `tv`, `show`, `ping`, `wifi`, `wifi-join` and `place`. |
| `{"t":"set","key":"layout","value":"compact"}` | Change how the home screen looks. Keys and values: `layout` (`tiles`, `compact`, `list`), `background` (`grid`, `plain`, `black`, `aurora`), `screensaver` (minutes: `0`, `2`, `5`, `15`), and `branding`, `clock`, `weather` (`true` or `false`). |
| `{"t":"place","lat":-27.47,"lon":153.03,"name":"Brisbane"}` | Roughly where the phone is, for the weather on the home screen. The box keeps two decimals. |
| `{"t":"ping","n":123.4}` | The box answers with `pong` and the same `n`. Used to show the delay. |
| `{"t":"wifi"}` | Ask which network the box is on and which ones it can see. Answered with `wifi`. |
| `{"t":"wifi-join","ssid":"Home","password":"..."}` | Move the box onto this network. An open network has an empty password. Answered with `wifi-joining`, then `wifi-result`. `wifi` and `wifi-join` may carry `"zone"` as in `hello` and `"country":"AU"`, the two letter country the phone is in. A box sets its Wi-Fi channels to that country before it looks for networks or joins one. |

## Box to phone

| Message | Meaning |
| --- | --- |
| `{"t":"welcome","name":"TV box","token":"...","settings":{...},"apps":[...]}` | Paired. Keep the token. `settings` is how the home screen looks now. Each app has `id`, `name`, `note`, `colour` and `input` (`pointer` or `arrows`). `volume` is the sound now, as in the `volume` message. |
| `{"t":"shortcuts","apps":[...],"games":[...],"links":[...]}` | What is on the box right now, sent when asked for and to every phone when it changes. An app has `id`, `name`, `note`, `colour`, `svg` (its picture as SVG text, may be empty) and `hidden`. A game has `page`, `name`, `note`, `colour`, `svg` and `hidden`. A link is a web address somebody saved: `id`, `name`, `url`, `note` (the site) and `colour`. The games are read from the games menu on the box, so a game added there shows up here with no change to the phone. |
| `{"t":"seek","at":754,"of":2710}` | Where the film is now and how long it is, in seconds, after this phone wound it. |
| `{"t":"link-refused"}` | The web address just sent was not saved: it is not a web page, or the list is full. |
| `{"t":"volume","level":60,"muted":false}` | The sound changed. Sent to every phone, except that a phone which set a `level` itself is not told it back: its slider is already there, and an answer from a moment ago would pull it away from the finger. |
| `{"t":"denied"}` | Wrong code or unknown token. |
| `{"t":"state","tv":"on","asleep":false,"app":"youtube","url":"...","title":"...","typing":true,"media":true,"screen":{"w":1920,"h":1080}}` | What is on the TV. `media` is true while there is a film or song on the page that can be wound with `seek`. `typing` is true while a text field is selected, which is when the phone shows its keyboard. `app` is `null` on the home screen. `tv` is `on` or `off`. `asleep` is true after the box was turned off from a phone. |
| `{"t":"players","you":2,"count":2}` | Which player this phone is, and how many there are. Sent when a phone joins or leaves. |
| `{"t":"settings","settings":{...}}` | The home screen settings changed. |
| `{"t":"pong","n":123.4}` | Answer to `ping`. |
| `{"t":"wifi","status":{...},"networks":[{"ssid":"Home","signal":82,"secure":true,"current":true}]}` | The box's network. `status` has `on`, `ssid`, `signal` (0 to 100), `wired`, and `setup` when the box has put up its own setup network. `welcome` carries the same `status` as `wifi`. |
| `{"t":"wifi-joining","ssid":"Home","away":true}` | The box is about to join. With `away` it is leaving the setup network the phone is talking to it on, so this is the last message there. The phone then looks for the box on its own Wi-Fi. |
| `{"t":"wifi-result","ok":false,"error":"The password was not accepted","ssid":"Home"}` | How it went. Only arrives if the phone can still reach the box. After a failure the box is back on what it had. |

## More than one phone

Every phone that connects gets a player number, starting at 1. Outside the games
all phones steer the same screen. Inside a game, player 1 keeps the arrows and
the pointer. What the other players do is not turned into keys and pointer
movement; it is handed to the page as it is, by calling

```js
window.__tvboxInput({ player: 2, type: 'key', key: 'ArrowUp' })
window.__tvboxInput({ player: 2, type: 'move', dx: 4, dy: -12 })
window.__tvboxInput({ player: 2, type: 'click' })
```

so the game can give each player something of their own to move. `box/apps/games/game.js`
wraps this as `onGuest(fn)`.

## Setting up over Bluetooth

A box with no network can also be reached over Bluetooth, so the phone does not
have to leave its own Wi-Fi. The box offers one service while it is in setup:

| | UUID |
| --- | --- |
| Service | `8f7e0001-3c5a-4d10-9b6e-5f53502d5456` |
| The phone writes here | `8f7e0002-3c5a-4d10-9b6e-5f53502d5456` |
| The phone is told here (notify) | `8f7e0003-3c5a-4d10-9b6e-5f53502d5456` |

The messages are `wifi` and `wifi-join` from above, answered with `wifi`,
`wifi-joining` and `wifi-result`. Over Bluetooth a good `wifi-result` also has
`addresses` and `port`: where the phone finds the box on the network it has just
joined.

Each message is JSON, encrypted with AES-256-GCM. The key is the SHA-256 of the
text `fsp-tv-box setup ` followed by the setup key (`k` in the code on the TV).
What is sent is 12 random bytes, the encrypted text, then the 16 byte tag. The
word `phone` or `box`, for the side that sent it, is given as additional data.

A message is sent in pieces that fit a Bluetooth packet. The first byte of each
piece is 2 for the first piece, 1 for the last, 3 when the message is one piece
and 0 for the pieces between.
