package au.com.fullstackproducts.tvbox

import android.net.Network
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONArray
import org.json.JSONObject
import java.security.MessageDigest
import java.security.cert.CertificateException
import java.security.cert.X509Certificate
import java.util.concurrent.TimeUnit
import javax.net.ssl.SSLContext
import javax.net.ssl.X509TrustManager

/** Where a box is and how this phone proves itself to it. */
data class Box(
    val host: String,
    val port: Int,
    val fingerprint: String,   // SHA-256 of the box's certificate, from the code on the TV. Empty when typed by hand.
    val name: String,
    val token: String = "",
    val code: String = "",
)

/**
 * The connection to the box: one WebSocket carrying small JSON messages.
 * The messages are listed in docs/protocol.md.
 *
 * The box makes its own certificate, so the usual checks do not apply. Instead the
 * app only accepts the certificate whose fingerprint was in the scanned code.
 */
class BoxLink(private var box: Box, private val listener: Listener, private val via: Network? = null) {

    interface Listener {
        fun onPaired(box: Box)
        fun onDenied()
        fun onUp()
        fun onDown()
        fun onState(app: String?, typing: Boolean, tvOn: Boolean, asleep: Boolean)
        fun onLag(ms: Long)
        fun onSettings(settings: JSONObject)
        fun onPlayers(you: Int, count: Int)
        /** The box could not be reached; [tries] counts the attempts in a row. */
        fun onUnreachable(tries: Int)
        fun onWifi(status: JSONObject, networks: JSONArray)
        /** The box is about to join [ssid]. With [away] it leaves the network this phone is talking to it on. */
        fun onWifiJoining(ssid: String, away: Boolean)
        fun onWifiResult(ok: Boolean, error: String)
        /** How loud the box is, 0 to 100. */
        fun onVolume(level: Int, muted: Boolean)
        /** The apps and games on the box, each with a name, a note, a colour and its picture as SVG text. */
        fun onShortcuts(apps: JSONArray, games: JSONArray, links: JSONArray)
        /** The box did not take the web address it was given. */
        fun onLinkRefused()
        /** Whether there is a film or song on the TV that can be wound back and forward. */
        fun onMedia(there: Boolean)
        /** Where the film is after this phone wound it, and how long it is, in seconds. */
        fun onSeek(at: Int, of: Int)
    }

    /** True when the box has no Wi-Fi yet and is waiting to be given one. */
    var needsWifi = false
        private set
    private var tries = 0

    private val main = Handler(Looper.getMainLooper())
    private var socket: WebSocket? = null
    private var ready = false
    private var stopped = false
    private var retryMs = 500L

    private val trust = object : X509TrustManager {
        override fun checkClientTrusted(chain: Array<X509Certificate>, authType: String) =
            throw CertificateException("not used")

        override fun checkServerTrusted(chain: Array<X509Certificate>, authType: String) {
            if (box.fingerprint.isEmpty()) return
            val seen = MessageDigest.getInstance("SHA-256").digest(chain[0].encoded)
                .joinToString("") { "%02x".format(it) }
            if (!seen.equals(box.fingerprint, ignoreCase = true)) throw CertificateException("This is not the box that was paired")
        }

        override fun getAcceptedIssuers(): Array<X509Certificate> = emptyArray()
    }

    private val client: OkHttpClient = run {
        val ssl = SSLContext.getInstance("TLS").apply { init(null, arrayOf(trust), null) }
        OkHttpClient.Builder()
            .sslSocketFactory(ssl.socketFactory, trust)
            .hostnameVerifier { _, _ -> true }     // the fingerprint is the check, not the name
            .connectTimeout(4, TimeUnit.SECONDS)
            .pingInterval(10, TimeUnit.SECONDS)
            .apply { if (via != null) socketFactory(via.socketFactory) }   // the box's setup network, not the phone's usual one
            .build()
    }

    private val pinger = object : Runnable {
        override fun run() {
            if (ready) send(JSONObject().put("t", "ping").put("n", SystemClock.elapsedRealtime()))
            main.postDelayed(this, 2000)
        }
    }

    fun start() {
        stopped = false
        connect()
        main.postDelayed(pinger, 2000)
    }

    fun stop() {
        stopped = true
        ready = false
        main.removeCallbacksAndMessages(null)
        socket?.close(1000, null)
        socket = null
    }

