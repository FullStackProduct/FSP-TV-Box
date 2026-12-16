package au.com.fullstackproducts.tvbox

import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.util.AttributeSet
import android.view.MotionEvent
import android.view.View

/**
 * A tall strip next to the control pad. Drag a finger along it to scroll the page
 * on the TV, like dragging the page itself: finger up, page moves up.
 */
class ScrollStrip @JvmOverloads constructor(context: Context, attrs: AttributeSet? = null) : View(context, attrs) {

    var onScroll: ((dy: Float) -> Unit)? = null

    private val track = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = context.getColor(R.color.ink2) }
    private val thumb = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = context.getColor(R.color.code) }
    private val mark = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = context.getColor(R.color.grey); style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND; strokeJoin = Paint.Join.ROUND
    }
    private val shape = RectF()
    private val chevron = Path()
    private var lastY = 0f
    private var fingerY = -1f

    override fun onDraw(canvas: Canvas) {
        val w = width.toFloat()
        val h = height.toFloat()
        shape.set(0f, 0f, w, h)
        canvas.drawRoundRect(shape, w / 2, w / 2, track)

        mark.strokeWidth = w * 0.045f
        val s = w * 0.14f
        for (dir in intArrayOf(-1, 1)) {
            val y = if (dir < 0) w * 0.6f else h - w * 0.6f
            chevron.reset()
            chevron.moveTo(w / 2 - s, y - dir * s * 0.55f)
            chevron.lineTo(w / 2, y + dir * s * 0.55f)
            chevron.lineTo(w / 2 + s, y - dir * s * 0.55f)
            canvas.drawPath(chevron, mark)
        }

        if (fingerY >= 0) {
            val half = w * 0.7f
            val y = fingerY.coerceIn(half + w * 0.15f, h - half - w * 0.15f)
            shape.set(w * 0.15f, y - half, w * 0.85f, y + half)
            canvas.drawRoundRect(shape, w * 0.35f, w * 0.35f, thumb)
        }
    }

    override fun onTouchEvent(e: MotionEvent): Boolean {
        when (e.actionMasked) {
            MotionEvent.ACTION_DOWN -> { lastY = e.y; fingerY = e.y; parent.requestDisallowInterceptTouchEvent(true) }
            MotionEvent.ACTION_MOVE -> {
                val dy = e.y - lastY
                lastY = e.y
                fingerY = e.y
                // pixels on the TV for each pixel of finger travel, whatever the phone's screen density
                if (dy != 0f) onScroll?.invoke(-dy / resources.displayMetrics.density * 3.2f)
            }
            MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> fingerY = -1f
        }
        invalidate()
        return true
    }
}
