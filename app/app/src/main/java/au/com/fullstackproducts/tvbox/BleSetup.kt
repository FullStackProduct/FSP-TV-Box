package au.com.fullstackproducts.tvbox

import android.annotation.SuppressLint
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothGatt
import android.bluetooth.BluetoothGattCallback
import android.bluetooth.BluetoothGattCharacteristic
import android.bluetooth.BluetoothGattDescriptor
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothProfile
import android.bluetooth.le.ScanCallback
import android.bluetooth.le.ScanFilter
import android.bluetooth.le.ScanResult
import android.bluetooth.le.ScanSettings
import android.content.Context
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.ParcelUuid
import java.io.ByteArrayOutputStream
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.UUID
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec
import org.json.JSONObject

/**
 * Setting a box up over Bluetooth. A box with no Wi-Fi can be found by a phone
 * nearby. The phone asks it which networks it sees and tells it which one to
 * join, and stays on its own Wi-Fi while it does.
 *
 * The messages are the Wi-Fi ones the remote sends otherwise, as JSON. Each is
 * encrypted with a key made from the setup key in the code on the TV, so only a
 * phone that has scanned the code can talk to the box. A message is sent in
 * pieces that fit a Bluetooth packet; the first byte of a piece says whether it
 * is the first (2), the last (1), both (3) or one between (0).
 *
 * The caller has asked for the Bluetooth permissions before [start].
 */
@SuppressLint("MissingPermission")
class BleSetup(private val context: Context, setupKey: String, private val listener: Listener) {

    interface Listener {
        /** The box is found and listening. */
        fun onBleReady()
        /** No box turned up, or the connection to it was lost. */
        fun onBleLost()
        fun onBleMessage(m: JSONObject)
    }

    private val main = Handler(Looper.getMainLooper())
    private val key = SecretKeySpec(MessageDigest.getInstance("SHA-256").digest("fsp-tv-box setup $setupKey".toByteArray()), "AES")
    private val random = SecureRandom()
    private val adapter = context.getSystemService(BluetoothManager::class.java)?.adapter
    private var gatt: BluetoothGatt? = null
    private var toBox: BluetoothGattCharacteristic? = null
    private var room = 19                              // bytes of a message that fit in one piece
    private val waiting = ArrayDeque<ByteArray>()      // pieces still to send
    private var sending = false
    private val arriving = ByteArrayOutputStream()
    private var ready = false
    private var over = false
    private var tries = 0

    private val found = object : ScanCallback() {
        override fun onScanResult(callbackType: Int, result: ScanResult) { main.post { connect(result.device) } }
        override fun onScanFailed(errorCode: Int) { main.post { lost() } }
    }

    fun start() {
        val scanner = adapter?.bluetoothLeScanner ?: return lost()
        val filter = ScanFilter.Builder().setServiceUuid(ParcelUuid(SERVICE)).build()
        val settings = ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build()
        scanner.startScan(listOf(filter), settings, found)
        main.postDelayed({ if (gatt == null) lost() }, SEARCH_MS)
    }

    fun stop() {
        over = true
        main.removeCallbacksAndMessages(null)
        try { adapter?.bluetoothLeScanner?.stopScan(found) } catch (e: Exception) { /* Bluetooth was switched off */ }
        gatt?.let { try { it.disconnect(); it.close() } catch (e: Exception) { /* already gone */ } }
        gatt = null
    }