    private fun connect() {
        if (stopped) return
        val request = Request.Builder().url("wss://${box.host}:${box.port}/ws").build()
        socket = client.newWebSocket(request, object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                // the time zone goes along so the box can set its clock by the phone
                val hello = JSONObject().put("t", "hello").put("zone", java.util.TimeZone.getDefault().id)
                if (box.token.isNotEmpty()) hello.put("token", box.token) else hello.put("code", box.code)
                webSocket.send(hello.toString())
            }

            override fun onMessage(webSocket: WebSocket, text: String) {
                val m = try { JSONObject(text) } catch (e: Exception) { return }
                main.post { if (webSocket === socket) handle(m) }
            }

            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) = down(webSocket)
            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                Log.w("BoxLink", "No connection to ${box.host}:${box.port}: $t")
                down(webSocket)
            }
        })
    }

    private fun down(from: WebSocket) {
        main.post {
            if (from !== socket) return@post
            if (!ready) tries++
            ready = false
            socket = null
            listener.onDown()
            if (!stopped) {
                if (tries > 0) listener.onUnreachable(tries)
                main.postDelayed({ connect() }, retryMs)
                retryMs = (retryMs * 2).coerceAtMost(4000)
            }
        }
    }

    private fun handle(m: JSONObject) {
        when (m.optString("t")) {
            "welcome" -> {
                ready = true
                retryMs = 500
                tries = 0
                needsWifi = m.optJSONObject("wifi")?.let { !it.isNull("setup") } ?: false
                val token = m.optString("token")
                if (token.isNotEmpty()) box = box.copy(token = token, code = "")
                box = box.copy(name = m.optString("name", box.name))
                m.optJSONObject("settings")?.let { listener.onSettings(it) }
                m.optJSONObject("volume")?.let { listener.onVolume(it.optInt("level", 100), it.optBoolean("muted")) }
                listener.onPaired(box)
                listener.onUp()
            }
            "denied" -> { stop(); listener.onDenied() }
            "seek" -> listener.onSeek(m.optInt("at"), m.optInt("of"))
            "state" -> { listener.onMedia(m.optBoolean("media")); listener.onState(if (m.isNull("app")) null else m.optString("app"), m.optBoolean("typing"), m.optString("tv", "on") != "off", m.optBoolean("asleep")) }
            "wifi" -> listener.onWifi(m.optJSONObject("status") ?: JSONObject(), m.optJSONArray("networks") ?: JSONArray())
            "wifi-joining" -> listener.onWifiJoining(m.optString("ssid"), m.optBoolean("away"))
            "wifi-result" -> listener.onWifiResult(m.optBoolean("ok"), m.optString("error"))
            "players" -> listener.onPlayers(m.optInt("you", 1), m.optInt("count", 1))
            "settings" -> m.optJSONObject("settings")?.let { listener.onSettings(it) }
            "shortcuts" -> listener.onShortcuts(m.optJSONArray("apps") ?: JSONArray(), m.optJSONArray("games") ?: JSONArray(), m.optJSONArray("links") ?: JSONArray())
            "link-refused" -> listener.onLinkRefused()
            "volume" -> listener.onVolume(m.optInt("level", 100), m.optBoolean("muted"))
            "pong" -> listener.onLag(SystemClock.elapsedRealtime() - m.optLong("n"))
        }
    }

    private fun send(m: JSONObject) {
        if (ready) socket?.send(m.toString())
    }

    private fun say(type: String) = send(JSONObject().put("t", type))

    fun move(dx: Float, dy: Float) = send(JSONObject().put("t", "move").put("dx", dx.toDouble()).put("dy", dy.toDouble()))
    fun scroll(dx: Float, dy: Float) = send(JSONObject().put("t", "scroll").put("dx", dx.toDouble()).put("dy", dy.toDouble()))
    fun shortcuts() = say("shortcuts")
    fun linkAdd(name: String, url: String) = send(JSONObject().put("t", "link-add").put("name", name).put("url", url))
    fun linkRemove(id: String) = send(JSONObject().put("t", "link-remove").put("id", id))
    /** A new order for the apps, the games or the links: their ids, pages for the games. */
    fun order(what: String, ids: List<String>) = send(JSONObject().put("t", "order").put("what", what).put("ids", JSONArray(ids)))
    /** Hide an app, or one game when page is given, from the TV and from every phone. */
    fun hide(app: String, page: String, hidden: Boolean) = send(JSONObject().put("t", "hide").put("app", app).put("page", page).put("hidden", hidden))
    fun open(app: String, page: String = "") = send(JSONObject().put("t", "open").put("app", app).put("page", page))
    fun seek(seconds: Float) = send(JSONObject().put("t", "seek").put("by", Math.round(seconds * 10) / 10.0))
    fun volumeBy(step: Int) = send(JSONObject().put("t", "volume").put("by", step))
    fun volumeTo(level: Int) = send(JSONObject().put("t", "volume").put("level", level))
    fun mute() = send(JSONObject().put("t", "volume").put("mute", "toggle"))
    fun key(name: String) = send(JSONObject().put("t", "key").put("key", name))
    fun text(s: String) = send(JSONObject().put("t", "text").put("text", s))
    fun place(lat: Double, lon: Double, name: String) = send(JSONObject().put("t", "place").put("lat", lat).put("lon", lon).put("name", name))
    fun set(key: String, value: Any) = send(JSONObject().put("t", "set").put("key", key).put("value", value))
    fun tv(power: String) = send(JSONObject().put("t", "tv").put("power", power))
    fun show(url: String) = send(JSONObject().put("t", "show").put("url", url))
    fun pointer(on: Boolean) = send(JSONObject().put("t", "pointer").put("on", on))
    fun wifi(here: JSONObject) = send(here.put("t", "wifi"))
    fun wifiJoin(here: JSONObject, ssid: String, password: String) = send(here.put("t", "wifi-join").put("ssid", ssid).put("password", password))
    fun click() = say("click")
    fun home() = say("home")
    fun back() = say("back")
}
