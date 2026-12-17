package au.com.fullstackproducts.tvbox

import android.app.Activity
import android.app.Dialog
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.LinearLayout

/**
 * A panel that slides up from the bottom of the screen with a grip at its top.
 * It closes with the back key, a tap above it, or a drag down on the grip.
 * A panel with a list in it hands its touches to [pull], so pulling the list
 * down from its top closes the panel too.
 */
class Sheet(activity: Activity, content: View, dim: Float = 0.5f) {
    val dialog = Dialog(activity, R.style.Sheet)
    private val dp = activity.resources.displayMetrics.density
    private val whole = LinearLayout(activity).apply { orientation = LinearLayout.VERTICAL }
    private var from = 0f
    private var pulling = false
    private var began = false   // a touch that started on a button reaches a list without its first event

    init {
        val grip = FrameLayout(activity)
        grip.addView(
            View(activity).apply { setBackgroundResource(R.drawable.grip) },
            FrameLayout.LayoutParams((40 * dp).toInt(), (4 * dp).toInt(), Gravity.CENTER),
        )
        whole.addView(grip, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, (26 * dp).toInt()))
        // the grip takes the place of the room the panel left above its heading
        content.setPadding(content.paddingLeft, minOf(content.paddingTop, (6 * dp).toInt()), content.paddingRight, content.paddingBottom)
        whole.addView(content, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT))
        grip.setOnTouchListener { _, e -> pull(e, true); true }
        dialog.setContentView(whole)
        dialog.window?.apply {
            setLayout(WindowManager.LayoutParams.MATCH_PARENT, WindowManager.LayoutParams.WRAP_CONTENT)
            setGravity(Gravity.BOTTOM)
            setDimAmount(dim)
        }
    }

    /**
     * Follows a finger dragging the panel down and closes it when it lets go far enough.
     * always: the touch is on the grip or the heading. Otherwise it is on a list, and
     * only counts while the list is at its top (atTop).
     */
    fun pull(e: MotionEvent, always: Boolean, atTop: Boolean = true): Boolean {
        when (e.actionMasked) {
            MotionEvent.ACTION_DOWN -> { from = e.rawY; pulling = always; began = true }
            MotionEvent.ACTION_MOVE -> {
                if (!began) { began = true; from = e.rawY; pulling = always }
                if (!pulling && atTop && e.rawY - from > 12 * dp) { pulling = true; from = e.rawY }
                if (!pulling && !atTop) from = e.rawY
                if (pulling) whole.translationY = (e.rawY - from).coerceAtLeast(0f)
            }
            MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                val was = pulling
                pulling = false
                began = false
                if (whole.translationY > 90 * dp) dialog.dismiss() else whole.animate().translationY(0f).setDuration(140).start()
                return was
            }
        }
        return pulling
    }

    fun show() = dialog.show()
}
