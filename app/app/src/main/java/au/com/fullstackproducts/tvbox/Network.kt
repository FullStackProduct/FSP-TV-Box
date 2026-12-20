package au.com.fullstackproducts.tvbox

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.wifi.WifiNetworkSpecifier
import android.os.Build
import android.os.Handler
import android.os.Looper
import java.net.Inet4Address
import java.net.InetSocketAddress
import java.net.Socket
import java.security.MessageDigest
import java.security.cert.X509Certificate
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLSocket
import javax.net.ssl.X509TrustManager

/**
 * The box's own setup network. A box with no Wi-Fi puts up a small network of its
 * own; the phone joins it for a minute to tell the box which Wi-Fi to use. Only
 * this app's connection to the box goes over it. Everything else on the phone
 * stays on the network it had.
 */
class SetupNetwork(context: Context) {

    private val manager = context.getSystemService(ConnectivityManager::class.java)
    private val main = Handler(Looper.getMainLooper())
    private var callback: ConnectivityManager.NetworkCallback? = null

    val supported get() = Build.VERSION.SDK_INT >= 29
    val joined get() = callback != null

    /** Asks the phone to join. The phone shows its own question first; [ready] gets the network, or null when it was refused. */
    fun join(ssid: String, key: String, ready: (Network?) -> Unit) {
        leave()
        if (Build.VERSION.SDK_INT < 29) return ready(null)
        val request = NetworkRequest.Builder()
            .addTransportType(NetworkCapabilities.TRANSPORT_WIFI)
            .removeCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
            .setNetworkSpecifier(WifiNetworkSpecifier.Builder().setSsid(ssid).setWpa2Passphrase(key).build())
            .build()
        val mine = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) { main.post { if (callback === this) ready(network) } }
            override fun onUnavailable() { main.post { if (callback === this) { leave(); ready(null) } } }
        }
        callback = mine
        manager.requestNetwork(request, mine)
    }

    fun leave() {
        callback?.let { try { manager.unregisterNetworkCallback(it) } catch (e: Exception) { /* already gone */ } }
        callback = null
    }
}

/**
 * Looks for the box on the Wi-Fi the phone is on. Addresses on a home network are
 * handed out by the router and can change, so the box is recognised by its
 * certificate, the same fingerprint that was in the code on the TV.
 */
object Finder {

    private val main = Handler(Looper.getMainLooper())

    private val anyone = object : X509TrustManager {
        override fun checkClientTrusted(chain: Array<X509Certificate>, authType: String) {}
        override fun checkServerTrusted(chain: Array<X509Certificate>, authType: String) {}   // the fingerprint is compared by hand below
        override fun getAcceptedIssuers(): Array<X509Certificate> = emptyArray()
    }

    /** The phone's own address on Wi-Fi, or null when it is not on one. */
    private fun myAddress(context: Context): ByteArray? {
        val manager = context.getSystemService(ConnectivityManager::class.java)
        @Suppress("DEPRECATION")
        for (network in manager.allNetworks) {
            val can = manager.getNetworkCapabilities(network) ?: continue
            if (!can.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) || !can.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)) continue
            val address = manager.getLinkProperties(network)?.linkAddresses?.firstOrNull { it.address is Inet4Address } ?: continue
            return address.address.address
        }
        return null
    }

    /** Tries every address next to the phone's own. [done] gets the box's address, or null. */
    fun find(context: Context, port: Int, fingerprint: String, done: (String?) -> Unit) {
        val mine = myAddress(context)
        if (mine == null || fingerprint.isEmpty()) return done(null)
        val sockets = SSLContext.getInstance("TLS").apply { init(null, arrayOf(anyone), null) }.socketFactory
        val pool = Executors.newFixedThreadPool(48)
        val found = AtomicBoolean(false)
        for (last in 1..254) {
            val host = "${mine[0].toInt() and 255}.${mine[1].toInt() and 255}.${mine[2].toInt() and 255}.$last"
            pool.execute {
                if (found.get()) return@execute
                try {
                    val plain = Socket()
                    plain.connect(InetSocketAddress(host, port), 500)
                    (sockets.createSocket(plain, host, port, true) as SSLSocket).use { secure ->
                        secure.soTimeout = 2500
                        secure.startHandshake()
                        val seen = MessageDigest.getInstance("SHA-256").digest(secure.session.peerCertificates[0].encoded)
                            .joinToString("") { "%02x".format(it) }
                        if (seen.equals(fingerprint, ignoreCase = true) && found.compareAndSet(false, true)) main.post { done(host) }
                    }
                } catch (e: Exception) { /* nothing there, or not the box */ }
            }
        }
        pool.shutdown()
        Thread {
            pool.awaitTermination(12, TimeUnit.SECONDS)
            pool.shutdownNow()
            if (!found.get()) main.post { done(null) }
        }.start()
    }

    /** A box that answered on the Wi-Fi: where it is, what it calls itself, and its certificate's fingerprint. */
    data class Found(val host: String, val port: Int, val fingerprint: String, val name: String)

    /**
     * Every box on the Wi-Fi the phone is on, for a phone that is not paired yet. Each address next to
     * the phone's own is asked who it is. Knowing a box is there is not enough to use it: pairing still
     * takes the code on its TV. [done] gets them sorted by address, an empty list when there are none.
     */
    fun all(context: Context, port: Int, done: (List<Found>) -> Unit) {
        val mine = myAddress(context) ?: return done(emptyList())
        val sockets = SSLContext.getInstance("TLS").apply { init(null, arrayOf(anyone), null) }.socketFactory
        val pool = Executors.newFixedThreadPool(48)
        val boxes = java.util.Collections.synchronizedList(ArrayList<Found>())
        for (last in 1..254) {
            val host = "${mine[0].toInt() and 255}.${mine[1].toInt() and 255}.${mine[2].toInt() and 255}.$last"
            pool.execute {
                try {
                    val plain = Socket()
                    plain.connect(InetSocketAddress(host, port), 500)
                    (sockets.createSocket(plain, host, port, true) as SSLSocket).use { secure ->
                        secure.soTimeout = 2500
                        secure.startHandshake()
                        val seen = MessageDigest.getInstance("SHA-256").digest(secure.session.peerCertificates[0].encoded)
                            .joinToString("") { "%02x".format(it) }
                        secure.outputStream.write("GET /who HTTP/1.1\r\nHost: $host\r\nConnection: close\r\n\r\n".toByteArray())
                        secure.outputStream.flush()
                        val answer = secure.inputStream.bufferedReader().use { it.readText().take(4000) }
                        if (!answer.startsWith("HTTP/1.1 200")) return@use
                        val body = answer.substringAfter("\r\n\r\n")
                        val said = org.json.JSONObject(body.substring(body.indexOf('{'), body.lastIndexOf('}') + 1))
                        if (said.optInt("tvbox") == 1) boxes.add(Found(host, port, seen, said.optString("name").take(40)))
                    }
                } catch (e: Exception) { /* nothing there, or not a box */ }
            }
        }
        pool.shutdown()
        Thread {
            pool.awaitTermination(8, TimeUnit.SECONDS)
            pool.shutdownNow()
            val list = synchronized(boxes) { boxes.sortedBy { it.host.substringAfterLast('.').toInt() } }
            main.post { done(list) }
        }.start()
    }
}
