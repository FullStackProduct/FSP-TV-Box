package au.com.fullstackproducts.tvbox

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.text.Editable
import android.text.TextWatcher
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.widget.EditText
import android.widget.PopupMenu
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.updatePadding
import com.journeyapps.barcodescanner.ScanContract
import com.journeyapps.barcodescanner.ScanOptions

class MainActivity : ComponentActivity(), BoxLink.Listener {

    private val prefs by lazy { getSharedPreferences("box", Context.MODE_PRIVATE) }
    private val keyboard by lazy { getSystemService(Context.INPUT_METHOD_SERVICE) as InputMethodManager }

    private lateinit var pairScreen: View
    private lateinit var remoteScreen: View
    private lateinit var pairNote: TextView
    private lateinit var boxName: TextView
    private lateinit var status: TextView
    private lateinit var dot: View
    private lateinit var typeField: EditText
    private lateinit var dpad: DpadView
    private lateinit var pointer: TextView
    private lateinit var recentre: View

    private lateinit var motion: Motion
    private var link: BoxLink? = null
    private var box: Box? = null
    private var up = false
    private var lag = -1L
    private var pointerOn = false
    private var boxTyping = false
    private var typed = ""          // what the phone has sent to the field on the TV so far
    private var settingText = false

    private val scanner = registerForActivityResult(ScanContract()) { result ->
        val text = result.contents ?: return@registerForActivityResult
        if (!pairFrom(Uri.parse(text))) note(getString(R.string.bad_code))
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        pairScreen = findViewById(R.id.pairScreen)
        remoteScreen = findViewById(R.id.remoteScreen)
        pairNote = findViewById(R.id.pairNote)
        boxName = findViewById(R.id.boxName)
        status = findViewById(R.id.status)
        dot = findViewById(R.id.dot)
        typeField = findViewById(R.id.typeField)
        dpad = findViewById(R.id.dpad)
        pointer = findViewById(R.id.pointer)
        recentre = findViewById(R.id.recentre)

        // keep clear of the status bar, the navigation bar and the keyboard
        val root = findViewById<View>(R.id.root)
        ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
            v.updatePadding(left = bars.left, top = bars.top, right = bars.right, bottom = bars.bottom)
            insets
        }

        motion = Motion(this) { dx, dy -> link?.move(dx, dy) }

        setUpPairing()
        setUpRemote()

        box = savedBox()
        if (!pairFrom(intent?.data)) box?.let { open(it) } ?: showPairing()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        pairFrom(intent.data)
    }

    override fun onStart() {
        super.onStart()
        if (box != null && link == null) open(box!!)
    }

    override fun onStop() {
        super.onStop()
        setPointer(false)
        link?.stop()
        link = null
        up = false
    }

    // ---- pairing ----

    private fun setUpPairing() {
        findViewById<View>(R.id.scan).setOnClickListener {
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
            open(Box(host, port, "", getString(R.string.app_name), code = code))
        }
    }

    /** Reads a link like tvbox://pair?h=192.168.1.20&p=4501&c=1234&f=<fingerprint>&n=TV%20box */
    private fun pairFrom(uri: Uri?): Boolean {
        if (uri == null || uri.scheme != "tvbox" || uri.host != "pair") return false
        val host = uri.getQueryParameter("h") ?: return false
        val code = uri.getQueryParameter("c") ?: return false
        open(
            Box(
                host = host,
                port = uri.getQueryParameter("p")?.toIntOrNull() ?: DEFAULT_PORT,
                fingerprint = uri.getQueryParameter("f").orEmpty(),
                name = uri.getQueryParameter("n") ?: getString(R.string.app_name),
                code = code,
            )
        )
        return true
    }

    private fun open(target: Box) {
        link?.stop()
        box = target
        up = false
        boxName.text = target.name
        showRemote()
        showStatus()
        link = BoxLink(target, this).also { it.start() }
    }

    private fun forget() {
        setPointer(false)
        link?.stop()
        link = null
        box = null
        prefs.edit().clear().apply()
        showPairing()
    }

    private fun savedBox(): Box? {
        val host = prefs.getString("host", null) ?: return null
        val token = prefs.getString("token", null) ?: return null
        return Box(host, prefs.getInt("port", DEFAULT_PORT), prefs.getString("fingerprint", "")!!, prefs.getString("name", "")!!, token = token)
    }

    private fun showPairing() {
        remoteScreen.visibility = View.GONE
        pairScreen.visibility = View.VISIBLE
        window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    }

    private fun showRemote() {
        pairNote.visibility = View.GONE
        pairScreen.visibility = View.GONE
        remoteScreen.visibility = View.VISIBLE
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    }

    private fun note(text: String) {
        pairNote.text = text
        pairNote.visibility = View.VISIBLE
    }

    // ---- the remote ----

    @SuppressLint("ClickableViewAccessibility")
    private fun setUpRemote() {
        dpad.onPress = { part ->
            when (part) {
                DpadView.Part.UP -> link?.key("ArrowUp")
                DpadView.Part.DOWN -> link?.key("ArrowDown")
                DpadView.Part.LEFT -> link?.key("ArrowLeft")
                DpadView.Part.RIGHT -> link?.key("ArrowRight")
                DpadView.Part.OK -> if (pointerOn) link?.click() else link?.key("Enter")
            }
        }
        findViewById<ScrollStrip>(R.id.strip).onScroll = { dy -> link?.scroll(dy) }

        pointer.setOnClickListener { setPointer(!pointerOn) }
        recentre.setOnTouchListener { v, e ->
            when (e.actionMasked) {
                MotionEvent.ACTION_DOWN -> { motion.paused = true; v.isPressed = true }
                MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> { motion.paused = false; v.isPressed = false }
            }
            true
        }

        findViewById<View>(R.id.back).setOnClickListener { link?.back() }
        findViewById<View>(R.id.home).setOnClickListener { link?.home() }
        findViewById<View>(R.id.play).setOnClickListener { link?.key("MediaPlayPause") }
        findViewById<View>(R.id.type).setOnClickListener { showTyping(typeField.visibility != View.VISIBLE) }

        findViewById<View>(R.id.more).setOnClickListener { anchor ->
            PopupMenu(this, anchor).apply {
                menu.add(R.string.forget)
                setOnMenuItemClickListener { forget(); true }
                show()
            }
        }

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
            return
        }
        if (on == pointerOn) return
        pointerOn = on
        if (on) motion.start() else motion.stop()
        motion.paused = false
        pointer.isSelected = on
        pointer.text = getString(if (on) R.string.pointer_on else R.string.pointer)
        pointer.setTextColor(getColor(if (on) R.color.ink else R.color.grey))
        recentre.visibility = if (on) View.VISIBLE else View.INVISIBLE
        dpad.pointerOn = on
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
        dot.isSelected = up
        status.text = when {
            !up -> getString(R.string.connecting)
            lag >= 0 -> getString(R.string.connected) + "  " + lag + " ms"
            else -> getString(R.string.connected)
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

    override fun onDenied() {
        forget()
        note(getString(R.string.denied))
    }

    override fun onUp() { up = true; showStatus() }

    override fun onDown() { up = false; lag = -1; showStatus() }

    override fun onLag(ms: Long) { lag = ms; showStatus() }

    override fun onState(app: String?, typing: Boolean) {
        // the keyboard comes up when a text field is selected on the TV, and goes away with it
        if (typing != boxTyping) {
            boxTyping = typing
            showTyping(typing)
        }
    }

    private companion object {
        const val DEFAULT_PORT = 4501
    }
}
