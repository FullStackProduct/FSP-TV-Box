# Messages between the phone and the box

The phone opens one WebSocket to the box at `/ws` and both sides send small JSON
messages. Every message has a type in `t`. The web remote in `remote/` and the
Android app use the same messages.

Two ways in:

- `ws://localhost:4500/ws`: from the box itself, or from a phone on a USB cable. No pairing.
- `wss://<box address>:4501/ws`: from the local network. The first message must be a
  `hello` with the code shown on the TV, or a token from an earlier pairing.

## Phone to box

| Message | Meaning |
| --- | --- |
| `{"t":"hello","code":"1234"}` | Pair with the code on the TV. |
| `{"t":"hello","token":"..."}` | Come back with the token from an earlier pairing. |
| `{"t":"move","dx":12.5,"dy":-3}` | Move the pointer. Distances are in pixels of a screen 1920 wide; the box scales them. |
| `{"t":"click"}` | Click where the pointer is. |
| `{"t":"scroll","dx":0,"dy":120}` | A swipe. Scrolls under the pointer; positive `dy` scrolls down. On the home screen and in apps steered with arrows it moves the selection instead, the way the finger went. |
| `{"t":"key","key":"ArrowLeft"}` | Press a key: the arrows, `Enter`, `Escape`, `Backspace`, `Tab`, a space, a letter or a digit. |
| `{"t":"text","text":"hello"}` | Type text into the selected field. |
| `{"t":"home"}` | Go to the home screen. |
| `{"t":"back"}` | Go back one step. |
| `{"t":"open","app":"youtube-tv"}` | Open an app from the list. |
| `{"t":"pointer","on":false}` | The pointer was switched off on the phone. The box puts it away, so nothing stays picked out under it. It comes back with the next `move`. |
| `{"t":"show","url":"https://..."}` | Open a web address on the TV. Only `http` and `https`. |
| `{"t":"tv","power":"toggle"}` | Turn the TV on or off over HDMI: `on`, `off` or `toggle`. |
| `{"t":"set","key":"layout","value":"compact"}` | Change how the home screen looks. Keys and values: `layout` (`tiles`, `compact`, `list`), `background` (`grid`, `plain`, `black`, `aurora`), `screensaver` (minutes: `0`, `2`, `5`, `15`), and `branding`, `clock`, `weather` (`true` or `false`). |
| `{"t":"place","lat":-27.47,"lon":153.03,"name":"Brisbane"}` | Roughly where the phone is, for the weather on the home screen. The box keeps two decimals. |
| `{"t":"ping","n":123.4}` | The box answers with `pong` and the same `n`. Used to show the delay. |

## Box to phone

| Message | Meaning |
| --- | --- |
| `{"t":"welcome","name":"TV box","token":"...","settings":{...},"apps":[...]}` | Paired. Keep the token. `settings` is how the home screen looks now. Each app has `id`, `name`, `note`, `colour` and `input` (`pointer` or `arrows`). |
| `{"t":"denied"}` | Wrong code or unknown token. |
| `{"t":"state","tv":"on","app":"youtube","url":"...","title":"...","typing":true,"screen":{"w":1920,"h":1080}}` | What is on the TV. `typing` is true while a text field is selected, which is when the phone shows its keyboard. `app` is `null` on the home screen. `tv` is `on` or `off`. |
| `{"t":"players","you":2,"count":2}` | Which player this phone is, and how many there are. Sent when a phone joins or leaves. |
| `{"t":"settings","settings":{...}}` | The home screen settings changed. |
| `{"t":"pong","n":123.4}` | Answer to `ping`. |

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
