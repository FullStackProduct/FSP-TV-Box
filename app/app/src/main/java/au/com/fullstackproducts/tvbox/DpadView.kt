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
import kotlin.math.atan2
import kotlin.math.hypot
import kotlin.math.min

/**
 * The control pad: a ring with four directions and OK in the middle.
 * Holding a direction repeats it.
 */
class DpadView @JvmOverloads constructor(context: Context, attrs: AttributeSet? = null) : View(context, attrs) {

    enum class Part { UP, RIGHT, DOWN, LEFT, OK }

    var onPress: ((Part) -> Unit)? = null

    /** OK is drawn in the accent colour while the pointer is on, because it clicks. */
    var pointerOn = false
        set(value) { field = value; invalidate() }

    private val ring = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = context.getColor(R.color.ink2) }
    private val lit = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = context.getColor(R.color.ink3) }
    private val gap = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = context.getColor(R.color.ink_deep) }
    private val middle = Paint(Paint.ANTI_ALIAS_FLAG)
    private val arrow = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = context.getColor(R.color.paper); style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND; strokeJoin = Paint.Join.ROUND
    }
    private val label = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        textAlign = Paint.Align.CENTER
        typeface = Typeface.create("sans-serif-black", Typeface.NORMAL)
    }

    private var cx = 0f
    private var cy = 0f
    private var radius = 0f
    private var held: Part? = null
    private val box = RectF()
    private val chevron = Path()

    private val repeat = object : Runnable {
        override fun run() {
            val part = held ?: return
            if (part == Part.OK) return
            onPress?.invoke(part)
            postDelayed(this, 110)
        }
    }

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        cx = w / 2f
        cy = h / 2f
        radius = min(w, h) / 2f - 2f
    }

    override fun onDraw(canvas: Canvas) {
        box.set(cx - radius, cy - radius, cx + radius, cy + radius)
        canvas.drawCircle(cx, cy, radius, ring)

        // the direction being pressed lights up
        val quarter = when (held) { Part.RIGHT -> -45f; Part.DOWN -> 45f; Part.LEFT -> 135f; Part.UP -> 225f; else -> null }
        if (quarter != null) canvas.drawArc(box, quarter, 90f, true, lit)

        // arrows
        arrow.strokeWidth = radius * 0.035f
        val at = radius * 0.69f
        val s = radius * 0.085f
        for ((i, part) in listOf(Part.UP, Part.RIGHT, Part.DOWN, Part.LEFT).withIndex()) {
            canvas.save()
            canvas.rotate(i * 90f, cx, cy)
            chevron.reset()
            chevron.moveTo(cx - s, cy - at + s * 0.55f)
            chevron.lineTo(cx, cy - at - s * 0.55f)
            chevron.lineTo(cx + s, cy - at + s * 0.55f)
            arrow.alpha = if (held == part) 255 else 190
            canvas.drawPath(chevron, arrow)
            canvas.restore()
        }

        // OK
        val inner = radius * INNER
        canvas.drawCircle(cx, cy, inner + radius * 0.035f, gap)
        middle.color = context.getColor(if (pointerOn) R.color.elec else if (held == Part.OK) R.color.ink3 else R.color.ink2)
        canvas.drawCircle(cx, cy, if (held == Part.OK) inner * 0.96f else inner, middle)
        label.color = context.getColor(if (pointerOn) R.color.ink else R.color.paper)
        label.textSize = inner * 0.42f
        canvas.drawText("OK", cx, cy - (label.descent() + label.ascent()) / 2, label)
    }

    private fun partAt(x: Float, y: Float): Part? {
        val d = hypot(x - cx, y - cy)
        if (d > radius * 1.06f) return null
        if (d < radius * (INNER + 0.02f)) return Part.OK
        val a = Math.toDegrees(atan2((y - cy).toDouble(), (x - cx).toDouble()))
        return when {
            a >= -45 && a < 45 -> Part.RIGHT
            a >= 45 && a < 135 -> Part.DOWN
            a >= -135 && a < -45 -> Part.UP
            else -> Part.LEFT
        }
    }

    override fun onTouchEvent(e: MotionEvent): Boolean {
        when (e.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                held = partAt(e.x, e.y) ?: return false
                performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP)
                onPress?.invoke(held!!)
                removeCallbacks(repeat)
                postDelayed(repeat, 380)
                invalidate()
            }
            MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                held = null
                removeCallbacks(repeat)
                invalidate()
            }
        }
        return true
    }

    private companion object {
        const val INNER = 0.36f   // radius of OK as a share of the pad
    }
}
