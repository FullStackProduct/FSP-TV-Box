package au.com.fullstackproducts.tvbox

import android.Manifest
import android.animation.ObjectAnimator
import android.animation.ValueAnimator
import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.location.Geocoder
import android.location.Location
import android.location.LocationManager
import android.net.Network
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.text.Editable
import android.text.TextWatcher
import android.view.View
import android.view.WindowManager
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.widget.EditText
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.SeekBar
import android.widget.Switch
import android.widget.TextView
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.updatePadding
import com.journeyapps.barcodescanner.ScanContract
import com.journeyapps.barcodescanner.ScanOptions
import kotlin.concurrent.thread
import org.json.JSONArray
import org.json.JSONObject

class MainActivity : ComponentActivity(), BoxLink.Listener, BleSetup.Listener {

    private val prefs by lazy { getSharedPreferences("box", Context.MODE_PRIVATE) }
    private val settings by lazy { getSharedPreferences("settings", Context.MODE_PRIVATE) }
    private val keyboard by lazy { getSystemService(Context.INPUT_METHOD_SERVICE) as InputMethodManager }

    private lateinit var pairScreen: View
    private lateinit var remoteScreen: View
    private lateinit var pairNote: TextView
    private lateinit var boxName: TextView
    private lateinit var status: TextView
    private lateinit var waitScreen: View
    private lateinit var waitText: TextView
    private lateinit var waitTitle: TextView
    private lateinit var waitScan: TextView
    private var breathing: ObjectAnimator? = null
    private lateinit var typeField: EditText
    private lateinit var pad: PadView
    private lateinit var power: ImageView
    private lateinit var pointer: TextView
    private lateinit var volumeBar: SeekBar
    private lateinit var muteButton: ImageView
    private lateinit var volumeLevel: TextView
    private lateinit var quick: LinearLayout
    private var nowApp: String? = null   // what the TV is showing: an app's id, link, or nothing for the home screen
    private var windOwed = 0f           // seconds the dial has turned that are not sent yet
    private var windSent = 0L
    private var volumeSent = 0L         // when this phone last sent a level from its slider
    private var sliding = false         // a finger is on the volume bar
    private var boxApps = JSONArray()   // what the box offers, as it last told us
    private var boxGames = JSONArray()
    private var appsDialog: android.app.Dialog? = null
    private var boxLinks = JSONArray()
    private var appsFill: (() -> Unit)? = null   // draws the open pane again

    private lateinit var motion: Motion
    private val haptics by lazy { Haptics(this) }
    private var link: BoxLink? = null
    private var box: Box? = null
    private var up = false
    private var lag = -1L
    private val lags = ArrayDeque<Long>()          // the last minute of measurements, oldest first
    private var lagShown: (() -> Unit)? = null     // set while the performance sheet is open
    private var screen = JSONObject()   // how the TV's home screen looks, as the box last told us
    private var player = 0   // which player this phone is when more than one is connected, otherwise 0
    private var pendingLink: String? = null   // shared from another app, waiting for the connection
    private var pointerOn = false
    private var boxTyping = false
    private var typed = ""          // what the phone has sent to the field on the TV so far
    private var settingText = false

    private val setupNet by lazy { SetupNetwork(this) }
    private var via: Network? = null    // the box's setup network, while the box is being given its Wi-Fi
    private var asleep = false          // the TV is off and the box is resting
    private var searching = false       // looking for the box at another address
    private var moving = false          // the box is changing to the Wi-Fi it was just given
    private var joining = ""            // the network the box was last asked to join
    private var wifiDialog: android.app.Dialog? = null
    private var wifiShow: ((JSONObject, JSONArray) -> Unit)? = null
    private var wifiSay: ((String) -> Unit)? = null

    private var ble: BleSetup? = null   // the Bluetooth connection to a box being given its Wi-Fi
    private var bleStart: (() -> Unit)? = null      // what to do once Bluetooth may be used and is on
    private var bleInstead: (() -> Unit)? = null    // what to do when it may not, or is off

    private val askBluetooth = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { answers ->
        if (answers.values.all { it }) bluetoothOn() else bleInstead?.invoke()
    }
    private val askBluetoothOn = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { bluetoothOn(asked = true) }

    // the note on the pairing screen: Bluetooth is off, tap to turn it on
    private val turnBluetoothOn = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { bluetoothNote() }
    private val askBluetoothToTurnOn = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { answers ->
        if (answers.values.all { it }) turnBluetoothOn.launch(Intent(android.bluetooth.BluetoothAdapter.ACTION_REQUEST_ENABLE))
    }

    private val askPlace = registerForActivityResult(ActivityResultContracts.RequestPermission()) { ok -> if (ok) sharePlace() }

    private val scanner = registerForActivityResult(ScanContract()) { result ->
        val text = result.contents ?: return@registerForActivityResult
        if (!pairFrom(Uri.parse(text))) note(getString(R.string.bad_code))
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)
        if (savedInstanceState == null) writeName() else findViewById<View>(R.id.intro).visibility = View.GONE

        pairScreen = findViewById(R.id.pairScreen)
        remoteScreen = findViewById(R.id.remoteScreen)
        pairNote = findViewById(R.id.pairNote)
        boxName = findViewById(R.id.boxName)
        status = findViewById(R.id.status)
        waitScreen = findViewById(R.id.waitScreen)
        waitText = findViewById(R.id.waitText)
        waitTitle = findViewById(R.id.waitTitle)
        waitScan = findViewById(R.id.waitScan)
        typeField = findViewById(R.id.typeField)
        pad = findViewById(R.id.pad)
        power = findViewById(R.id.power)
        pointer = findViewById(R.id.pointer)

