package au.com.fullstackproducts.tvbox

import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.graphics.Typeface
import android.util.AttributeSet
import android.view.HapticFeedbackConstants
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import kotlin.math.abs
import kotlin.math.hypot
import kotlin.math.min

/**
 * One big pad that does everything a thumb needs without looking down:
 *
 *  - tap near an edge: move that way
 *  - tap in the middle: OK
 *  - drag: scroll
 *  - hold: back
 */
class PadView @JvmOverloads constructor(context: Context, attrs: AttributeSet? = null) : View(context, attrs) {

    enum class Tap { UP, RIGHT, DOWN, LEFT, OK }

    var onTap: ((Tap) -> Unit)? = null
    var onScroll: ((dx: Float, dy: Float) -> Unit)? = null
    var onBack: (() -> Unit)? = null

    /** The middle is drawn in the accent colour while the pointer is on, because it clicks. */
    var pointerOn = false
        set(value) { field = value; invalidate() }

    private val density = resources.displayMetrics.density
    private val slop = ViewConfiguration.get(context).scaledTouchSlop * 1.5f

    private val surface = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = context.getColor(R.color.ink2) }
    private val lit = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = context.getColor(R.color.ink3) }
    private val ring = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE }
    private val arrow = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = context.getColor(R.color.grey); style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND; strokeJoin = Paint.Join.ROUND
    }
    private val label = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        textAlign = Paint.Align.CENTER
        typeface = Typeface.create("sans-serif-black", Typeface.NORMAL)
    }
    private val hint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        textAlign = Paint.Align.CENTER
        color = 0xFF5A6377.toInt()
    }
    private val hold = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = context.getColor(R.color.spark); style = Paint.Style.STROKE; strokeCap = Paint.Cap.ROUND
    }

    private val shape = RectF()
    private val chevron = Path()

    private var cx = 0f
    private var cy = 0f
    private var middle = 0f          // radius of the OK area

    private var downX = 0f
    private var downY = 0f
    private var lastX = 0f
    private var lastY = 0f
    private var downAt = 0L
    private var touching = false
    private var dragging = false
    private var wentBack = false
    private var flash: Tap? = null   // the part that lights up for a moment after a tap

    private val longPress = Runnable {
        wentBack = true
        performHapticFeedback(HapticFeedbackConstants.LONG_PRESS)
        onBack?.invoke()
        invalidate()
    }
    private val unflash = Runnable { flash = null; invalidate() }

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        cx = w / 2f
        cy = h / 2f
        middle = min(w, h) * 0.2f
    }

    override fun onDraw(canvas: Canvas) {
        val w = width.toFloat()
        val h = height.toFloat()
        val corner = 28 * density
        shape.set(0f, 0f, w, h)
        canvas.drawRoundRect(shape, corner, corner, surface)

        // arrows at the four edges
        arrow.strokeWidth = 3 * density
        val s = 11 * density
        val inset = 46 * density
        chevronAt(canvas, cx, inset, 0f, s, flash == Tap.UP)
        chevronAt(canvas, w - inset, cy, 90f, s, flash == Tap.RIGHT)
        chevronAt(canvas, cx, h - inset, 180f, s, flash == Tap.DOWN)
        chevronAt(canvas, inset, cy, 270f, s, flash == Tap.LEFT)

        // OK in the middle
        if (flash == Tap.OK) canvas.drawCircle(cx, cy, middle, lit)
        ring.strokeWidth = 2 * density
        ring.color = context.getColor(if (pointerOn) R.color.elec else R.color.ink3)
        canvas.drawCircle(cx, cy, middle, ring)
        label.color = context.getColor(if (pointerOn) R.color.elec else R.color.paper)
        label.textSize = middle * 0.42f
        canvas.drawText("OK", cx, cy - (label.descent() + label.ascent()) / 2, label)

        // a ring fills up around the finger while it is held, until it means back
        if (touching && !dragging) {
            val held = (System.currentTimeMillis() - downAt - HOLD_SHOWS_AFTER).toFloat() / (HOLD_MS - HOLD_SHOWS_AFTER)
            if (held > 0f) {
                hold.strokeWidth = 4 * density
                val r = 38 * density
                shape.set(downX - r, downY - r, downX + r, downY + r)
                canvas.drawArc(shape, -90f, 360f * held.coerceAtMost(1f), false, hold)
            }
            if (!wentBack) postInvalidateOnAnimation()
        }

        hint.textSize = 12 * density
        if (h > 300 * density) canvas.drawText(context.getString(R.string.pad_hint), cx, h - 12 * density, hint)
    }

    private fun chevronAt(canvas: Canvas, x: Float, y: Float, turn: Float, s: Float, bright: Boolean) {
        canvas.save()
        canvas.rotate(turn, x, y)
        chevron.reset()
        chevron.moveTo(x - s, y + s * 0.55f)
        chevron.lineTo(x, y - s * 0.55f)
        chevron.lineTo(x + s, y + s * 0.55f)
        arrow.color = context.getColor(if (bright) R.color.paper else R.color.grey)
        canvas.drawPath(chevron, arrow)
        canvas.restore()
    }

    /** Which part a tap lands on. The pad is cut along its diagonals, so it works whatever its shape. */
    private fun partAt(x: Float, y: Float): Tap {
        if (hypot(x - cx, y - cy) <= middle * 1.1f) return Tap.OK
        val nx = (x - cx) / width
        val ny = (y - cy) / height
        return if (abs(nx) > abs(ny)) (if (nx > 0) Tap.RIGHT else Tap.LEFT) else (if (ny > 0) Tap.DOWN else Tap.UP)
    }

    override fun onTouchEvent(e: MotionEvent): Boolean {
        when (e.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                downX = e.x; downY = e.y; lastX = e.x; lastY = e.y
                downAt = System.currentTimeMillis()
                touching = true; dragging = false; wentBack = false
                parent.requestDisallowInterceptTouchEvent(true)
                postDelayed(longPress, HOLD_MS)
            }
            MotionEvent.ACTION_MOVE -> {
                if (!dragging && !wentBack && hypot(e.x - downX, e.y - downY) > slop) {
                    dragging = true
                    removeCallbacks(longPress)
                }
                if (dragging) {
                    // like dragging the page itself: finger up, page moves up
                    val k = SCROLL_GAIN / density
                    onScroll?.invoke(-(e.x - lastX) * k, -(e.y - lastY) * k)
                }
                lastX = e.x; lastY = e.y
            }
            MotionEvent.ACTION_UP -> {
                removeCallbacks(longPress)
                if (!dragging && !wentBack) {
                    val part = partAt(downX, downY)
                    performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP)
                    onTap?.invoke(part)
                    flash = part
                    removeCallbacks(unflash)
                    postDelayed(unflash, 140)
                }
                touching = false
            }
            MotionEvent.ACTION_CANCEL -> {
                removeCallbacks(longPress)
                touching = false
            }
        }
        invalidate()
        return true
    }

    private companion object {
        const val HOLD_MS = 550L
        const val HOLD_SHOWS_AFTER = 180L   // short taps never show the ring
        const val SCROLL_GAIN = 3.2f        // pixels on the TV for each dp of finger travel
    }
}