    fun send(m: JSONObject) {
        val nonce = ByteArray(12).also { random.nextBytes(it) }
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key, GCMParameterSpec(128, nonce))
        cipher.updateAAD("phone".toByteArray())
        val data = nonce + cipher.doFinal(m.toString().toByteArray())
        var at = 0
        while (at < data.size) {
            val end = minOf(at + room, data.size)
            val mark = (if (at == 0) FIRST else 0) or (if (end == data.size) LAST else 0)
            waiting.addLast(byteArrayOf(mark.toByte()) + data.copyOfRange(at, end))
            at = end
        }
        next()
    }

    private fun lost() {
        if (over) return
        stop()
        listener.onBleLost()
    }

    private fun connect(device: BluetoothDevice) {
        if (over || gatt != null) return
        try { adapter?.bluetoothLeScanner?.stopScan(found) } catch (e: Exception) { /* Bluetooth was switched off */ }
        gatt = device.connectGatt(context, false, events, BluetoothDevice.TRANSPORT_LE)
        main.postDelayed({ if (!ready) lost() }, CONNECT_MS)
    }

    private fun next() {
        val g = gatt ?: return
        val to = toBox ?: return
        if (sending || !ready) return
        val piece = waiting.removeFirstOrNull() ?: return
        sending = true
        val ok = if (Build.VERSION.SDK_INT >= 33) {
            g.writeCharacteristic(to, piece, BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT) == 0
        } else {
            @Suppress("DEPRECATION")
            run { to.writeType = BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT; to.value = piece; g.writeCharacteristic(to) }
        }
        if (!ok) { sending = false; lost() }
    }

    private fun piece(data: ByteArray) {
        if (data.isEmpty()) return
        val mark = data[0].toInt()
        if (mark and FIRST != 0) arriving.reset()
        arriving.write(data, 1, data.size - 1)
        if (mark and LAST == 0) return
        val all = arriving.toByteArray()
        arriving.reset()
        if (all.size < 29) return
        val text = try {
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, all, 0, 12))
            cipher.updateAAD("box".toByteArray())
            String(cipher.doFinal(all, 12, all.size - 12))
        } catch (e: Exception) { return }   // not from the box whose code was scanned
        val m = try { JSONObject(text) } catch (e: Exception) { return }
        listener.onBleMessage(m)
    }

    private val events = object : BluetoothGattCallback() {
        override fun onConnectionStateChange(g: BluetoothGatt, status: Int, newState: Int) {
            main.post {
                if (over) return@post
                if (newState == BluetoothProfile.STATE_CONNECTED) { if (!g.requestMtu(247)) g.discoverServices() }
                else if (newState == BluetoothProfile.STATE_DISCONNECTED) {
                    // the first try often fails on Android; one more is worth it
                    if (!ready && tries++ < 2) { g.close(); gatt = g.device.connectGatt(context, false, this, BluetoothDevice.TRANSPORT_LE) }
                    else lost()
                }
            }
        }

        override fun onMtuChanged(g: BluetoothGatt, mtu: Int, status: Int) {
            main.post {
                if (status == BluetoothGatt.GATT_SUCCESS) room = (mtu - 4).coerceIn(19, 240)
                g.discoverServices()
            }
        }

        override fun onServicesDiscovered(g: BluetoothGatt, status: Int) {
            main.post {
                val service = g.getService(SERVICE)
                val to = service?.getCharacteristic(TO_BOX)
                val from = service?.getCharacteristic(TO_PHONE)
                val switch = from?.getDescriptor(LISTEN)
                if (to == null || from == null || switch == null) return@post lost()
                toBox = to
                g.setCharacteristicNotification(from, true)
                if (Build.VERSION.SDK_INT >= 33) g.writeDescriptor(switch, BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE)
                else @Suppress("DEPRECATION") run { switch.value = BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE; g.writeDescriptor(switch) }
            }
        }

        override fun onDescriptorWrite(g: BluetoothGatt, descriptor: BluetoothGattDescriptor, status: Int) {
            main.post {
                if (over || ready) return@post
                if (status != BluetoothGatt.GATT_SUCCESS) return@post lost()
                ready = true
                listener.onBleReady()
                next()
            }
        }

        override fun onCharacteristicWrite(g: BluetoothGatt, characteristic: BluetoothGattCharacteristic, status: Int) {
            main.post { sending = false; if (status == BluetoothGatt.GATT_SUCCESS) next() else lost() }
        }

        override fun onCharacteristicChanged(g: BluetoothGatt, characteristic: BluetoothGattCharacteristic, value: ByteArray) {
            main.post { if (!over) piece(value) }
        }

        @Deprecated("Android 12 and older call this one")
        override fun onCharacteristicChanged(g: BluetoothGatt, characteristic: BluetoothGattCharacteristic) {
            if (Build.VERSION.SDK_INT >= 33) return
            @Suppress("DEPRECATION")
            val value = characteristic.value?.clone() ?: return
            main.post { if (!over) piece(value) }
        }
    }

    companion object {
        val SERVICE: UUID = UUID.fromString("8f7e0001-3c5a-4d10-9b6e-5f53502d5456")
        val TO_BOX: UUID = UUID.fromString("8f7e0002-3c5a-4d10-9b6e-5f53502d5456")
        val TO_PHONE: UUID = UUID.fromString("8f7e0003-3c5a-4d10-9b6e-5f53502d5456")
        val LISTEN: UUID = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb")
        private const val FIRST = 2
        private const val LAST = 1
        private const val SEARCH_MS = 15000L
        private const val CONNECT_MS = 20000L

        /** Android 12 and newer: finding a device there needs no location permission. */
        fun possible(context: Context) =
            Build.VERSION.SDK_INT >= 31 && context.getSystemService(BluetoothManager::class.java)?.adapter != null
    }
}