        // keep clear of the status bar, the navigation bar and the keyboard
        val root = findViewById<View>(R.id.root)
        ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
            v.updatePadding(left = bars.left, top = bars.top, right = bars.right, bottom = bars.bottom)
            insets
        }

        motion = Motion(this) { dx, dy -> link?.move(dx, dy) }
        motion.speed = settings.getFloat("speed", 1f)
        motion.filter = settings.getFloat("filter", 0.3f)

        setUpPairing()
        setUpRemote()

        box = savedBox()
        shared(intent)
        if (!pairFrom(intent?.data)) box?.let { open(it) } ?: showPairing()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        shared(intent)
        pairFrom(intent.data)
    }

    override fun onStart() {
        super.onStart()
        bluetoothNote()
        if (box == null) lookForBoxes()
        if (box != null && link == null && !moving && bleInstead == null) open(box!!, via)   // not while a box is being set up over Bluetooth
        // the pointer is on unless it was turned off the last time
        if (box != null && motion.available && settings.getBoolean("pointer", true)) setPointer(true)
    }

    override fun onStop() {
        super.onStop()
        setPointer(false)
        link?.stop()
        link = null
        up = false
    }

    // ---- pairing ----

    /** Coming back from the phone's quick settings does not restart the screen, so the note is checked here as well. */
    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) bluetoothNote()
    }

    /** A new box is found over Bluetooth. While the phone has it switched off, the pairing screen says so. */
    private fun bluetoothNote() {
        val off = BleSetup.possible(this) && try {
            getSystemService(android.bluetooth.BluetoothManager::class.java)?.adapter?.isEnabled == false
        } catch (e: SecurityException) { false }
        findViewById<View>(R.id.pairBluetooth).visibility = if (off) View.VISIBLE else View.GONE
    }

    private fun askForBluetooth() {
        val needed = arrayOf(Manifest.permission.BLUETOOTH_SCAN, Manifest.permission.BLUETOOTH_CONNECT)
        if (needed.all { checkSelfPermission(it) == PackageManager.PERMISSION_GRANTED }) turnBluetoothOn.launch(Intent(android.bluetooth.BluetoothAdapter.ACTION_REQUEST_ENABLE))
        else askBluetoothToTurnOn.launch(needed)
    }

    private fun setUpPairing() {
        findViewById<View>(R.id.waitForget).setOnClickListener { forget() }
        findViewById<View>(R.id.pairBluetooth).setOnClickListener { haptics.click(); askForBluetooth() }
        findViewById<View>(R.id.foundNote).setOnClickListener { haptics.click(); lookForBoxes() }
        // the code is four digits: with a box picked from the list, the fourth one connects, and so does the keyboard's own button
        val connect = findViewById<View>(R.id.connect)
        findViewById<EditText>(R.id.code).apply {
            addTextChangedListener(object : TextWatcher {
                override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
                override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {}
                override fun afterTextChanged(s: Editable?) { if (s?.length == 4 && picked != null) connect.performClick() }
            })
            setOnEditorActionListener { _, _, _ -> connect.performClick(); true }
        }
        findViewById<TextView>(R.id.pairPrivacy).apply { paintFlags = paintFlags or android.graphics.Paint.UNDERLINE_TEXT_FLAG; setOnClickListener { privacy() } }
        for (id in intArrayOf(R.id.scan, R.id.waitScan)) findViewById<View>(id).setOnClickListener {
            // on the sleep screen the same button wakes the box
            if (id == R.id.waitScan && asleep) { haptics.heavy(); link?.tv("on"); return@setOnClickListener }
            scanner.launch(
                ScanOptions()
                    .setCaptureActivity(ScanActivity::class.java)
                    .setDesiredBarcodeFormats(ScanOptions.QR_CODE)
                    .setPrompt(getString(R.string.scan_prompt))
                    .setBeepEnabled(false)
                    .setOrientationLocked(true)
            )
        }
        findViewById<View>(R.id.connect).setOnClickListener {
            val address = findViewById<EditText>(R.id.address).text.toString().trim()
                .removePrefix("https://").removePrefix("http://").substringBefore('/')
            val code = findViewById<EditText>(R.id.code).text.toString().trim()
            if (address.isEmpty() || code.isEmpty()) return@setOnClickListener
            val host = address.substringBefore(':')
            val port = address.substringAfter(':', "").toIntOrNull() ?: DEFAULT_PORT
            keyboard.hideSoftInputFromWindow(it.windowToken, 0)
            // a box picked from the list is held to the certificate it showed when it was found
            val known = picked?.takeIf { it.host == host && it.port == port }
            open(Box(host, port, known?.fingerprint ?: "", known?.name?.ifBlank { null } ?: getString(R.string.app_name), code = code))
        }
    }

    /**
     * Reads a link like tvbox://pair?h=192.168.1.20&p=4501&c=1234&f=<fingerprint>&n=TV%20box
     * A box with no Wi-Fi yet adds s and k: the name and password of its own setup network.
     * The code on the TV carries the same details as a web link, after the #.
     */
    private fun pairFrom(from: Uri?): Boolean {
        val uri = when {
            from == null -> return false
            from.scheme == "tvbox" && from.host == "pair" -> from
            from.scheme == "https" && from.host == PAIR_HOST && from.path.orEmpty().startsWith("/tv") -> Uri.parse("tvbox://pair?" + from.encodedFragment.orEmpty())
            else -> return false
        }
        val host = uri.getQueryParameter("h") ?: return false
        val code = uri.getQueryParameter("c") ?: return false
        val target = Box(
            host = host,
            port = uri.getQueryParameter("p")?.toIntOrNull() ?: DEFAULT_PORT,
            fingerprint = uri.getQueryParameter("f").orEmpty(),
            name = uri.getQueryParameter("n") ?: getString(R.string.app_name),
            code = code,
        )
        val ssid = uri.getQueryParameter("s").orEmpty()
        val key = uri.getQueryParameter("k").orEmpty()
        when {
            ssid.isEmpty() || key.isEmpty() -> open(target)
            BleSetup.possible(this) -> bluetoothSetup(target, ssid, key)
            else -> joinSetup(target, ssid, key)
        }
        return true
    }

    /**
     * The box has no Wi-Fi: find it over Bluetooth and give it a network from here.
     * If Bluetooth is not allowed, is off, or the box does not turn up, the phone
     * joins the box's setup network instead.
     */
    private fun bluetoothSetup(target: Box, ssid: String, key: String) {
        link?.stop()
        link = null
        ble?.stop()
        ble = null
        up = false
        moving = false
        box = target
        boxName.text = target.name
        bleInstead = { bleStart = null; bleInstead = null; joinSetup(target, ssid, key) }
        bleStart = {
            bleStart = null
            showWait(R.string.setup_title, getString(R.string.setup_bluetooth))
            ble = BleSetup(this, key, this).also { it.start() }
        }
        val needed = arrayOf(Manifest.permission.BLUETOOTH_SCAN, Manifest.permission.BLUETOOTH_CONNECT)
        if (needed.all { checkSelfPermission(it) == PackageManager.PERMISSION_GRANTED }) bluetoothOn() else askBluetooth.launch(needed)
    }

    /** Bluetooth may be used. If it is switched off, the phone asks to switch it on, once. */
    private fun bluetoothOn(asked: Boolean = false) {
        val adapter = getSystemService(android.bluetooth.BluetoothManager::class.java)?.adapter
        when {
            adapter?.isEnabled == true -> bleStart?.invoke()
            asked || adapter == null -> bleInstead?.invoke()
            else -> askBluetoothOn.launch(Intent(android.bluetooth.BluetoothAdapter.ACTION_REQUEST_ENABLE))
        }
    }

    override fun onBleReady() {
        wifiSheet()
    }

    override fun onBleLost() {
        ble = null
        wifiDialog?.dismiss()
        if (box != null && link == null) bleInstead?.invoke()
    }

    override fun onBleMessage(m: JSONObject) {
        when (m.optString("t")) {
            "wifi" -> onWifi(m.optJSONObject("status") ?: JSONObject(), m.optJSONArray("networks") ?: JSONArray())
            "wifi-joining" -> onWifiJoining(m.optString("ssid"), false)
            "wifi-result" -> {
                val target = box
                val host = m.optJSONArray("addresses")?.optString(0).orEmpty()
                if (!m.optBoolean("ok") || target == null) return onWifiResult(m.optBoolean("ok"), m.optString("error"))
                // the box is on the network: the rest goes over Wi-Fi
                ble?.stop()
                ble = null
                bleInstead = null
                wifiDialog?.dismiss()
                if (host.isNotEmpty()) open(target.copy(host = host, port = m.optInt("port", target.port)))
                else { moving = true; showWait(R.string.setup_title, getString(R.string.setup_moving, m.optString("ssid"))); lookAfterSetup(0) }
            }
        }
    }

    // Where the phone is: its time zone, and the country of the mobile network it is
    // on (or of the SIM, or of the phone's region setting). The box sets its clock and
    // its Wi-Fi channels by these.
    private fun here(): JSONObject {
        val phone = getSystemService(android.telephony.TelephonyManager::class.java)
        val country = listOf(phone?.networkCountryIso, phone?.simCountryIso, java.util.Locale.getDefault().country)
            .firstOrNull { it != null && it.length == 2 }.orEmpty().uppercase(java.util.Locale.ROOT)
        val m = JSONObject().put("zone", java.util.TimeZone.getDefault().id)
        if (country.isNotEmpty()) m.put("country", country)
        return m
    }

    private fun wifiAsk() { ble?.send(here().put("t", "wifi")) ?: link?.wifi(here()) }

    private fun wifiSend(ssid: String, password: String) {
        ble?.send(here().put("t", "wifi-join").put("ssid", ssid).put("password", password)) ?: link?.wifiJoin(here(), ssid, password)
    }

    /** The box has no Wi-Fi: join its setup network first, then talk to it there. */
    private fun joinSetup(target: Box, ssid: String, key: String) {
        link?.stop()
        link = null
        up = false
        moving = false
        if (!setupNet.supported) {
            box = null
            showPairing()
            note(getString(R.string.setup_old, ssid, key))
            return
        }
        box = target
        boxName.text = target.name
        showWait(R.string.setup_title, getString(R.string.setup_join))
        setupNet.join(ssid, key) { network ->
            if (network == null) {
                box = null
                showPairing()
                note(getString(R.string.setup_refused))
            } else open(target, network)
        }
    }

    private fun open(target: Box, over: Network? = null) {
        link?.stop()
        if (over == null) setupNet.leave()
        via = over
        box = target
        up = false
        asleep = false
        boxName.text = target.name
        showWaiting()
        showStatus()
        link = BoxLink(target, this, over).also { it.start() }
    }

    private fun forget() {
        setPointer(false)
        link?.stop()
        link = null
        ble?.stop()
        ble = null
        bleInstead = null
        setupNet.leave()
        via = null
        moving = false
        asleep = false
        wifiDialog?.dismiss()
        box = null
        prefs.edit().clear().apply()
        showPairing()
    }

    private fun savedBox(): Box? {
        val host = prefs.getString("host", null) ?: return null
        val token = prefs.getString("token", null) ?: return null
        return Box(host, prefs.getInt("port", DEFAULT_PORT), prefs.getString("fingerprint", "")!!, prefs.getString("name", "")!!, token = token)
    }

    /** One of three screens shows: pairing, waiting for a paired box, or the remote. */
    /**
     * The opening: the name writes itself out under the mark, one letter at a time behind
     * an orange cursor, as in the brand's own titles, and then the app is there. The
     * letters still to come are in place already but cannot be seen, so nothing shifts
     * while it is written. It takes about a second and happens once, when the app starts.
     */
    private fun writeName() {
        val intro = findViewById<View>(R.id.intro)
        val line = findViewById<TextView>(R.id.introName)
        val name = getString(R.string.brand)
        fun write(n: Int) {
            val text = android.text.SpannableString(name)
            if (n < name.length) {
                text.setSpan(android.text.style.ForegroundColorSpan(0), n, name.length, 0)
                text.setSpan(android.text.style.BackgroundColorSpan(getColor(R.color.mech)), n, n + 1, 0)   // the cursor
            }
            line.text = text
        }
        write(0)
        for (n in 1..name.length) line.postDelayed({ write(n) }, 120L + n * 28L)
        intro.animate().alpha(0f).setStartDelay(120L + name.length * 28L + 320L).setDuration(220).withEndAction { intro.visibility = View.GONE }.start()
    }

    private fun showOnly(screen: View) {
        for (v in arrayOf(pairScreen, waitScreen, remoteScreen)) v.visibility = if (v === screen) View.VISIBLE else View.GONE
        if (screen === remoteScreen) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        // the mark moves gently while the phone is looking for the box
        if (screen === waitScreen && breathing == null) {
            breathing = ObjectAnimator.ofFloat(findViewById<View>(R.id.waitMark), View.ALPHA, 1f, 0.45f).apply {
                duration = 1100
                repeatMode = ValueAnimator.REVERSE
                repeatCount = ValueAnimator.INFINITE
                start()
            }
        } else if (screen !== waitScreen) {
            breathing?.cancel()
            breathing = null
        }
    }

    private fun showPairing() {
        showOnly(pairScreen)
        lookForBoxes()
    }

    private var looking = false
    private var picked: Finder.Found? = null   // the box chosen from the list, until its code is typed

    /** Fills the list of boxes on the Wi-Fi. One of them is picked by a tap, and paired with the code on its TV. */
    private fun lookForBoxes() {
        if (looking || box != null) return
        looking = true
        val list = findViewById<LinearLayout>(R.id.foundList)
        val note = findViewById<TextView>(R.id.foundNote)
        if (list.childCount == 0) note.setText(R.string.found_looking)
        Finder.all(this, DEFAULT_PORT) { boxes ->
            looking = false
            if (isDestroyed) return@all
            val dp = resources.displayMetrics.density
            list.removeAllViews()
            for (one in boxes) {
                val row = LinearLayout(this).apply {
                    orientation = LinearLayout.VERTICAL
                    gravity = android.view.Gravity.CENTER_VERTICAL
                    setBackgroundResource(R.drawable.key)
                    setPadding((16 * dp).toInt(), 0, (16 * dp).toInt(), 0)
                    isClickable = true
                    setOnClickListener { haptics.click(); pick(one) }
                }
                row.addView(TextView(this).apply { text = one.name.ifBlank { getString(R.string.app_name) }; setTextColor(getColor(R.color.paper)); textSize = 16f })
                row.addView(TextView(this).apply { text = one.host; setTextColor(getColor(R.color.grey)); textSize = 13f })
                list.addView(row, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, (64 * dp).toInt()).apply { topMargin = (8 * dp).toInt() })
            }
            note.setText(if (boxes.isNotEmpty()) R.string.found_again else if (onWifi()) R.string.found_none else R.string.found_no_wifi)
        }
    }

    private fun onWifi(): Boolean {
        val manager = getSystemService(android.net.ConnectivityManager::class.java)
        return manager.getNetworkCapabilities(manager.activeNetwork)?.hasTransport(android.net.NetworkCapabilities.TRANSPORT_WIFI) == true
    }

    /** A box from the list: its address goes in the field, and the code is asked for. */
    private fun pick(one: Finder.Found) {
        picked = one
        findViewById<EditText>(R.id.address).setText(if (one.port == DEFAULT_PORT) one.host else one.host + ":" + one.port)
        findViewById<TextView>(R.id.foundNote).text = getString(R.string.found_picked, one.name.ifBlank { getString(R.string.app_name) })
        val code = findViewById<EditText>(R.id.code)
        code.text.clear()
        code.requestFocus()
        keyboard.showSoftInput(code, InputMethodManager.SHOW_IMPLICIT)
    }

    private fun boxCalled() = box?.name?.ifBlank { null } ?: getString(R.string.app_name)

    private fun showWaiting() = showWait(R.string.wait_title, getString(R.string.wait_text, boxCalled()))

    /** The waiting screen, with what it is waiting for. Asleep, its button wakes the box. */
    private fun showWait(title: Int, text: String) {
        waitTitle.setText(title)
        waitText.text = text
        waitScan.setText(if (asleep) R.string.turn_on else R.string.scan)
        findViewById<View>(R.id.waitForget).visibility = if (asleep) View.INVISIBLE else View.VISIBLE
        if (boxTyping) { boxTyping = false; showTyping(false) }
        showOnly(waitScreen)
    }

    private fun showRemote() {
        pairNote.visibility = View.GONE
        showOnly(remoteScreen)
    }

    private fun note(text: String) {
        pairNote.text = text
        pairNote.visibility = View.VISIBLE
    }

    // ---- the remote ----

    private fun setUpRemote() {
        pad.onTap = { part ->
            when (part) {
                PadView.Tap.UP -> link?.key("ArrowUp")
                PadView.Tap.DOWN -> link?.key("ArrowDown")
                PadView.Tap.LEFT -> link?.key("ArrowLeft")
                PadView.Tap.RIGHT -> link?.key("ArrowRight")
                PadView.Tap.OK -> if (pointerOn) link?.click() else link?.key("Enter")
            }
        }
        pad.onScroll = { dx, dy -> link?.scroll(dx, dy) }
        pad.onBack = { link?.back() }
        // the dial: what it has turned since the last send goes out a few times a second
        pad.onWind = { seconds ->
            windOwed += seconds
            val now = android.os.SystemClock.uptimeMillis()
            if (now - windSent > 80) { windSent = now; link?.seek(windOwed); windOwed = 0f }
        }
        pad.onWindEnd = { if (windOwed != 0f) { link?.seek(windOwed); windOwed = 0f } }
        pad.tray = findViewById(R.id.tray)
        pad.trayAbove = settings.getBoolean("trayAbove", false)
        pad.position = settings.getFloat("padPosition", 1f)
        pad.onMoved = { at, above -> settings.edit().putFloat("padPosition", at).putBoolean("trayAbove", above).apply() }

        pointer.setOnClickListener {
            haptics.click()
            setPointer(!pointerOn)
            settings.edit().putBoolean("pointer", pointerOn).apply()
        }
        findViewById<View>(R.id.home).setOnClickListener { haptics.click(); link?.home() }
        findViewById<View>(R.id.play).setOnClickListener { haptics.click(); link?.key("MediaPlayPause") }
        quick = findViewById(R.id.quick)
        volumeLevel = findViewById(R.id.volumeLevel)
        fillQuick()
        volumeBar = findViewById(R.id.volume)
        muteButton = findViewById(R.id.mute)
        muteButton.setOnClickListener { haptics.click(); link?.mute() }
        volumeBar.setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
            override fun onProgressChanged(bar: SeekBar, value: Int, fromUser: Boolean) {
                if (!fromUser) return
                volumeLevel.text = value.toString()
                haptics.slide(value, bar.max, 2)
                // a drag makes far more steps than are worth sending: a few a second are plenty
                val now = android.os.SystemClock.uptimeMillis()
                if (now - volumeSent > 50) { volumeSent = now; link?.volumeTo(value) }
            }
            override fun onStartTrackingTouch(bar: SeekBar) { sliding = true }
            override fun onStopTrackingTouch(bar: SeekBar) {
                // where the finger let go is what counts
                sliding = false
                volumeSent = android.os.SystemClock.uptimeMillis()
                link?.volumeTo(bar.progress)
            }
        })
        findViewById<View>(R.id.type).setOnClickListener { haptics.click(); showTyping(typeField.visibility != View.VISIBLE) }

        power.setOnClickListener { haptics.heavy(); link?.tv("toggle") }

        findViewById<View>(R.id.more).setOnClickListener { haptics.click(); settingsSheet() }

        // What is typed here is sent on as it changes: new letters as text, removed ones as Backspace.
        typeField.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {}
            override fun afterTextChanged(s: Editable?) {
                if (settingText) return
                val now = s?.toString().orEmpty()
                var same = 0
                while (same < now.length && same < typed.length && now[same] == typed[same]) same++
                repeat(typed.length - same) { link?.key("Backspace") }
                if (now.length > same) link?.text(now.substring(same))
                typed = now
            }
        })
        typeField.setOnEditorActionListener { _, action, _ ->
            if (action == EditorInfo.IME_ACTION_GO || action == EditorInfo.IME_ACTION_DONE || action == EditorInfo.IME_NULL) {
                link?.key("Enter")
                clearTyped()
                showTyping(false)
            }
            true
        }
    }

    private fun setPointer(on: Boolean) {
        if (on && !motion.available) {
            status.text = getString(R.string.no_gyro)
            status.visibility = View.VISIBLE
            return
        }
        if (on == pointerOn) return
        pointerOn = on
        if (on) motion.start() else motion.stop()
        motion.paused = false
        pointer.isSelected = on
        val colour = getColor(if (on) R.color.ink else R.color.key_text)
        pointer.setTextColor(colour)
        pointer.compoundDrawables[1]?.mutate()?.setTint(colour)
        pad.pointerOn = on
        link?.pointer(on)
    }

    /** Two sliders: how fast the pointer moves, and how much hand shake is ignored. They apply as they are dragged. */
    private fun pointerSettings() {
        val view = layoutInflater.inflate(R.layout.pointer_settings, null)
        val speedValue = view.findViewById<TextView>(R.id.speedValue)
        val filterValue = view.findViewById<TextView>(R.id.filterValue)

        fun show() {
            speedValue.text = getString(R.string.times, motion.speed)
            filterValue.text = getString(R.string.percent, (motion.filter * 100).toInt())
        }
        fun slider(id: Int, start: Int, changed: (Int) -> Unit) = view.findViewById<SeekBar>(id).apply {
            progress = start
            setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
                override fun onProgressChanged(bar: SeekBar, value: Int, fromUser: Boolean) { changed(value); show(); if (fromUser) haptics.slide(value, bar.max, if (bar.max > 50) 2 else 1) }
                override fun onStartTrackingTouch(bar: SeekBar) {}
                override fun onStopTrackingTouch(bar: SeekBar) {
                    settings.edit().putFloat("speed", motion.speed).putFloat("filter", motion.filter).apply()
                }
            })
        }
        // speed runs from 0.3 to 3 times, in steps of 0.1
        val speed = slider(R.id.speed, ((motion.speed - 0.3f) * 10).toInt()) { motion.speed = 0.3f + it / 10f }
        val filter = slider(R.id.filter, (motion.filter * 100).toInt()) { motion.filter = it / 100f }
        view.findViewById<View>(R.id.reset).setOnClickListener {
            speed.progress = 7
            filter.progress = 30
            settings.edit().putFloat("speed", motion.speed).putFloat("filter", motion.filter).apply()
        }
        show()

        val dialog = Sheet(this, view, 0.35f).dialog
        view.findViewById<View>(R.id.done).setOnClickListener { dialog.dismiss() }
        dialog.show()
    }

    /** How the TV's home screen looks: layout, background, and what is shown. The box keeps these; the phone only changes them. */
    private fun screenSettings() {
        val view = layoutInflater.inflate(R.layout.screen_settings, null)

        fun choices(rowId: Int, key: String, options: List<Pair<Any, Int>>) {
            val row = view.findViewById<LinearLayout>(rowId)
            val chips = options.map { (value, label) ->
                (layoutInflater.inflate(R.layout.chip, row, false) as TextView).also { chip ->
                    chip.setText(label)
                    chip.tag = value
                    row.addView(chip)
                }
            }
            fun mark() = chips.forEach {
                it.isSelected = it.tag == screen.opt(key)
                it.setTextColor(getColor(if (it.isSelected) R.color.ink else R.color.key_text))
            }
            chips.forEach { chip ->
                chip.setOnClickListener {
                    haptics.click()
                    screen.put(key, chip.tag)
                    link?.set(key, chip.tag)
                    mark()
                }
            }
            mark()
        }
        fun switch(id: Int, key: String) = view.findViewById<Switch>(id).apply {
            isChecked = screen.optBoolean(key, true)
            setOnCheckedChangeListener { _, on -> screen.put(key, on); link?.set(key, on); if (key == "branding") showBranding() }
        }

        choices(R.id.layouts, "layout", listOf("tiles" to R.string.layout_tiles, "compact" to R.string.layout_compact, "list" to R.string.layout_list))
        choices(R.id.backgrounds, "background", listOf("grid" to R.string.bg_grid, "plain" to R.string.bg_plain, "black" to R.string.bg_black, "aurora" to R.string.bg_aurora))
        choices(R.id.savers, "screensaver", listOf(0 to R.string.saver_off, 2 to R.string.saver_2, 5 to R.string.saver_5, 15 to R.string.saver_15))
        switch(R.id.branding, "branding")
        switch(R.id.clock, "clock")
        switch(R.id.weather, "weather")

        val dialog = Sheet(this, view, 0.35f).dialog
        view.findViewById<View>(R.id.done).setOnClickListener { dialog.dismiss() }
        dialog.show()
    }

    /** With branding off, the mark leaves the top of the remote as well as the TV. */
    private fun showBranding() {
        findViewById<View>(R.id.brandMark).visibility = if (screen.optBoolean("branding", true)) View.VISIBLE else View.GONE
    }

    private fun clearTyped() {
        settingText = true
        typeField.setText("")
        settingText = false
        typed = ""
    }

    private fun showTyping(show: Boolean) {
        if (show) {
            clearTyped()
            typeField.visibility = View.VISIBLE
            typeField.requestFocus()
            keyboard.showSoftInput(typeField, InputMethodManager.SHOW_IMPLICIT)
        } else {
            keyboard.hideSoftInputFromWindow(typeField.windowToken, 0)
            typeField.clearFocus()
            typeField.visibility = View.GONE
        }
    }

    private fun showStatus() {
        // what the TV is showing now, and with more than one phone, which player this one is
        val each = { items: JSONArray -> (0 until items.length()).mapNotNull { items.optJSONObject(it) } }
        val on = when (nowApp) {
            null -> getString(R.string.on_home)
            "link" -> getString(R.string.on_page)
            else -> each(boxApps).firstOrNull { it.optString("id") == nowApp }?.optString("name") ?: getString(R.string.app_name)
        }
        status.text = if (up && player > 0) on + "  ·  " + getString(R.string.player, player) else on
        status.visibility = View.VISIBLE
        for (n in 0 until quick.childCount) quick.getChildAt(n).let { it.isSelected = it.tag != null && it.tag == nowApp }
    }

    /**
     * The row above the keys: a button for the whole list, then one for each app
     * and each saved web address, to start it with one tap. The one on the TV now is ringed.
     */
    private fun fillQuick() {
        val dp = resources.displayMetrics.density
        val each = { items: JSONArray -> (0 until items.length()).mapNotNull { items.optJSONObject(it) } }
        quick.removeAllViews()
        fun button(id: String?, label: String, art: android.graphics.Bitmap?, tap: () -> Unit) {
            val one = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                gravity = android.view.Gravity.CENTER_HORIZONTAL
                tag = id
                contentDescription = label
                isClickable = true
                setOnClickListener { haptics.click(); tap() }
            }
            one.addView(ImageView(this).apply {
                tag = "face"
                setBackgroundResource(R.drawable.quick)
                isDuplicateParentStateEnabled = true
                val edge = (11 * dp).toInt()
                setPadding(edge, edge, edge, edge)
                scaleType = ImageView.ScaleType.FIT_CENTER
                if (art != null) setImageBitmap(art) else setImageResource(R.drawable.ic_grid)
            }, LinearLayout.LayoutParams((52 * dp).toInt(), (52 * dp).toInt()))
            one.addView(TextView(this).apply {
                text = label
                setTextColor(getColor(R.color.grey))
                textSize = 11f
                maxLines = 1
                ellipsize = android.text.TextUtils.TruncateAt.END
                gravity = android.view.Gravity.CENTER
                setPadding(0, (5 * dp).toInt(), 0, 0)
            }, LinearLayout.LayoutParams((64 * dp).toInt(), LinearLayout.LayoutParams.WRAP_CONTENT))
            quick.addView(one, LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { if (quick.childCount > 0) marginStart = (4 * dp).toInt() })
        }
        val art = (30 * dp).toInt()
        button(null, getString(R.string.apps_all), null) { appsSheet() }
        val apps = each(boxApps).filter { !it.optBoolean("hidden") }
        for (app in apps) {
            // two that share a name, like YouTube twice, are told apart by their note
            val name = app.optString("name")
            val label = if (apps.count { it.optString("name") == name } > 1) app.optString("note").ifBlank { name } else name
            button(app.optString("id"), label, picture(app.optString("svg"), name, app.optString("colour"), art)) { link?.open(app.optString("id")) }
        }
        for (one in each(boxLinks)) button(null, one.optString("name"), picture("", one.optString("name"), one.optString("colour"), art)) { link?.open("link", one.optString("id")) }
    }

    /** What used to hide behind the three dots: each setting with a line about what it is. */
    private fun settingsSheet() {
        val dp = resources.displayMetrics.density
        val list = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding((20 * dp).toInt(), 0, (20 * dp).toInt(), (24 * dp).toInt())
        }
        val sheet = Sheet(this, list)
        list.addView(TextView(this).apply {
            setText(R.string.settings)
            setTextColor(getColor(R.color.paper))
            textSize = 20f
            typeface = android.graphics.Typeface.create("sans-serif-black", android.graphics.Typeface.NORMAL)
            setPadding((4 * dp).toInt(), (4 * dp).toInt(), 0, (14 * dp).toInt())
        })
        fun row(icon: Int, title: Int, line: Int, warn: Boolean, go: () -> Unit) {
            val row = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = android.view.Gravity.CENTER_VERTICAL
                setBackgroundResource(R.drawable.key)
                setPadding((16 * dp).toInt(), 0, (16 * dp).toInt(), 0)
                isClickable = true
                setOnClickListener { haptics.click(); sheet.dialog.dismiss(); go() }
            }
            row.addView(ImageView(this).apply { setImageResource(icon) }, LinearLayout.LayoutParams((24 * dp).toInt(), (24 * dp).toInt()))
            val words = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding((16 * dp).toInt(), 0, 0, 0) }
            words.addView(TextView(this).apply { setText(title); setTextColor(getColor(if (warn) R.color.mech else R.color.paper)); textSize = 16f })
            words.addView(TextView(this).apply { setText(line); setTextColor(getColor(R.color.grey)); textSize = 13f })
            row.addView(words, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
            list.addView(row, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, (64 * dp).toInt()).apply { bottomMargin = (8 * dp).toInt(); if (warn) topMargin = (10 * dp).toInt() })
        }
        row(R.drawable.ic_pointer, R.string.pointer_settings, R.string.pointer_settings_note, false) { pointerSettings() }
        row(R.drawable.ic_screen, R.string.screen_settings, R.string.screen_settings_note, false) { screenSettings() }
        row(R.drawable.ic_wifi, R.string.wifi, R.string.wifi_short, false) { wifiSheet() }
        row(R.drawable.ic_gauge, R.string.performance, R.string.performance_short, false) { performance() }
        row(R.drawable.ic_privacy, R.string.privacy, R.string.privacy_note, false) { privacy() }
        row(R.drawable.ic_forget, R.string.forget, R.string.forget_note, true) { forget() }
        sheet.show()
    }

    /** The privacy policy is a page on the website, opened in the phone's browser. */
    private fun privacy() {
        try { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(getString(R.string.privacy_url)))) } catch (e: android.content.ActivityNotFoundException) { }
    }

    /** The delay between phone and box: now, usually, at worst, and as a graph of the last minute. */
    private fun performance() {
        val view = layoutInflater.inflate(R.layout.performance, null)
        val now = view.findViewById<TextView>(R.id.lagNow)
        val usual = view.findViewById<TextView>(R.id.lagUsual)
        val worst = view.findViewById<TextView>(R.id.lagWorst)
        val verdict = view.findViewById<TextView>(R.id.lagVerdict)
        val graph = view.findViewById<LagGraph>(R.id.lagGraph)
        fun ms(value: Long?) = if (value == null || value < 0) getString(R.string.lag_none) else getString(R.string.ms, value.toInt())

        fun show() {
            val middle = lags.sorted().getOrNull(lags.size / 2)
            now.text = ms(lag)
            usual.text = ms(middle)
            worst.text = ms(lags.maxOrNull())
            graph.samples = lags.toList()
            verdict.text = when {
                middle == null -> ""
                middle < 60 -> getString(R.string.lag_good)
                middle < 150 -> getString(R.string.lag_fair)
                else -> getString(R.string.lag_poor)
            }
        }
        show()
        lagShown = ::show

        val dialog = Sheet(this, view, 0.35f).dialog
        dialog.setOnDismissListener { lagShown = null }
        view.findViewById<View>(R.id.done).setOnClickListener { dialog.dismiss() }
        dialog.show()
    }

    // ---- the box's Wi-Fi ----

    /** The networks the box can see. Choosing one and typing its password moves the box onto it. */
    private fun wifiSheet() {
        if (wifiDialog != null) return
        val view = layoutInflater.inflate(R.layout.wifi, null)
        val line = view.findViewById<TextView>(R.id.wifiStatus)
        val scroll = view.findViewById<View>(R.id.wifiScroll)
        val list = view.findViewById<LinearLayout>(R.id.wifiList)
        val password = view.findViewById<EditText>(R.id.wifiPassword)
        val join = view.findViewById<TextView>(R.id.wifiJoin)
        val dp = resources.displayMetrics.density
        var chosen = ""
        var secure = true

        fun choosing(on: Boolean) {
            scroll.visibility = if (on) View.GONE else View.VISIBLE
            join.visibility = if (on) View.VISIBLE else View.GONE
            password.visibility = if (on && secure) View.VISIBLE else View.GONE
            if (!on) keyboard.hideSoftInputFromWindow(password.windowToken, 0)
        }
        fun send() {
            val word = password.text.toString()
            if (chosen.isEmpty() || (secure && word.length < 8)) return
            choosing(false)
            scroll.visibility = View.GONE
            joining = chosen
            line.text = getString(R.string.wifi_joining, chosen)
            wifiSend(chosen, if (secure) word else "")
        }
        join.setOnClickListener { haptics.click(); send() }
        password.setOnEditorActionListener { _, _, _ -> send(); true }

        wifiSay = { text -> line.text = text }
        wifiShow = { status, networks ->
            choosing(false)
            list.removeAllViews()
            val on = status.optString("ssid")
            line.text = when {
                networks.length() == 0 -> getString(R.string.wifi_none)
                !status.isNull("setup") -> getString(R.string.wifi_nothing)
                on.isNotEmpty() -> getString(R.string.wifi_now, on)
                else -> ""
            }
            for (n in 0 until networks.length()) {
                val net = networks.optJSONObject(n) ?: continue
                val name = net.optString("ssid")
                val row = LinearLayout(this).apply {
                    orientation = LinearLayout.HORIZONTAL
                    gravity = android.view.Gravity.CENTER_VERTICAL
                    setBackgroundResource(R.drawable.key)
                    setPadding((16 * dp).toInt(), 0, (16 * dp).toInt(), 0)
                    isClickable = true
                    layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, (52 * dp).toInt()).apply { bottomMargin = (8 * dp).toInt() }
                }
                row.addView(TextView(this).apply {
                    text = name
                    setTextColor(getColor(R.color.paper))
                    textSize = 16f
                    maxLines = 1
                    ellipsize = android.text.TextUtils.TruncateAt.END
                    layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
                })
                row.addView(TextView(this).apply {
                    val notes = listOfNotNull(
                        if (net.optBoolean("current")) getString(R.string.wifi_current) else null,
                        if (!net.optBoolean("secure", true)) getString(R.string.wifi_open) else null,
                    )
                    text = notes.joinToString("  ·  ")
                    setTextColor(getColor(if (net.optBoolean("current")) R.color.elec else R.color.grey))
                    textSize = 13f
                })
                row.addView(ImageView(this).apply {
                    setImageDrawable(SignalDrawable(net.optInt("signal"), getColor(if (net.optBoolean("current")) R.color.elec else R.color.paper)))
                    layoutParams = LinearLayout.LayoutParams((24 * dp).toInt(), (20 * dp).toInt()).apply { marginStart = (12 * dp).toInt() }
                })
                row.setOnClickListener {
                    haptics.click()
                    chosen = name
                    secure = net.optBoolean("secure", true)
                    password.setText("")
                    password.hint = getString(R.string.wifi_password, name)
                    line.text = name
                    choosing(true)
                    if (secure) { password.requestFocus(); keyboard.showSoftInput(password, InputMethodManager.SHOW_IMPLICIT) }
                }
                list.addView(row)
            }
        }

        line.text = getString(R.string.wifi_looking)
        wifiAsk()

        val dialog = Sheet(this, view, 0.5f).dialog
        dialog.window?.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE)
        dialog.setOnDismissListener {
            wifiDialog = null; wifiShow = null; wifiSay = null
            // closed while the box was being set up over Bluetooth: back to the start
            if (ble != null) { ble?.stop(); ble = null; bleInstead = null; box = null; showPairing() }
        }
        view.findViewById<View>(R.id.done).setOnClickListener { dialog.dismiss() }
        wifiDialog = dialog
        dialog.show()
    }

    /** The phone's own volume buttons turn the box up and down while the remote is showing. */
    override fun onKeyDown(keyCode: Int, event: android.view.KeyEvent): Boolean {
        val step = when (keyCode) {
            android.view.KeyEvent.KEYCODE_VOLUME_UP -> 4
            android.view.KeyEvent.KEYCODE_VOLUME_DOWN -> -4
            else -> 0
        }
        if (step == 0 || !up || remoteScreen.visibility != View.VISIBLE) return super.onKeyDown(keyCode, event)
        link?.volumeBy(step)
        return true
    }

    override fun onShortcuts(apps: JSONArray, games: JSONArray, links: JSONArray) {
        boxApps = apps
        boxGames = games
        boxLinks = links
        fillQuick(); showStatus()
        appsFill?.invoke()   // the pane is open: draw it again
    }

    override fun onMedia(there: Boolean) { pad.windReady = there }

    override fun onSeek(at: Int, of: Int) {
        val clock = { s: Int -> if (s >= 3600) "%d:%02d:%02d".format(s / 3600, s / 60 % 60, s % 60) else "%d:%02d".format(s / 60, s % 60) }
        pad.showWound(clock(at), clock(of), if (of > 0) at.toFloat() / of else 0f)
    }

    override fun onLinkRefused() {
        Toast.makeText(this, R.string.link_refused, Toast.LENGTH_SHORT).show()
    }

    /** A picture from SVG text, or a coloured square with the first letter when there is none. */
    private fun picture(svg: String, name: String, colour: String, height: Int): android.graphics.Bitmap {
        try {
            if (svg.isNotBlank()) {
                val drawing = com.caverock.androidsvg.SVG.getFromString(svg)
                val box = drawing.documentViewBox
                val width = if (box != null && box.height() > 0) (height * box.width() / box.height()).toInt() else height
                drawing.setDocumentWidth("100%")
                drawing.setDocumentHeight("100%")
                val bitmap = android.graphics.Bitmap.createBitmap(width, height, android.graphics.Bitmap.Config.ARGB_8888)
                drawing.renderToCanvas(android.graphics.Canvas(bitmap))
                return bitmap
            }
        } catch (e: Exception) { /* a picture this phone cannot draw: the letter will do */ }
        val bitmap = android.graphics.Bitmap.createBitmap(height, height, android.graphics.Bitmap.Config.ARGB_8888)
        val canvas = android.graphics.Canvas(bitmap)
        val paint = android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG)
        paint.color = try { android.graphics.Color.parseColor(colour) } catch (e: Exception) { getColor(R.color.elec) }
        canvas.drawRoundRect(0f, 0f, height.toFloat(), height.toFloat(), height * 0.22f, height * 0.22f, paint)
        paint.color = getColor(R.color.ink)
        paint.textAlign = android.graphics.Paint.Align.CENTER
        paint.textSize = height * 0.56f
        paint.typeface = android.graphics.Typeface.DEFAULT_BOLD
        canvas.drawText(name.take(1).uppercase(), height / 2f, height / 2f - (paint.descent() + paint.ascent()) / 2, paint)
        return bitmap
    }

    /**
     * Every app and game on the box and the web addresses saved on it, three to a row.
     * A tap opens one on the TV. The eye turns the tiles into switches: a tap then
     * hides or shows an app or game, or removes a web address. The list is the box's own.
     */
    private fun appsSheet() {
        if (appsDialog != null) return
        val view = layoutInflater.inflate(R.layout.apps, null)
        val list = view.findViewById<LinearLayout>(R.id.appsList)
        val note = view.findViewById<TextView>(R.id.appsNote)
        val eye = view.findViewById<ImageView>(R.id.appsEdit)
        val dp = resources.displayMetrics.density
        val sheet = Sheet(this, view)
        val dialog = sheet.dialog
        var editing = false

        fun heading(text: Int) = list.addView(TextView(this).apply {
            setText(text)
            setTextColor(getColor(R.color.grey))
            textSize = 11f
            typeface = android.graphics.Typeface.MONOSPACE
            letterSpacing = 0.16f
            isAllCaps = true
            setPadding((4 * dp).toInt(), (8 * dp).toInt(), 0, (10 * dp).toInt())
        })
        // Hold a tile and drag it onto another of its kind to put it there. The box keeps
        // the order, so what is moved here moves on the TV and on every other phone.
        class Carried(val what: String, val id: String)
        fun movable(tile: View, what: String, id: String, ids: () -> List<String>) {
            tile.setOnLongClickListener {
                haptics.heavy()
                tile.startDragAndDrop(null, View.DragShadowBuilder(tile), Carried(what, id), 0)
                true
            }
            tile.setOnDragListener { _, e ->
                val held = e.localState as? Carried
                if (held == null || held.what != what) return@setOnDragListener false
                when (e.action) {
                    android.view.DragEvent.ACTION_DRAG_STARTED -> if (held.id == id) tile.alpha = 0.3f
                    android.view.DragEvent.ACTION_DRAG_ENTERED -> if (held.id != id) { tile.setBackgroundResource(R.drawable.quick_on); haptics.tick() }
                    android.view.DragEvent.ACTION_DRAG_EXITED -> tile.setBackgroundResource(R.drawable.key)
                    android.view.DragEvent.ACTION_DROP -> if (held.id != id) {
                        // it takes the place of the one it was dropped on, and the rest move along
                        val now = ids().toMutableList()
                        val from = now.indexOf(held.id)
                        val to = now.indexOf(id)
                        if (from >= 0 && to >= 0) { now.removeAt(from); now.add(to, held.id); haptics.click(); link?.order(what, now) }
                    }
                    android.view.DragEvent.ACTION_DRAG_ENDED -> appsFill?.invoke()
                }
                true
            }
        }
        // badge: a small picture in the tile's corner, 0 for none
        fun tile(name: String, line: String, art: android.graphics.Bitmap?, badge: Int, faded: Boolean, tap: () -> Unit): View {
            val tile = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                setBackgroundResource(R.drawable.key)
                setPadding((12 * dp).toInt(), (14 * dp).toInt(), (12 * dp).toInt(), (12 * dp).toInt())
                isClickable = true
                contentDescription = name
                alpha = if (faded) 0.45f else 1f
                setOnClickListener { haptics.click(); tap() }
            }
            val top = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
            top.addView(ImageView(this).apply {
                if (art != null) setImageBitmap(art) else setImageResource(R.drawable.ic_add)
                scaleType = ImageView.ScaleType.FIT_START
            }, LinearLayout.LayoutParams(0, (40 * dp).toInt(), 1f))
            if (badge != 0) top.addView(ImageView(this).apply { setImageResource(badge) }, LinearLayout.LayoutParams((22 * dp).toInt(), (22 * dp).toInt()))
            tile.addView(top)
            tile.addView(TextView(this).apply {
                text = name
                setTextColor(getColor(R.color.paper))
                textSize = 15f
                typeface = android.graphics.Typeface.DEFAULT_BOLD
                maxLines = 1
                ellipsize = android.text.TextUtils.TruncateAt.END
                setPadding(0, (10 * dp).toInt(), 0, 0)
            })
            tile.addView(TextView(this).apply {
                text = line
                setTextColor(getColor(R.color.grey))
                textSize = 11f
                maxLines = 2
                minLines = 2
                ellipsize = android.text.TextUtils.TruncateAt.END
            })
            return tile
        }
        fun rows(tiles: List<View>) {
            var row: LinearLayout? = null
            tiles.forEachIndexed { n, one ->
                if (n % 3 == 0) {
                    row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; weightSum = 3f }
                    list.addView(row, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { bottomMargin = (10 * dp).toInt() })
                }
                row?.addView(one, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply { if (n % 3 != 0) marginStart = (10 * dp).toInt() })
            }
            // empty places at the end of the last row, so its tiles are as wide as the others
            for (n in tiles.size until (tiles.size + 2) / 3 * 3) row?.addView(View(this), LinearLayout.LayoutParams(0, 1, 1f).apply { marginStart = (10 * dp).toInt() })
        }
        fun each(items: JSONArray) = (0 until items.length()).mapNotNull { items.optJSONObject(it) }
        val art = (40 * dp).toInt()

        fun fill() {
            list.removeAllViews()
            val hidden = each(boxApps).count { it.optBoolean("hidden") } + each(boxGames).count { it.optBoolean("hidden") }
            note.text = when {
                editing -> getString(R.string.apps_editing)
                hidden > 0 -> getString(R.string.apps_hidden, hidden)
                else -> ""
            }
            eye.alpha = if (editing) 1f else 0.6f
            eye.setBackgroundResource(if (editing) R.drawable.quick_on else 0)
            if (boxApps.length() == 0 && boxGames.length() == 0) {
                list.addView(TextView(this).apply { setText(R.string.apps_none); setTextColor(getColor(R.color.grey)); textSize = 14f })
                return
            }
            // an app or a game: opens it, or while choosing, hides it or shows it again
            fun known(what: String, items: JSONArray, key: (JSONObject) -> Pair<String, String>) = each(items)
                .filter { editing || !it.optBoolean("hidden") }
                .map { item ->
                    val (app, page) = key(item)
                    val away = item.optBoolean("hidden")
                    tile(item.optString("name"), item.optString("note"), picture(item.optString("svg"), item.optString("name"), item.optString("colour"), art),
                        if (!editing) 0 else if (away) R.drawable.ic_eye_off else R.drawable.ic_eye, away) {
                        if (editing) link?.hide(app, page, !away) else { link?.open(app, page); dialog.dismiss() }
                    }.also { movable(it, what, page.ifEmpty { app }) { each(items).map { one -> key(one).let { k -> k.second.ifEmpty { k.first } } } } }
                }
            val apps = known("apps", boxApps) { Pair(it.optString("id"), "") }
            if (apps.isNotEmpty()) { heading(R.string.apps_title); rows(apps) }
            val games = known("games", boxGames) { Pair("games", it.optString("page")) }
            if (games.isNotEmpty()) { heading(R.string.games_title); rows(games) }

            heading(R.string.links_title)
            val own = each(boxLinks).map { item ->
                tile(item.optString("name"), item.optString("note"), picture("", item.optString("name"), item.optString("colour"), art), if (editing) R.drawable.ic_close else 0, false) {
                    if (editing) link?.linkRemove(item.optString("id")) else { link?.open("link", item.optString("id")); dialog.dismiss() }
                }.also { movable(it, "links", item.optString("id")) { each(boxLinks).map { one -> one.optString("id") } } }
            }
            rows(own + tile(getString(R.string.link_add), getString(R.string.link_add_note), null, 0, false) { linkSheet() })
        }

        eye.setOnClickListener { haptics.click(); editing = !editing; fill() }
        fill()

        // The pane never covers the whole screen, so a tap above it closes it.
        val scroll = view.findViewById<android.widget.ScrollView>(R.id.appsScroll)
        scroll.layoutParams = scroll.layoutParams.apply { height = (resources.displayMetrics.heightPixels * 0.62f).toInt() }
        // Dragging the heading down closes it, and so does pulling the list down from its top.
        view.findViewById<View>(R.id.appsTop).setOnTouchListener { _, e -> sheet.pull(e, true); true }
        scroll.setOnTouchListener { _, e -> sheet.pull(e, false, scroll.scrollY == 0) }
        appsFill = { fill() }
        link?.shortcuts()   // the box may have something new since the list was last sent

        dialog.setOnDismissListener { appsDialog = null; appsFill = null }
        appsDialog = dialog
        dialog.show()
    }

    /** A new web address for the box to keep. The box checks it and tells every phone. */
    private fun linkSheet() {
        val view = layoutInflater.inflate(R.layout.link_add, null)
        val address = view.findViewById<EditText>(R.id.linkUrl)
        val name = view.findViewById<EditText>(R.id.linkName)
        val dialog = Sheet(this, view).dialog
        fun save() {
            val url = address.text.toString().trim()
            if (url.isEmpty()) return
            link?.linkAdd(name.text.toString().trim(), url)
            dialog.dismiss()
        }
        view.findViewById<View>(R.id.linkSave).setOnClickListener { haptics.click(); save() }
        name.setOnEditorActionListener { _, _, _ -> save(); true }
        dialog.window?.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE or WindowManager.LayoutParams.SOFT_INPUT_STATE_VISIBLE)
        dialog.show()
        address.requestFocus()
    }

    override fun onVolume(level: Int, muted: Boolean) {
        // what the box says about a moment ago must not pull the slider out from under a finger, or back after it lets go
        val own = sliding || android.os.SystemClock.uptimeMillis() - volumeSent < 700
        if (!own) { volumeBar.progress = level; volumeLevel.text = level.toString() }
        muteButton.setImageResource(if (muted) R.drawable.ic_volume_off else R.drawable.ic_volume)
        volumeBar.alpha = if (muted) 0.4f else 1f
        volumeLevel.alpha = if (muted) 0.4f else 1f
    }

    override fun onWifi(status: JSONObject, networks: JSONArray) { wifiShow?.invoke(status, networks) }

    override fun onWifiJoining(ssid: String, away: Boolean) {
        joining = ssid
        wifiSay?.invoke(getString(R.string.wifi_joining, ssid))
        if (!away) return
        // the box is leaving its setup network for the real one; the phone goes back to its own Wi-Fi and looks for it there
        moving = true
        wifiDialog?.dismiss()
        link?.stop()
        link = null
        up = false
        setupNet.leave()
        via = null
        showWait(R.string.setup_title, getString(R.string.setup_moving, ssid))
        waitText.postDelayed({ lookAfterSetup(0) }, 4000)
    }

    private fun lookAfterSetup(round: Int) {
        val target = box
        if (!moving || target == null) return
        if (round >= 20) {
            moving = false
            showWait(R.string.wait_title, getString(R.string.setup_lost))
            return
        }
        Finder.find(this, target.port, target.fingerprint) { host ->
            if (!moving || box == null) return@find
            if (host != null) { moving = false; open(box!!.copy(host = host)) }
            else waitText.postDelayed({ lookAfterSetup(round + 1) }, 2500)
        }
    }

    override fun onWifiResult(ok: Boolean, error: String) {
        wifiSay?.invoke(if (ok) getString(R.string.wifi_done, joining) else getString(R.string.wifi_failed, error.ifBlank { getString(R.string.wait_title) }))
        if (!ok) waitText.postDelayed({ if (wifiDialog != null) wifiAsk() }, 2500)
    }

    /** The box is not answering where it was. Routers hand out new addresses now and then, so it is looked for by its certificate. */
    override fun onUnreachable(tries: Int) {
        val target = box ?: return
        if (moving || asleep) return
        if (waitScreen.visibility == View.VISIBLE && tries >= 2) {
            waitText.text = getString(if (searching) R.string.wait_search else R.string.wait_far, boxCalled(), target.host)
        }
        if (via != null || searching || target.fingerprint.isEmpty() || (tries != 2 && tries % 6 != 0)) return
        searching = true
        Finder.find(this, target.port, target.fingerprint) { host ->
            searching = false
            val now = box
            if (host != null && now != null && now.fingerprint == target.fingerprint && host != now.host && !up) {
                if (now.token.isNotEmpty()) prefs.edit().putString("host", host).apply()
                open(now.copy(host = host))
            }
        }
    }

    // ---- a link shared from another app ----

    /** Picks the web address out of what another app shared. It is sent as soon as the box is connected. */
    private fun shared(intent: Intent?) {
        if (intent?.action != Intent.ACTION_SEND) return
        val text = intent.getStringExtra(Intent.EXTRA_TEXT).orEmpty()
        intent.action = null   // so turning the phone does not send it a second time
        val url = Regex("https?://\\S+").find(text)?.value
        if (url == null) {
            Toast.makeText(this, R.string.no_link, Toast.LENGTH_SHORT).show()
            return
        }
        pendingLink = url
        sendLink()
    }

    private fun sendLink() {
        val url = pendingLink ?: return
        if (!up) return
        pendingLink = null
        link?.show(url)
        haptics.click()
        Toast.makeText(this, R.string.sent_to_tv, Toast.LENGTH_SHORT).show()
    }

    // ---- where the phone is, for the weather on the TV ----

    /** Tells the box roughly where the phone is. Asks for permission the first time, and takes no for an answer. */
    @SuppressLint("MissingPermission")
    private fun sharePlace() {
        if (checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
            if (!settings.getBoolean("askedPlace", false)) {
                settings.edit().putBoolean("askedPlace", true).apply()
                askPlace.launch(Manifest.permission.ACCESS_COARSE_LOCATION)
            }
            return
        }
        val places = getSystemService(LocationManager::class.java) ?: return
        val last = places.getProviders(true).mapNotNull { places.getLastKnownLocation(it) }.maxByOrNull { it.time }
        if (last != null) sendPlace(last)
        // nothing remembered, or it is more than an hour old: ask for a fresh one
        val old = last == null || System.currentTimeMillis() - last.time > 60 * 60 * 1000
        if (old && Build.VERSION.SDK_INT >= 30 && places.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) {
            places.getCurrentLocation(LocationManager.NETWORK_PROVIDER, null, mainExecutor) { if (it != null) sendPlace(it) }
        }
    }

    private fun sendPlace(at: Location) {
        // two decimals is about a kilometre, which is plenty for the weather
        val lat = Math.round(at.latitude * 100) / 100.0
        val lon = Math.round(at.longitude * 100) / 100.0
        thread {
            val name = try {
                @Suppress("DEPRECATION")
                Geocoder(this).getFromLocation(lat, lon, 1)?.firstOrNull()?.let { it.locality ?: it.subAdminArea ?: it.adminArea }
            } catch (e: Exception) { null }
            runOnUiThread { link?.place(lat, lon, name.orEmpty()) }
        }
    }

    // ---- news from the box ----

    override fun onPaired(box: Box) {
        this.box = box
        boxName.text = box.name
        prefs.edit()
            .putString("host", box.host).putInt("port", box.port)
            .putString("fingerprint", box.fingerprint).putString("name", box.name)
            .putString("token", box.token).apply()
    }

    override fun onPlayers(you: Int, count: Int) {
        player = if (count > 1) you else 0
        showStatus()
    }

    override fun onSettings(settings: JSONObject) {
        screen = settings
        showBranding()
    }

    override fun onDenied() {
        forget()
        note(getString(R.string.denied))
    }

    override fun onUp() {
        up = true
        showRemote(); showStatus(); sharePlace(); sendLink()
        link?.shortcuts()
        if (!pointerOn) link?.pointer(false)
        // a box with no Wi-Fi yet: go straight to choosing one
        if (link?.needsWifi == true) wifiSheet()
    }

    override fun onDown() {
        up = false; lag = -1; lags.clear(); showStatus()
        if (asleep) { asleep = false; if (box != null && !moving) showWaiting() }
        // a short drop on the Wi-Fi comes back by itself; only a longer one takes the controls away
        remoteScreen.postDelayed({ if (!up && box != null && remoteScreen.visibility == View.VISIBLE) showWaiting() }, 1500)
    }

    override fun onLag(ms: Long) {
        lag = ms
        lags.addLast(ms)
        while (lags.size > LagGraph.SLOTS) lags.removeFirst()
        lagShown?.invoke()
    }

    override fun onState(app: String?, typing: Boolean, tvOn: Boolean, asleep: Boolean) {
        // off from the phone puts the box to sleep; the remote makes way for one button that wakes it
        if (asleep != this.asleep) {
            this.asleep = asleep
            if (asleep) {
                setPointer(false)
                showWait(R.string.asleep_title, getString(R.string.asleep_text, boxCalled()))
            } else if (up) {
                showRemote()
                if (motion.available && settings.getBoolean("pointer", true)) setPointer(true)
            }
        }
        if (app != nowApp) { nowApp = app; showStatus() }
        power.isSelected = tvOn
        // the button glows green while the TV is on
        power.elevation = (if (tvOn) 14 else 4) * resources.displayMetrics.density
        if (Build.VERSION.SDK_INT >= 28) {
            val glow = if (tvOn) getColor(R.color.elec) else 0xFF000000.toInt()
            power.outlineSpotShadowColor = glow
            power.outlineAmbientShadowColor = glow
        }
        power.contentDescription = getString(if (tvOn) R.string.tv_off else R.string.tv_on)
        // the keyboard comes up when a text field is selected on the TV, and goes away with it
        if (typing != boxTyping) {
            boxTyping = typing
            showTyping(typing)
        }
    }

    private companion object {
        const val DEFAULT_PORT = 4501
        const val PAIR_HOST = "www.fullstackproducts.com.au"
    }
}
